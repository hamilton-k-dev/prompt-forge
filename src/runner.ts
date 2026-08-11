import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import type { Config, EvalCase } from "./config.js";
import { runAssertions, type AssertionResult } from "./assertions.js";
import { judge, type JudgeResult } from "./judge.js";
import { complete } from "./provider.js";

export type CaseResult = {
  case: string;
  output: string;
  ms: number;
  cached: boolean;
  assertions: AssertionResult[];
  judgements: JudgeResult[];
  hardScore: number | null;
  judgeScore: number | null;
  score: number;
  error: string | null;
};

export type VariantResult = {
  /** Nom court du fichier de prompt, tel qu'affiché dans le rapport. */
  label: string;
  promptFile: string;
  model: string;
  cases: CaseResult[];
  average: number;
};

/** Exécute au plus `limit` tâches à la fois. */
async function pool<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await task(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

function fill(template: string, evalCase: EvalCase): string {
  let out = template.replaceAll("{{input}}", evalCase.input);
  for (const [key, value] of Object.entries(evalCase.vars ?? {})) {
    out = out.replaceAll(`{{${key}}}`, value);
  }
  return out;
}

/**
 * Note d'un cas.
 *
 * Les assertions déterministes et le juge sont combinés selon `hardWeight`.
 * Quand un seul des deux existe, il porte toute la note — sinon un cas sans
 * critère de juge serait plafonné à 0.6 sans raison.
 */
function combine(hard: number | null, judgeScore: number | null, hardWeight: number): number {
  if (hard === null && judgeScore === null) return 0;
  if (hard === null) return judgeScore!;
  if (judgeScore === null) return hard;
  return hard * hardWeight + judgeScore * (1 - hardWeight);
}

export async function runVariant(
  promptFile: string,
  cases: EvalCase[],
  config: Config,
  cacheDir: string | null,
  /** Surcharge du modèle: permet aussi d'A/B tester un changement de modèle. */
  model = config.model,
): Promise<VariantResult> {
  const template = await readFile(promptFile, "utf8");

  const results = await pool(cases, config.concurrency, async (evalCase): Promise<CaseResult> => {
    try {
      const { text, ms, cached } = await complete(
        [
          { role: "system", content: fill(template, evalCase) },
          { role: "user", content: evalCase.input },
        ],
        { model, maxTokens: config.maxTokens, cacheDir },
      );

      const assertions = runAssertions(text, evalCase.assert);
      const judgements = evalCase.judge.length
        ? await judge(evalCase.input, text, evalCase.judge, {
            model: config.judgeModel,
            maxTokens: config.judgeMaxTokens,
            cacheDir,
          })
        : [];

      const hardScore = assertions.length
        ? assertions.filter((a) => a.passed).length / assertions.length
        : null;

      // Un critère dont le verdict a échoué est ignoré, pas compté zéro:
      // sinon une panne du juge se lit comme une régression du prompt.
      const scored = judgements.filter((j) => j.score !== null);
      const judgeWeight = scored.reduce((sum, j) => sum + j.weight, 0);
      const judgeScore = judgeWeight
        ? scored.reduce((sum, j) => sum + j.score! * j.weight, 0) / judgeWeight
        : null;
      const judgeErrors = judgements.filter((j) => j.error).length;

      return {
        case: evalCase.name,
        output: text,
        ms,
        cached,
        assertions,
        judgements,
        hardScore,
        judgeScore,
        score: combine(hardScore, judgeScore, config.hardWeight),
        error: judgeErrors
          ? `${judgeErrors} verdict(s) de juge inexploitable(s) — critère(s) ignoré(s)`
          : null,
      };
    } catch (err) {
      return {
        case: evalCase.name,
        output: "",
        ms: 0,
        cached: false,
        assertions: [],
        judgements: [],
        hardScore: null,
        judgeScore: null,
        score: 0,
        error: err instanceof Error ? err.message : "erreur inconnue",
      };
    }
  });

  return {
    label: basename(promptFile).replace(/\.[^.]+$/, ""),
    promptFile,
    model,
    cases: results,
    average: results.reduce((sum, r) => sum + r.score, 0) / results.length,
  };
}
