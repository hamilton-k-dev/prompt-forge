import { describeAssertion } from "../assertions.js";
import type { CaseResult, VariantResult } from "../runner.js";
import type { Verdict } from "../score.js";

const escape = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function caseDetail(result: CaseResult | undefined, label: string): string {
  if (!result) return "";
  if (result.error) {
    return `<div class="col"><h4>${escape(label)}</h4><p class="err">${escape(result.error)}</p></div>`;
  }

  const asserts = result.assertions
    .map(
      (a) =>
        `<li class="${a.passed ? "ok" : "ko"}"><span>${a.passed ? "✓" : "✕"}</span> ${escape(
          describeAssertion(a.assertion),
        )} <em>${escape(a.detail)}</em></li>`,
    )
    .join("");

  const judged = result.judgements
    .map((j) => {
      if (j.score === null) {
        return `<li class="skip"><span>—</span> ${escape(j.criterion)} <em>${escape(
          j.error ?? "verdict inexploitable, critère ignoré",
        )}</em></li>`;
      }
      const cls = j.score === 1 ? "ok" : j.score === 0 ? "ko" : "mid";
      return `<li class="${cls}"><span>${j.score}</span> ${escape(j.criterion)} <em>${escape(
        j.reason,
      )}</em></li>`;
    })
    .join("");

  return `<div class="col">
    <h4>${escape(label)} <b>${result.score.toFixed(2)}</b></h4>
    ${asserts ? `<ul>${asserts}</ul>` : ""}
    ${judged ? `<ul>${judged}</ul>` : ""}
    <details><summary>Sortie (${result.ms} ms${result.cached ? ", cache" : ""})</summary><pre>${escape(
      result.output.slice(0, 4000),
    )}</pre></details>
  </div>`;
}

