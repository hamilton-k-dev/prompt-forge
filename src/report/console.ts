import type { VariantResult } from "../runner.js";
import type { Verdict } from "../score.js";

const C = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
};

const pad = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s.padEnd(n));
const score = (n: number) => n.toFixed(2);

function deltaCell(delta: number, regression: boolean): string {
  if (regression) return `${C.red}▼ ${delta.toFixed(2)}${C.reset}`;
  if (delta > 0.001) return `${C.green}▲ +${delta.toFixed(2)}${C.reset}`;
  if (delta < -0.001) return `${C.yellow}▽ ${delta.toFixed(2)}${C.reset}`;
  return `${C.dim}·${C.reset}`;
}

export function printReport(
  baseline: VariantResult,
  candidate: VariantResult,
  verdict: Verdict,
): void {
  const width = Math.max(24, ...verdict.rows.map((r) => r.case.length));
  // La colonne s'adapte aux libellés: un nom de modèle tronqué à 7 caractères
  // donne deux colonnes "claude…" indistinguables.
  const col = Math.max(7, baseline.label.length, candidate.label.length);
  const line = "─".repeat(width + col * 2 + 12);

  console.log("");
  console.log(
    `  ${C.bold}${pad("CASE", width)}${C.reset}  ${pad(baseline.label, col)} ${pad(candidate.label, col)}  Δ`,
  );
  console.log(`  ${C.dim}${line}${C.reset}`);

  for (const row of verdict.rows) {
    const mark = row.regression ? `  ${C.red}← REGRESSION${C.reset}` : "";
    console.log(
      `  ${pad(row.case, width)}  ${pad(score(row.baseline), col)} ${pad(score(row.candidate), col)}  ${deltaCell(row.delta, row.regression)}${mark}`,
    );
  }

  console.log(`  ${C.dim}${line}${C.reset}`);
  console.log(
    `  ${C.bold}${pad("AVERAGE", width)}${C.reset}  ${pad(score(verdict.baselineAverage), col)} ${pad(score(verdict.candidateAverage), col)}  ${deltaCell(verdict.delta, false)}`,
  );
  console.log("");

  const errors = [...baseline.cases, ...candidate.cases].filter((c) => c.error);
  if (errors.length) {
    console.log(`  ${C.red}${errors.length} case(s) failed:${C.reset}`);
    for (const e of errors.slice(0, 5)) console.log(`    ${e.case}: ${e.error}`);
    console.log("");
  }

  if (verdict.regressions.length) {
    const plural = verdict.regressions.length > 1 ? "s" : "";
    console.log(`  ${C.red}${C.bold}${verdict.regressions.length} regression${plural} detected.${C.reset}`);
    if (verdict.delta > 0) {
      console.log(`  ${C.dim}The average rose (+${verdict.delta.toFixed(2)}) and was hiding them.${C.reset}`);
    }
  } else if (verdict.delta > 0.001) {
    console.log(`  ${C.green}No regression. Average +${verdict.delta.toFixed(2)}.${C.reset}`);
  } else {
    console.log(`  No regression.`);
  }
  console.log("");
}
