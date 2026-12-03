import type {
  DailyPulseEdition,
  PulseItem,
  PulseTag,
  RawCandidate,
} from "@/types/pulse";

const VALID_TAGS: PulseTag[] = [
  "models",
  "agents",
  "devtools",
  "open-source",
  "launches",
];

const BANNED_WORDS = ["revolutionary", "game-changer", "seamless"];

interface CompactCandidate {
  candidate_id: string;
  source: string;
  title: string;
  metric: string;
  hint: string;
}

interface LlmCuratedItem {
  candidate_id: string;
  tag: string;
  title?: string;
  why_builders_care: string;
}

interface LlmCuratedResponse {
  items: LlmCuratedItem[];
  x_thread: string[];
  linkedin_post: string;
}

function compactCandidates(candidates: RawCandidate[]): CompactCandidate[] {
  return candidates.slice(0, 65).map((c) => ({
    candidate_id: c.id,
    source: c.source,
    title: c.title.slice(0, 110),
    metric: c.metric_label,
    hint: c.summary_hint.slice(0, 160),
  }));
}

function systemPrompt(): string {
  return `You are the curator for Builder Pulse, a daily AI & developer launch digest.
Rules:
1. Select exactly 20 highest-signal items. Deduplicate cross-posts (same product/repo on multiple sources).
2. Assign exactly one tag per item from: models | agents | devtools | open-source | launches.
3. Write why_builders_care (<=140 chars): concrete engineering utility, benchmark gain, or pricing impact. Ban fluff words: revolutionary, game-changer, seamless.
4. Optionally clean title (<=110 chars).
5. Generate x_thread: exactly 6 tweets. Last tweet MUST end with: Full top 20 + links: https://clientwise.tech/pulse
6. Generate linkedin_post: scannable summary ending with https://clientwise.tech/pulse
Return JSON only matching:
{"items":[{"candidate_id":"...","tag":"...","title":"...","why_builders_care":"..."}],"x_thread":["..."],"linkedin_post":"..."}`;
}

function sanitizeTakeaway(text: string): string {
  let out = text.replace(/\s+/g, " ").trim();
  for (const word of BANNED_WORDS) {
    const re = new RegExp(word, "gi");
    out = out.replace(re, "").replace(/\s{2,}/g, " ").trim();
  }
  if (out.length > 140) out = out.slice(0, 137) + "...";
  return out || "Worth a look for builders shipping this week.";
}

function inferTag(c: RawCandidate): PulseTag {
  const hay = `${c.title} ${c.summary_hint} ${c.source}`.toLowerCase();
  if (
    /model|llm|gpt|claude|gemini|llama|mistral|openrouter|inference/.test(hay)
  ) {
    return "models";
  }
  if (/agent|autonomous|orchestrat|multi-agent|crewai|langgraph/.test(hay)) {
    return "agents";
  }
  if (
    /cli|sdk|ide|devtools|developer tools|vscode|cursor|lint|test|deploy|ci/.test(
      hay,
    )
  ) {
    return "devtools";
  }
  if (
    c.source === "github" ||
    /open.?source|github\.com|mit license|apache/.test(hay)
  ) {
    return "open-source";
  }
  return "launches";
}

function defaultTakeaway(c: RawCandidate): string {
  const hint = c.summary_hint.replace(/\s+/g, " ").trim().slice(0, 100);
  return sanitizeTakeaway(
    hint
      ? `${hint} (${c.metric_label})`
      : `${c.title} — ${c.metric_label} from ${c.source}`,
  );
}

function buildSocialFallback(
  date: string,
  items: PulseItem[],
): Pick<DailyPulseEdition, "x_thread" | "linkedin_post"> {
  const top = items.slice(0, 5);
  const lines = top.map(
    (i) => `${i.rank}. ${i.title} — ${i.why_builders_care}`,
  );

  const x_thread = [
    `Builder Pulse ${date}: top AI & developer launches worth your morning.`,
    ...lines.slice(0, 4).map((l) => l.slice(0, 260)),
    `Full top 20 + links: https://clientwise.tech/pulse`,
  ].slice(0, 6);

  while (x_thread.length < 6) {
    x_thread.splice(
      x_thread.length - 1,
      0,
      `Also watching: ${items[x_thread.length]?.title ?? "more launches"}`,
    );
  }

  const linkedin_post = [
    `Builder Pulse — ${date}`,
    "",
    "Today's top AI & developer launches:",
    "",
    ...lines,
    "",
    "https://clientwise.tech/pulse",
  ].join("\n");

  return { x_thread, linkedin_post };
}