export function renderHtml(
  baseline: VariantResult,
  candidate: VariantResult,
  verdict: Verdict,
  meta: { name: string; judgeModel: string; date: string; commit: string | null },
): string {
  const rows = verdict.rows
    .map((row) => {
      const cls = row.regression ? "reg" : row.delta > 0.001 ? "up" : row.delta < -0.001 ? "down" : "";
      const sign = row.delta > 0 ? "+" : "";
      return `<tr class="${cls}">
        <td>${escape(row.case)}</td>
        <td class="num">${row.baseline.toFixed(2)}</td>
        <td class="num">${row.candidate.toFixed(2)}</td>
        <td class="num delta">${row.delta === 0 ? "·" : `${sign}${row.delta.toFixed(2)}`}</td>
        <td>${row.regression ? "RÉGRESSION" : ""}</td>
      </tr>`;
    })
    .join("");

  const details = verdict.rows
    .map((row) => {
      const base = baseline.cases.find((c) => c.case === row.case);
      const cand = candidate.cases.find((c) => c.case === row.case);
      return `<section class="case ${row.regression ? "reg" : ""}">
        <h3>${escape(row.case)}</h3>
        <div class="cols">${caseDetail(base, baseline.label)}${caseDetail(cand, candidate.label)}</div>
      </section>`;
    })
    .join("");

  const headline = verdict.regressions.length
    ? `${verdict.regressions.length} régression${verdict.regressions.length > 1 ? "s" : ""}`
    : "Aucune régression";

  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Prompt Forge — ${escape(meta.name)}</title>
<style>
  :root { --bg:#0f1113; --panel:#16191c; --line:#272b30; --txt:#e6e6e4; --dim:#8a8f96;
          --up:#4ade80; --down:#fbbf24; --reg:#f87171; }
  * { box-sizing:border-box; }
  body { margin:0; padding:40px 24px; background:var(--bg); color:var(--txt);
         font:14px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace; }
  .wrap { max-width:1100px; margin:0 auto; }
  h1 { font-size:20px; margin:0 0 4px; letter-spacing:.02em; }
  .meta { color:var(--dim); font-size:12px; margin-bottom:28px; }
  .headline { font-size:16px; padding:14px 18px; border:1px solid var(--line);
              border-left:3px solid var(--reg); margin-bottom:28px; background:var(--panel); }
  .headline.clean { border-left-color:var(--up); }
  table { width:100%; border-collapse:collapse; margin-bottom:40px; }
  th,td { padding:9px 12px; border-bottom:1px solid var(--line); text-align:left; }
  th { color:var(--dim); font-weight:500; font-size:11px; letter-spacing:.12em; text-transform:uppercase; }
  .num { text-align:right; font-variant-numeric:tabular-nums; }
  tr.up .delta { color:var(--up); } tr.down .delta { color:var(--down); }
  tr.reg { background:rgba(248,113,113,.07); } tr.reg .delta,tr.reg td:last-child { color:var(--reg); }
  tfoot td { font-weight:700; border-top:2px solid var(--line); }
  .case { border:1px solid var(--line); margin-bottom:14px; background:var(--panel); }
  .case.reg { border-color:var(--reg); }
  .case h3 { margin:0; padding:12px 16px; border-bottom:1px solid var(--line); font-size:13px; }
  .cols { display:grid; grid-template-columns:1fr 1fr; }
  .col { padding:14px 16px; } .col + .col { border-left:1px solid var(--line); }
  .col h4 { margin:0 0 10px; font-size:12px; color:var(--dim); font-weight:500; }
  .col h4 b { color:var(--txt); float:right; }
  ul { list-style:none; margin:0 0 12px; padding:0; font-size:12px; }
  li { padding:3px 0; color:var(--dim); }
  li span { display:inline-block; width:22px; }
  li.ok span { color:var(--up); } li.ko span { color:var(--reg); } li.mid span { color:var(--down); }
  li.skip { opacity:.55; font-style:italic; }
  li em { font-style:normal; opacity:.65; }
  details summary { cursor:pointer; color:var(--dim); font-size:12px; }
  pre { white-space:pre-wrap; word-break:break-word; background:var(--bg); padding:12px;
        border:1px solid var(--line); font-size:11px; max-height:340px; overflow:auto; }
  .err { color:var(--reg); }
  @media (max-width:760px){ .cols{grid-template-columns:1fr} .col+.col{border-left:0;border-top:1px solid var(--line)} }
</style></head>
<body><div class="wrap">
  <h1>Prompt Forge — ${escape(meta.name)}</h1>
  <p class="meta">${escape(meta.date)} · ${
    baseline.model === candidate.model
      ? `modèle ${escape(baseline.model)}`
      : `${escape(baseline.model)} vs ${escape(candidate.model)}`
  } · juge ${escape(meta.judgeModel)}${
    meta.commit ? ` · commit ${escape(meta.commit)}` : ""
  }</p>

  <div class="headline${verdict.regressions.length ? "" : " clean"}">
    <strong>${headline}</strong> — moyenne ${verdict.baselineAverage.toFixed(2)} →
    ${verdict.candidateAverage.toFixed(2)} (${verdict.delta >= 0 ? "+" : ""}${verdict.delta.toFixed(2)})
    ${
      verdict.regressions.length && verdict.delta > 0
        ? "<br><span style='color:var(--dim)'>La moyenne progresse et masquait les régressions.</span>"
        : ""
    }
  </div>

  <table>
    <thead><tr><th>Cas</th><th class="num">${escape(baseline.label)}</th>
    <th class="num">${escape(candidate.label)}</th><th class="num">Δ</th><th></th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>MOYENNE</td><td class="num">${verdict.baselineAverage.toFixed(2)}</td>
    <td class="num">${verdict.candidateAverage.toFixed(2)}</td>
    <td class="num">${verdict.delta >= 0 ? "+" : ""}${verdict.delta.toFixed(2)}</td><td></td></tr></tfoot>
  </table>

  ${details}
</div></body></html>`;
}
