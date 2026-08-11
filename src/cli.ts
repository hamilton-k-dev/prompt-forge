#!/usr/bin/env node
import { execSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { loadConfig } from "./config.js";
import { renderHtml } from "./report/html.js";
import { printReport } from "./report/console.js";
import { runVariant } from "./runner.js";
import { compare } from "./score.js";

type Args = Record<string, string | boolean>;

function parseArgs(argv: string[]): { command: string; args: Args } {
  const [command = "help", ...rest] = argv;
  const args: Args = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i]!;
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = rest[i + 1];
    if (next && !next.startsWith("--")) {
      args[key] = next;
      i += 1;
    } else {
      args[key] = true;
    }
  }
  return { command, args };
}

function currentCommit(): string | null {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

const HELP = `
prompt-forge — an A/B test harness for prompts

  forge run --baseline <prompt> --candidate <prompt> [options]

    --config <path>             Config file          (default: forge.config.json)
    --out <path>                HTML report          (default: .forge/report.html)
    --baseline-model <model>    Override the baseline model
    --candidate-model <model>   Override the candidate model
    --no-cache                  Ignore the response cache
    --json                      Print the run record only

  Exits 1 when a regression is detected, so it can block a CI pipeline.
`;

async function run(args: Args): Promise<number> {
  const baselinePath = args.baseline;
  const candidatePath = args.candidate;
  if (typeof baselinePath !== "string" || typeof candidatePath !== "string") {
    console.error("Both --baseline <prompt> and --candidate <prompt> are required.");
    return 2;
  }

  const configPath = typeof args.config === "string" ? args.config : "forge.config.json";
  const { config, cases, root } = await loadConfig(configPath);

  const forgeDir = join(root, ".forge");
  const cacheDir = args["no-cache"] ? null : join(forgeDir, "cache");
  const quiet = args.json === true;

  const baselineModel = typeof args["baseline-model"] === "string" ? args["baseline-model"] : config.model;
  const candidateModel = typeof args["candidate-model"] === "string" ? args["candidate-model"] : config.model;


  if (!quiet) {
    const models =
      baselineModel === candidateModel ? config.model : `${baselineModel} vs ${candidateModel}`;
    console.log(
      `\n  ${cases.length} cases · ${models} · judge ${config.judgeModel}${cacheDir ? "" : " · no cache"}`,
    );
  }

  const [baseline, candidate] = await Promise.all([
    runVariant(resolve(root, baselinePath), cases, config, cacheDir, baselineModel),
    runVariant(resolve(root, candidatePath), cases, config, cacheDir, candidateModel),
  ]);

  if (baselineModel !== candidateModel) {
    baseline.label = baselineModel.split("/").pop() ?? baseline.label;
    candidate.label = candidateModel.split("/").pop() ?? candidate.label;
  }

  const verdict = compare(baseline, candidate, config.regressionThreshold);

  const record = {
    name: config.name,
    date: new Date().toISOString(),
    commit: currentCommit(),
    model: config.model,
    judgeModel: config.judgeModel,
    baseline,
    candidate,
    verdict,
  };

  await mkdir(join(forgeDir, "runs"), { recursive: true });
  const stamp = record.date.replace(/[:.]/g, "-");
  await writeFile(join(forgeDir, "runs", `${stamp}.json`), JSON.stringify(record, null, 2));

  const htmlPath = resolve(root, typeof args.out === "string" ? args.out : ".forge/report.html");
  await writeFile(
    htmlPath,
    renderHtml(baseline, candidate, verdict, {
      name: config.name,
      judgeModel: config.judgeModel,
      date: new Date().toLocaleString("fr-FR"),
      commit: record.commit,
    }),
  );

  if (quiet) {
    console.log(JSON.stringify(record, null, 2));
  } else {
    printReport(baseline, candidate, verdict);
    console.log(`  Report: ${htmlPath}\n`);
  }

  return verdict.regressions.length ? 1 : 0;
}

async function init(): Promise<number> {
  const config = {
    name: "my-prompt",
    model: "anthropic/claude-opus-5",
    judgeModel: "anthropic/claude-opus-5",
    regressionThreshold: -0.1,
    hardWeight: 0.6,
    casesFile: "cases.json",
  };
  const cases = [
    {
      name: "example case",
      input: "Replace this with a real input.",
      assert: [{ type: "json_valid" }],
      judge: [{ criterion: "The answer actually addresses the question asked." }],
    },
  ];
  await writeFile("forge.config.json", `${JSON.stringify(config, null, 2)}\n`);
  await writeFile("cases.json", `${JSON.stringify(cases, null, 2)}\n`);
  console.log("Created: forge.config.json and cases.json");
  return 0;
}

const { command, args } = parseArgs(process.argv.slice(2));

try {
  let code = 0;
  if (command === "run") code = await run(args);
  else if (command === "init") code = await init();
  else {
    console.log(HELP);
    code = command === "help" || args.help ? 0 : 2;
  }
  process.exit(code);
} catch (err) {
  console.error(`\n  ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(2);
}