function mapCuratedToEdition(
  date: string,
  candidates: RawCandidate[],
  curated: LlmCuratedResponse,
): DailyPulseEdition {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const used = new Set<string>();
  const items: PulseItem[] = [];

  for (const row of curated.items ?? []) {
    if (items.length >= 20) break;
    const c = byId.get(row.candidate_id);
    if (!c || used.has(c.id)) continue;
    used.add(c.id);

    const tag = VALID_TAGS.includes(row.tag as PulseTag)
      ? (row.tag as PulseTag)
      : inferTag(c);

    items.push({
      id: c.id,
      rank: items.length + 1,
      title: (row.title || c.title).slice(0, 110),
      url: c.url,
      discussion_url: c.discussion_url,
      source: c.source,
      metric_label: c.metric_label,
      tag,
      why_builders_care: sanitizeTakeaway(row.why_builders_care || defaultTakeaway(c)),
    });
  }

  // Backfill if LLM returned fewer than 20
  for (const c of candidates) {
    if (items.length >= 20) break;
    if (used.has(c.id)) continue;
    used.add(c.id);
    items.push({
      id: c.id,
      rank: items.length + 1,
      title: c.title.slice(0, 110),
      url: c.url,
      discussion_url: c.discussion_url,
      source: c.source,
      metric_label: c.metric_label,
      tag: inferTag(c),
      why_builders_care: defaultTakeaway(c),
    });
  }

  const social =
    Array.isArray(curated.x_thread) &&
    curated.x_thread.length >= 1 &&
    typeof curated.linkedin_post === "string"
      ? {
          x_thread: curated.x_thread.slice(0, 6),
          linkedin_post: curated.linkedin_post,
        }
      : buildSocialFallback(date, items);

  // Ensure CTA on last tweet
  if (social.x_thread.length > 0) {
    const last = social.x_thread[social.x_thread.length - 1];
    if (!last.includes("clientwise.tech/pulse")) {
      social.x_thread[social.x_thread.length - 1] =
        `${last}\nFull top 20 + links: https://clientwise.tech/pulse`;
    }
  }
  while (social.x_thread.length < 6) {
    social.x_thread.push(
      `Full top 20 + links: https://clientwise.tech/pulse`,
    );
  }

  return {
    date,
    generated_at: new Date().toISOString(),
    items: items.slice(0, 20),
    x_thread: social.x_thread.slice(0, 6),
    linkedin_post: social.linkedin_post.includes("clientwise.tech/pulse")
      ? social.linkedin_post
      : `${social.linkedin_post.trim()}\n\nhttps://clientwise.tech/pulse`,
  };
}

function deterministicCurate(
  date: string,
  candidates: RawCandidate[],
): DailyPulseEdition {
  console.warn("[pulse] Using deterministic keyword fallback curator");
  const items: PulseItem[] = candidates.slice(0, 20).map((c, i) => ({
    id: c.id,
    rank: i + 1,
    title: c.title.slice(0, 110),
    url: c.url,
    discussion_url: c.discussion_url,
    source: c.source,
    metric_label: c.metric_label,
    tag: inferTag(c),
    why_builders_care: defaultTakeaway(c),
  }));

  const social = buildSocialFallback(date, items);
  return {
    date,
    generated_at: new Date().toISOString(),
    items,
    ...social,
  };
}

async function callGemini(
  candidates: CompactCandidate[],
): Promise<LlmCuratedResponse> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY unset");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${key}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt() }] },
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Curate today's Builder Pulse from these candidates:\n${JSON.stringify(candidates)}`,
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.3,
      },
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gemini ${res.status}: ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini returned empty content");
  return JSON.parse(text) as LlmCuratedResponse;
}

async function callOpenRouter(
  candidates: CompactCandidate[],
): Promise<LlmCuratedResponse> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY unset");

  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
      "HTTP-Referer": "https://clientwise.tech/pulse",
      "X-Title": "Builder Pulse",
    },
    body: JSON.stringify({
      model: "openrouter/free",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt() },
        {
          role: "user",
          content: `Curate today's Builder Pulse from these candidates:\n${JSON.stringify(candidates)}`,
        },
      ],
      temperature: 0.3,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`OpenRouter ${res.status}: ${body.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error("OpenRouter returned empty content");
  return JSON.parse(text) as LlmCuratedResponse;
}

export async function curatePulseEdition(
  date: string,
  candidates: RawCandidate[],
): Promise<DailyPulseEdition> {
  if (candidates.length === 0) {
    throw new Error("No candidates available to curate");
  }

  const compact = compactCandidates(candidates);

  try {
    const curated = await callGemini(compact);
    return mapCuratedToEdition(date, candidates, curated);
  } catch (geminiErr) {
    console.warn("[pulse] Gemini curation failed:", geminiErr);
    try {
      const curated = await callOpenRouter(compact);
      return mapCuratedToEdition(date, candidates, curated);
    } catch (orErr) {
      console.warn("[pulse] OpenRouter curation failed:", orErr);
      return deterministicCurate(date, candidates);
    }
  }
}
