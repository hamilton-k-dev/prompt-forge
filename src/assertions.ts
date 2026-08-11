import type { Assertion } from "./config.js";

export type AssertionResult = {
  assertion: Assertion;
  passed: boolean;
  detail: string;
};

/** Résout `nodes[0].id` ou `nodes[*].kind` (le joker renvoie un tableau). */
function resolvePath(value: unknown, path: string): unknown {
  const segments = path
    .replace(/\[(\*|\d+)\]/g, ".$1")
    .split(".")
    .filter(Boolean);

  let current: unknown = value;
  for (const segment of segments) {
    if (current == null) return undefined;

    if (segment === "*") {
      if (!Array.isArray(current)) return undefined;
      return current; // le reste du chemin s'applique a chaque element
    }

    if (Array.isArray(current)) {
      const index = Number(segment);
      current = Number.isInteger(index) ? current[index] : undefined;
      continue;
    }

    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

/** `nodes[*].kind` -> toutes les valeurs `kind` de la liste. */
function resolveAll(value: unknown, path: string): unknown[] {
  const star = path.indexOf("[*]");
  if (star === -1) {
    const single = resolvePath(value, path);
    return single === undefined ? [] : [single];
  }
  const before = path.slice(0, star);
  const after = path.slice(star + 3).replace(/^\./, "");
  const list = resolvePath(value, before);
  if (!Array.isArray(list)) return [];
  return after ? list.map((item) => resolvePath(item, after)) : list;
}

function parseJson(output: string): unknown {
  const cleaned = output.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  return JSON.parse(cleaned);
}

export function runAssertions(output: string, assertions: Assertion[]): AssertionResult[] {
  let parsed: unknown;
  let parseError: string | null = null;
  try {
    parsed = parseJson(output);
  } catch (err) {
    parseError = err instanceof Error ? err.message : "JSON invalide";
  }

  return assertions.map((assertion): AssertionResult => {
    switch (assertion.type) {
      case "json_valid":
        return {
          assertion,
          passed: parseError === null,
          detail: parseError ?? "JSON valide",
        };

      case "contains":
      case "not_contains": {
        const haystack = assertion.ignoreCase ? output.toLowerCase() : output;
        const needle = assertion.ignoreCase ? assertion.value.toLowerCase() : assertion.value;
        const found = haystack.includes(needle);
        const want = assertion.type === "contains";
        return {
          assertion,
          passed: found === want,
          detail: `"${assertion.value}" ${found ? "présent" : "absent"}`,
        };
      }

      case "regex": {
        const re = new RegExp(assertion.pattern, assertion.flags);
        const matched = re.test(output);
        return { assertion, passed: matched, detail: matched ? "correspond" : "ne correspond pas" };
      }

      case "json_path_exists": {
        if (parseError) return { assertion, passed: false, detail: "JSON invalide" };
        const values = resolveAll(parsed, assertion.path);
        const present = values.some((v) => v !== undefined && v !== null);
        return { assertion, passed: present, detail: present ? "trouvé" : "absent" };
      }

      case "json_path_equals": {
        if (parseError) return { assertion, passed: false, detail: "JSON invalide" };
        const values = resolveAll(parsed, assertion.path);
        const hit = values.some((v) => JSON.stringify(v) === JSON.stringify(assertion.value));
        return {
          assertion,
          passed: hit,
          detail: hit ? "égal" : `obtenu ${JSON.stringify(values).slice(0, 60)}`,
        };
      }

      case "json_path_contains": {
        if (parseError) return { assertion, passed: false, detail: "JSON invalide" };
        const values = resolveAll(parsed, assertion.path).map((v) => String(v).toLowerCase());
        const hit = values.some((v) => v.includes(assertion.value.toLowerCase()));
        return {
          assertion,
          passed: hit,
          detail: hit ? "présent" : `absent parmi ${values.length} valeur(s)`,
        };
      }

      case "json_length": {
        if (parseError) return { assertion, passed: false, detail: "JSON invalide" };
        const value = resolvePath(parsed, assertion.path);
        const length = Array.isArray(value) ? value.length : undefined;
        if (length === undefined) return { assertion, passed: false, detail: "pas un tableau" };
        const okMin = assertion.min === undefined || length >= assertion.min;
        const okMax = assertion.max === undefined || length <= assertion.max;
        return { assertion, passed: okMin && okMax, detail: `${length} élément(s)` };
      }
    }
  });
}

export function describeAssertion(assertion: Assertion): string {
  switch (assertion.type) {
    case "json_valid":
      return "JSON valide";
    case "contains":
      return `contient "${assertion.value}"`;
    case "not_contains":
      return `ne contient pas "${assertion.value}"`;
    case "regex":
      return `regex /${assertion.pattern}/`;
    case "json_path_exists":
      return `${assertion.path} existe`;
    case "json_path_equals":
      return `${assertion.path} = ${JSON.stringify(assertion.value)}`;
    case "json_path_contains":
      return `${assertion.path} contient "${assertion.value}"`;
    case "json_length": {
      const bounds = [
        assertion.min !== undefined ? `>= ${assertion.min}` : null,
        assertion.max !== undefined ? `<= ${assertion.max}` : null,
      ].filter(Boolean);
      return `${assertion.path} ${bounds.join(" et ")}`;
    }
  }
}
