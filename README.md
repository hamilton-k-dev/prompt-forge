# 🧪 Prompt Forge

<img src="docs/report.webp" alt="Comparison report" width="100%" />

An A/B test harness for prompts. Run two prompt variants — or two models — against a curated evaluation set, and see **per case** what got better and what quietly broke. Exits non-zero on a regression, so it can block a merge.

> Tweaking a prompt to fix one case silently breaks five others. There was no unit test for prompts — every change was a leap of faith.

---

## ✨ Features

- 🅰️🅱️ **A/B any two variants** — two prompt files, or the same prompt on two models
- 🎯 **Per-case comparison** — a rising average routinely hides a collapsing case
- ⚖️ **Deterministic assertions + LLM judge** — hard checks anchor the score, the judge handles what is genuinely subjective
- 🚦 **CI-ready** — `exit 1` on regression, with a configurable threshold
- 💾 **Response cache** — re-runs are free and instant; only what changed is re-fetched
- 📄 **Standalone HTML report** — no server, no build step, openable from anywhere
- 📁 **Versioned runs** — one JSON per run in `.forge/runs/`, tagged with the git commit
- 🪶 **One dependency** — Zod. No CLI framework, no colour library, no test runner

---

## 🧱 Stack

| Layer      | Technology                             |
| ---------- | -------------------------------------- |
| Runtime    | Node 20+ (ESM)                         |
| Language   | TypeScript 5 (strict)                  |
| Validation | Zod 4                                  |
| Provider   | OpenRouter (any Claude / OpenAI model) |
| Output     | ANSI console + standalone HTML         |
| Storage    | JSON files under `.forge/`             |

---

## 🚀 Getting started

```bash
npm install
npm run build
export OPENROUTER_API_KEY="sk-or-v1-..."
```

Create a config and an evaluation set:

```bash
node dist/cli.js init
```

Then run a comparison:

```bash
node dist/cli.js run --baseline prompts/v2.md --candidate prompts/v3.md
```

```
  8 cases · anthropic/claude-opus-5 · judge anthropic/claude-opus-5

  CASE                      v2      v3       Δ
  ──────────────────────────────────────────────────
  simple architecture       1.00    1.00     ·
  implicit components       1.00    1.00     ·
  queue and worker          1.00    1.00     ·
  ambiguous vocabulary      1.00    1.00     ·
  non-linear speech         0.87    0.87     ·
  english input             1.00    1.00     ·
  edge labels               1.00    1.00     ·
  single component          1.00    1.00     ·
  ──────────────────────────────────────────────────
  AVERAGE                   0.98    0.98     ·

  No regression.
```

---

## ⚙️ How scoring works

Each case produces a score in `[0, 1]`, combining two sources:

```
score = hardScore × hardWeight  +  judgeScore × (1 − hardWeight)      (default hardWeight: 0.6)
```

**Deterministic assertions** (`hardScore`) are the reliable floor — they give the same verdict every time:

| Assertion            | Checks                                          |
| -------------------- | ----------------------------------------------- |
| `json_valid`         | the output parses as JSON                       |
| `json_path_exists`   | `nodes[0].id` is present                        |
| `json_path_equals`   | `direction` equals `"LR"`                       |
| `json_path_contains` | `nodes[*].tech` contains `"postgres"`           |
| `json_length`        | `nodes` has between 3 and 5 entries             |
| `contains` / `not_contains` | a substring is present or absent         |
| `regex`              | the output matches a pattern                    |

**The LLM judge** (`judgeScore`) grades what assertions cannot express — "the edges follow the direction of flow". It answers on a deliberately coarse **0 / 0.5 / 1** scale.

That scale is the point. Ask a judge for a continuous score and it returns 0.72, then 0.85 for the same output; on a 0.05 gap between two variants you are measuring nothing but its noise. Three explicit steps are far more reproducible.

A verdict that cannot be parsed is reported as an **error and excluded** from the average — never scored 0. An infrastructure failure counted as a substantive zero produces phantom regressions, which is the fastest way to make a tool like this untrustworthy.

---

## 📊 The HTML report

Every run writes a self-contained HTML file. The summary table links to a per-case breakdown showing each assertion, each judge verdict with its stated reason, and both raw outputs side by side.

