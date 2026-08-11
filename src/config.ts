import * as z from "zod";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

/**
 * Une assertion déterministe. Elles forment le socle fiable de la note:
 * contrairement au juge LLM, elles donnent le même résultat à chaque exécution.
 */
export const AssertionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("json_valid") }),
  z.object({ type: z.literal("contains"), value: z.string(), ignoreCase: z.boolean().optional() }),
  z.object({ type: z.literal("not_contains"), value: z.string(), ignoreCase: z.boolean().optional() }),
  z.object({ type: z.literal("regex"), pattern: z.string(), flags: z.string().optional() }),
  /** Chemin type `nodes[0].id` ou `nodes[*].kind`. */
  z.object({ type: z.literal("json_path_exists"), path: z.string() }),
  z.object({ type: z.literal("json_path_equals"), path: z.string(), value: z.unknown() }),
  z.object({ type: z.literal("json_path_contains"), path: z.string(), value: z.string() }),
  z.object({ type: z.literal("json_length"), path: z.string(), min: z.number().optional(), max: z.number().optional() }),
]);

export const JudgeCriterionSchema = z.object({
  criterion: z.string().describe("Ce qui doit être vrai de la sortie, en une phrase."),
  weight: z.number().positive().default(1),
});

export const CaseSchema = z.object({
  name: z.string(),
  input: z.string(),
  /** Injecté tel quel dans le prompt à la place de {{input}}. */
  vars: z.record(z.string(), z.string()).optional(),
  assert: z.array(AssertionSchema).default([]),
  judge: z.array(JudgeCriterionSchema).default([]),
});

export const ConfigSchema = z.object({
  name: z.string().default("prompt-forge"),
  /** Modèle testé. Chaque variante de prompt tourne dessus. */
  model: z.string().default("anthropic/claude-opus-5"),
  /** Modèle qui note. Un modèle faible ici = des notes bruitées. */
  judgeModel: z.string().default("anthropic/claude-opus-5"),
  maxTokens: z.number().default(4000),
  /** Budget du juge. Sur un modèle à raisonnement il doit rester large. */
  judgeMaxTokens: z.number().default(2000),
  concurrency: z.number().default(4),
  /** En dessous de ce delta, une baisse est considérée comme une régression. */
  regressionThreshold: z.number().default(-0.1),
  /** Part de la note venant des assertions déterministes (le reste vient du juge). */
  hardWeight: z.number().min(0).max(1).default(0.6),
  casesFile: z.string().default("cases.json"),
});

export type Assertion = z.infer<typeof AssertionSchema>;
export type JudgeCriterion = z.infer<typeof JudgeCriterionSchema>;
export type EvalCase = z.infer<typeof CaseSchema>;
export type Config = z.infer<typeof ConfigSchema>;

export type LoadedConfig = {
  config: Config;
  cases: EvalCase[];
  /** Dossier du fichier de config: tous les chemins en dérivent. */
  root: string;
};

export async function loadConfig(configPath: string): Promise<LoadedConfig> {
  const absolute = resolve(configPath);
  const root = dirname(absolute);

  const raw = await readFile(absolute, "utf8").catch(() => {
    throw new Error(`Config introuvable: ${absolute}\nLancez "forge init" pour en créer une.`);
  });

  const parsed = ConfigSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    throw new Error(`Config invalide (${absolute}):\n${z.prettifyError(parsed.error)}`);
  }

  const casesPath = resolve(root, parsed.data.casesFile);
  const casesRaw = await readFile(casesPath, "utf8").catch(() => {
    throw new Error(`Jeu d'évaluation introuvable: ${casesPath}`);
  });

  const cases = z.array(CaseSchema).safeParse(JSON.parse(casesRaw));
  if (!cases.success) {
    throw new Error(`Jeu d'évaluation invalide (${casesPath}):\n${z.prettifyError(cases.error)}`);
  }
  if (cases.data.length === 0) {
    throw new Error(`Le jeu d'évaluation est vide: ${casesPath}`);
  }

  return { config: parsed.data, cases: cases.data, root };
}
