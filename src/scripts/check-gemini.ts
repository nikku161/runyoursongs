/**
 * Does the Gemini key actually work, and is the configured model real?
 *
 * Run with:  npm run check:gemini
 *
 * Vibe classification no longer uses an LLM (it is derived deterministically from ReccoBeats
 * audio features, to stay inside Spotify's Developer Terms — see src/vibe/fromFeatures.ts).
 * Gemini is still used for avatar generation and the adaptive coach, both of which fail
 * *quietly*: a wrong key, an expired key, a non-existent model, or an exhausted free-tier quota
 * all look the same from the outside. This script makes each of those say so out loud.
 *
 * Two checks, in order, because the second only makes sense if the first passed:
 *   1. Is a key set, and which provider would the app pick?
 *   2. Does the model in GEMINI_MODEL exist and support generateContent? Asked by listing the
 *      models the key can actually see, so the answer comes from Google rather than memory.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { config } from "../config.ts";

for (const name of [".env.local", ".env"]) {
  const envPath = path.resolve(process.cwd(), name);
  if (existsSync(envPath)) process.loadEnvFile(envPath);
}

interface ModelInfo {
  name: string;
  supportedGenerationMethods?: string[];
}

async function listModels(key: string): Promise<ModelInfo[] | null> {
  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",
      {
        headers: { "x-goog-api-key": key },
      },
    );
    if (!res.ok) {
      const body = await res.text();
      console.log(`  Could not list models: HTTP ${res.status}`);
      console.log(`  ${body.slice(0, 300)}`);
      if (res.status === 400 || res.status === 403) {
        console.log(
          "  That status usually means the key is invalid, revoked, or not enabled for",
        );
        console.log("  the Generative Language API.");
      }
      return null;
    }
    const json = (await res.json()) as { models?: ModelInfo[] };
    return json.models ?? [];
  } catch (e) {
    console.log(`  Network error listing models: ${(e as Error).message}`);
    return null;
  }
}

async function main() {
  console.log("\n1. Provider");
  const key = config.geminiApiKey;
  if (!key) {
    console.log("   GEMINI_API_KEY is NOT set.");
    if (config.anthropicApiKey) {
      console.log("   ANTHROPIC_API_KEY is set, so the coach would fall back to Claude.");
    } else {
      console.log(
        "   ANTHROPIC_API_KEY is not set either, so avatar generation and the coach are OFF.",
      );
    }
    console.log("\n   Add GEMINI_API_KEY to .env.local and run this again.\n");
    process.exit(1);
  }
  console.log(
    `   GEMINI_API_KEY is set (${key.length} chars, ending ...${key.slice(-4)}).`,
  );
  console.log(`   GEMINI_MODEL resolves to "${config.geminiModel}".`);

  console.log("\n2. Model");
  const models = await listModels(key);
  if (!models) {
    console.log("\n   Stopping: the key could not even list models.\n");
    process.exit(1);
  }
  const usable = models
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""));
  const configured = config.geminiModel;
  if (usable.includes(configured)) {
    console.log(`   OK: "${configured}" exists and supports generateContent.`);
    console.log("\n   VERDICT: Gemini is reachable and the configured model is valid.\n");
    return;
  }
  console.log(
    `   PROBLEM: "${configured}" is not in the list of models this key can call.`,
  );
  console.log("   Every generateContent request would 404, and the app would swallow it.");
  const flashes = usable.filter((m) => m.includes("flash")).slice(0, 12);
  console.log(`   Flash models available to you: ${flashes.join(", ") || "(none)"}`);
  console.log("   Set GEMINI_MODEL in .env.local to one of those.");
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