<img src="docs/report-case.webp" alt="Per-case detail" width="100%" />

---

## 📁 Project structure

```
├── src/
│   ├── cli.ts              # argument parsing, orchestration, exit codes
│   ├── config.ts           # Zod schemas for forge.config.json and cases.json
│   ├── runner.ts           # bounded-concurrency execution, score combination
│   ├── provider.ts         # OpenRouter call, cache, timeout, retry
│   ├── judge.ts            # LLM judge on a 0 / 0.5 / 1 scale
│   ├── assertions.ts       # deterministic checks + JSON path resolution
│   ├── score.ts            # per-case comparison, regression detection
│   └── report/
│       ├── console.ts      # ANSI table
│       └── html.ts         # standalone report
└── examples/
    └── whisper-to-diagram/ # a real eval set on a production prompt
        ├── forge.config.json
        ├── cases.json      # 8 cases, 23 assertions, 14 judge criteria
        └── prompts/        # v1 (terse), v2 (production), v3 (over-corrected)
```

---

## 🔧 Configuration

`forge.config.json`:

```json
{
  "name": "my-prompt",
  "model": "anthropic/claude-opus-5",
  "judgeModel": "anthropic/claude-opus-5",
  "maxTokens": 4000,
  "judgeMaxTokens": 2000,
  "concurrency": 4,
  "regressionThreshold": -0.1,
  "hardWeight": 0.6,
  "casesFile": "cases.json"
}
```

> `judgeMaxTokens` must stay generous. On a reasoning model, thinking tokens count against `max_tokens` — a 500-token budget truncated the judge's JSON mid-sentence, which then read as a regression.

A case:

```json
{
  "name": "queue and worker",
  "input": "The API pushes heavy jobs to a Redis queue, a worker consumes it.",
  "assert": [
    { "type": "json_valid" },
    { "type": "json_path_contains", "path": "nodes[*].kind", "value": "queue" }
  ],
  "judge": [
    { "criterion": "The Redis queue is typed 'queue', not 'database'.", "weight": 2 }
  ]
}
```

---

## 🔬 Comparing models, not just prompts

The same mechanism answers "can I move to a cheaper model?":

```bash
node dist/cli.js run \
  --baseline prompts/v2.md --candidate prompts/v2.md \
  --baseline-model anthropic/claude-opus-5 \
  --candidate-model anthropic/claude-haiku-4.5
```

```
  CASE                      claude-opus-5    claude-haiku-4.5  Δ
  ────────────────────────────────────────────────────────────────
  non-linear speech         0.87             1.00              ▲ +0.13
  …
  ────────────────────────────────────────────────────────────────
  AVERAGE                   0.98             1.00              ▲ +0.02
```

Run against the whisper-to-diagram prompt, Haiku 4.5 matched Opus 5 on every case and beat it on one — a concrete, actionable answer rather than a guess.

---

## 📦 CLI reference

```bash
forge init                                  # scaffold forge.config.json + cases.json
forge run --baseline <a> --candidate <b>    # compare two variants

  --config <path>             config file            (default: forge.config.json)
  --out <path>                HTML report            (default: .forge/report.html)
  --baseline-model <model>    override baseline model
  --candidate-model <model>   override candidate model
  --no-cache                  ignore the response cache
  --json                      print the run record only
```

Exit codes: `0` clean, `1` regression detected, `2` usage or config error.

---

## ⚠️ Known limitations

- **Judge noise is reduced, not eliminated.** The coarse scale helps; a single sample per criterion still varies. Averaging several samples would cost proportionally more.
- **A saturated eval set measures nothing.** On the bundled example every case scores 1.00 on the baseline, so it can only detect degradation, never improvement. A good set keeps cases the current prompt actually fails.
- **The judge is the same family as the model under test.** Cross-family judging (a non-Claude judge) would reduce shared blind spots.
- **Cost.** 8 cases × 2 variants ≈ 44 calls. The cache makes iteration free, but the first run is not.
- **OpenRouter only.** The provider is one 60-line file; adding a direct Anthropic or OpenAI client is a small change.

---

## 📄 License

MIT
