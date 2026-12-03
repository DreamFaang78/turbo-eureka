import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import type { Handler } from "aws-lambda";
import { fetchAllPulseCandidates } from "@/workers/adapters/pulse-sources";
import { curatePulseEdition } from "@/lib/llm-pulse";
import {
  filterSeenIds,
  recordPublishedIds,
  writePulseEdition,
} from "@/lib/storage";
import type { DailyPulseEdition, RawCandidate } from "@/types/pulse";

function utcDateString(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Prefer unseen candidates. If fewer than 20 remain (e.g. same-day re-run),
 * backfill from highest-scoring candidates so every edition has 20 items.
 */
function applyDedup(
  candidates: RawCandidate[],
  seen: Set<string>,
): RawCandidate[] {
  const unseen = candidates.filter((c) => !seen.has(c.id));
  if (unseen.length >= 20) return unseen;

  console.warn(
    `[pulse] Only ${unseen.length} unseen candidates; backfilling from top scores`,
  );
  const used = new Set(unseen.map((c) => c.id));
  const merged = [...unseen];
  for (const c of candidates) {
    if (merged.length >= 65) break;
    if (used.has(c.id)) continue;
    used.add(c.id);
    merged.push(c);
  }
  return merged;
}

export async function runIngestPulse(): Promise<DailyPulseEdition> {
  const date = utcDateString();
  console.log(`[pulse] Starting ingest for ${date}`);

  const candidates = await fetchAllPulseCandidates();
  console.log(`[pulse] Fetched ${candidates.length} unique candidates`);

  if (candidates.length < 20) {
    throw new Error(
      `Insufficient candidates (${candidates.length}); need at least 20`,
    );
  }

  const seen = await filterSeenIds(candidates.map((c) => c.id));
  console.log(`[pulse] ${seen.size} candidates already published in 30d window`);

  const pool = applyDedup(candidates, seen);
  const edition = await curatePulseEdition(date, pool);

  if (edition.items.length !== 20) {
    throw new Error(
      `Curator produced ${edition.items.length} items; expected exactly 20`,
    );
  }

  await writePulseEdition(edition);
  await recordPublishedIds(edition.items.map((i) => i.id));

  console.log(
    `[pulse] Published ${edition.items.length} items to latest + archive/${date}.json`,
  );
  return edition;
}

export const handler: Handler = async () => {
  const edition = await runIngestPulse();
  return {
    statusCode: 200,
    body: JSON.stringify({
      ok: true,
      date: edition.date,
      itemCount: edition.items.length,
    }),
  };
};

async function main(): Promise<void> {
  const edition = await runIngestPulse();
  console.log(
    JSON.stringify(
      {
        date: edition.date,
        generated_at: edition.generated_at,
        itemCount: edition.items.length,
        top: edition.items.slice(0, 3).map((i) => ({
          rank: i.rank,
          title: i.title,
          tag: i.tag,
        })),
      },
      null,
      2,
    ),
  );
}

const entry = process.argv[1] ? resolve(process.argv[1]) : "";
const thisFile = fileURLToPath(import.meta.url);
const isDirectRun =
  Boolean(entry) &&
  (thisFile === entry ||
    thisFile === `${entry}.ts` ||
    entry.replace(/\\/g, "/").endsWith("/ingest-pulse.ts") ||
    entry.replace(/\\/g, "/").endsWith("/ingest-pulse"));

if (isDirectRun) {
  main().catch((err) => {
    console.error("[pulse] Ingest failed:", err);
    process.exit(1);
  });
}
