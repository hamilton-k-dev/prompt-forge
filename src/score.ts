import type { VariantResult } from "./runner.js";

export type Comparison = {
  case: string;
  baseline: number;
  candidate: number;
  delta: number;
  regression: boolean;
};

export type Verdict = {
  rows: Comparison[];
  baselineAverage: number;
  candidateAverage: number;
  delta: number;
  regressions: Comparison[];
  improvements: Comparison[];
};

/**
 * Compare cas par cas, pas seulement en moyenne.
 *
 * C'est tout l'intérêt de l'outil: une moyenne qui monte peut masquer un cas
 * qui s'effondre. On signale donc toute baisse au-delà du seuil, même quand la
 * moyenne progresse.
 */
export function compare(
  baseline: VariantResult,
  candidate: VariantResult,
  threshold: number,
): Verdict {
  const byName = new Map(candidate.cases.map((c) => [c.case, c]));

  const rows: Comparison[] = baseline.cases.map((base) => {
    const other = byName.get(base.case);
    const candidateScore = other?.score ?? 0;
    const delta = candidateScore - base.score;
    return {
      case: base.case,
      baseline: base.score,
      candidate: candidateScore,
      delta,
      regression: delta <= threshold,
    };
  });

  return {
    rows,
    baselineAverage: baseline.average,
    candidateAverage: candidate.average,
    delta: candidate.average - baseline.average,
    regressions: rows.filter((r) => r.regression),
    improvements: rows.filter((r) => r.delta >= Math.abs(threshold)),
  };
}
