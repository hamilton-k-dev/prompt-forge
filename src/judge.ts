import type { JudgeCriterion } from "./config.js";
import { complete } from "./provider.js";

export type JudgeResult = {
  criterion: string;
  weight: number;
  /** null quand le verdict est inexploitable: c'est une panne, pas un zéro. */
  score: number | null;
  reason: string;
  error?: string;
};

/**
 * Échelle volontairement grossière (0 / 0.5 / 1).
 *
 * Un juge LLM à qui l'on demande une note continue rend 0.72 puis 0.85 pour la
 * même sortie: sur un écart de 0.05 entre deux variantes, on ne mesure plus que
 * son bruit. Trois paliers explicites sont nettement plus reproductibles.
 */
const SYSTEM = `Tu évalues la sortie d'un modèle contre un critère unique.

Réponds UNIQUEMENT avec un objet JSON: {"score": 0 | 0.5 | 1, "reason": "..."}

Barème:
- 1   : le critère est pleinement respecté.
- 0.5 : partiellement respecté, avec un défaut réel mais mineur.
- 0   : non respecté.

"reason" tient en une phrase et cite l'élément précis qui justifie la note.
N'évalue que le critère donné, rien d'autre. Ne pénalise pas le style.`;

const SCHEMA = {
  type: "object",
  properties: {
    score: { type: "number", enum: [0, 0.5, 1] },
    reason: { type: "string" },
  },
  required: ["score", "reason"],
  additionalProperties: false,
};

export async function judge(
  input: string,
  output: string,
  criteria: JudgeCriterion[],
  options: { model: string; maxTokens: number; cacheDir: string | null },
): Promise<JudgeResult[]> {
  return Promise.all(
    criteria.map(async ({ criterion, weight }): Promise<JudgeResult> => {
      const { text } = await complete(
        [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: `CRITÈRE:\n${criterion}\n\nENTRÉE DONNÉE AU MODÈLE:\n"""${input}"""\n\nSORTIE À ÉVALUER:\n"""${output}"""`,
          },
        ],
        {
          model: options.model,
          // Généreux volontairement: sur un modèle à raisonnement, les jetons de
          // réflexion s'imputent sur max_tokens et tronquent la réponse.
          maxTokens: options.maxTokens,
          cacheDir: options.cacheDir,
          jsonSchema: { name: "verdict", schema: SCHEMA },
        },
      );

      try {
        const parsed = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")) as {
          score?: number;
          reason?: string;
        };
        const raw = typeof parsed.score === "number" ? parsed.score : 0;
        // On force le palier le plus proche: un juge bavard renvoie parfois 0.8.
        const score = [0, 0.5, 1].reduce((best, step) =>
          Math.abs(step - raw) < Math.abs(best - raw) ? step : best,
        );
        if (typeof parsed.score !== "number") {
          return { criterion, weight, score: null, reason: "", error: "verdict sans score" };
        }
        return { criterion, weight, score, reason: parsed.reason ?? "" };
      } catch {
        // Cause la plus fréquente: la réponse a été tronquée parce que le
        // raisonnement du modèle a consommé le budget max_tokens.
        return {
          criterion,
          weight,
          score: null,
          reason: "",
          error: `verdict illisible (${text.length} caractères reçus)`,
        };
      }
    }),
  );
}
