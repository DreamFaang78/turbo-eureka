import type { RawCandidate } from "@/types/pulse";
import { canonicalizeUrl, hashCanonicalUrl } from "@/lib/storage";

const FETCH_TIMEOUT_MS = 12_000;

function hoursAgoUnix(hours: number): number {
  return Math.floor(Date.now() / 1000) - hours * 60 * 60;
}

function daysAgoDate(days: number): string {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function isoHoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function makeCandidate(
  partial: Omit<RawCandidate, "id" | "canonical_url"> & { url: string },
): RawCandidate {
  const canonical_url = canonicalizeUrl(partial.url);
  return {
    ...partial,
    canonical_url,
    id: hashCanonicalUrl(canonical_url),
  };
}

function stripShowHn(title: string): string {
  return title.replace(/^Show HN:\s*/i, "").trim();
}

function formatStars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k ★`;
  return `${n} ★`;
}

// --- Hacker News (Algolia) ---

interface HnHit {
  objectID: string;
  title?: string;
  url?: string | null;
  points?: number;
  created_at?: string;
  story_text?: string | null;
}

async function fetchHn(): Promise<RawCandidate[]> {
  const since = hoursAgoUnix(28);
  const urls = [
    `https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&numericFilters=created_at_i>${since},points>15&hitsPerPage=25`,
    `https://hn.algolia.com/api/v1/search?tags=story&numericFilters=created_at_i>${since},points>85&hitsPerPage=25`,
  ];

  const results = await Promise.all(
    urls.map(async (url) => {
      const res = await fetchWithTimeout(url);
      if (!res.ok) throw new Error(`HN ${res.status}`);
      const data = (await res.json()) as { hits: HnHit[] };
      return data.hits ?? [];
    }),
  );

  const hits = results.flat();
  const seen = new Set<string>();
  const candidates: RawCandidate[] = [];

  for (const hit of hits) {
    if (!hit.title || seen.has(hit.objectID)) continue;
    seen.add(hit.objectID);

    const dest = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
    const discussion = `https://news.ycombinator.com/item?id=${hit.objectID}`;
    const points = hit.points ?? 0;

    candidates.push(
      makeCandidate({
        title: stripShowHn(hit.title),
        url: dest,
        discussion_url: dest === discussion ? undefined : discussion,
        source: "hn",
        raw_score: points,
        metric_label: `${points} pts`,
        summary_hint: hit.story_text?.slice(0, 200) || hit.title,
        published_at: hit.created_at || new Date().toISOString(),
      }),
    );
  }

  return candidates;
}

// --- GitHub ---

interface GhRepo {
  html_url: string;
  full_name: string;
  description: string | null;
  stargazers_count: number;
  created_at: string;
  language: string | null;
}

async function fetchGithub(): Promise<RawCandidate[]> {
  const since = daysAgoDate(7);
  const url = `https://api.github.com/search/repositories?q=created:>${since}+stars:>60&sort=stars&order=desc&per_page=25`;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "BuilderPulse/1.0",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const res = await fetchWithTimeout(url, { headers });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const data = (await res.json()) as { items: GhRepo[] };

  return (data.items ?? []).map((repo) =>
    makeCandidate({
      title: repo.full_name,
      url: repo.html_url,
      source: "github",
      raw_score: repo.stargazers_count,
      metric_label: formatStars(repo.stargazers_count),
      summary_hint:
        [repo.description, repo.language].filter(Boolean).join(" · ") ||
        repo.full_name,
      published_at: repo.created_at,
    }),
  );
}

// --- OpenRouter ---

interface OrModel {
  id: string;
  name?: string;
  created?: number;
  description?: string;
  pricing?: { prompt?: string; completion?: string };
}

async function fetchOpenRouter(): Promise<RawCandidate[]> {
  const res = await fetchWithTimeout("https://openrouter.ai/api/v1/models");
  if (!res.ok) throw new Error(`OpenRouter ${res.status}`);
  const data = (await res.json()) as { data: OrModel[] };
  const cutoff = hoursAgoUnix(48);

  return (data.data ?? [])
    .filter((m) => typeof m.created === "number" && m.created >= cutoff)
    .map((m) => {
      const promptPrice = m.pricing?.prompt ?? "0";
      const isFree = promptPrice === "0" || Number(promptPrice) === 0;
      const metric = isFree
        ? "FREE tier"
        : `$${(Number(promptPrice) * 1_000_000).toFixed(2)}/1M in`;

      return makeCandidate({
        title: m.name || m.id,
        url: `https://openrouter.ai/${m.id}`,
        source: "openrouter",
        raw_score: isFree ? 80 : 60,
        metric_label: metric,
        summary_hint: m.description?.slice(0, 200) || metric,
        published_at: new Date((m.created ?? 0) * 1000).toISOString(),
      });
    });
}

// --- Product Hunt ---

interface PhPost {
  id: string;
  name: string;
  tagline: string;
  url: string;
  votesCount: number;
  createdAt: string;
  website?: string;
}

async function fetchProductHunt(): Promise<RawCandidate[]> {
  const token = process.env.PRODUCTHUNT_TOKEN;
  if (!token) {
    console.warn("[pulse] PRODUCTHUNT_TOKEN unset — skipping Product Hunt");
    return [];
  }

  const postedAfter = isoHoursAgo(28);
  const query = `
    query {
      posts(first: 20, order: VOTES, postedAfter: "${postedAfter}") {
        edges {
          node {
            id
            name
            tagline
            url
            votesCount
            createdAt
            website
          }
        }
      }
    }
  `;

  const res = await fetchWithTimeout("https://api.producthunt.com/v2/api/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error(`Product Hunt ${res.status}`);

  const data = (await res.json()) as {
    data?: { posts?: { edges?: { node: PhPost }[] } };
    errors?: unknown;
  };
  if (data.errors) throw new Error("Product Hunt GraphQL errors");

  return (data.data?.posts?.edges ?? []).map(({ node }) => {
    const dest = node.website || node.url;
    return makeCandidate({
      title: node.name,
      url: dest,
      discussion_url: dest !== node.url ? node.url : undefined,
      source: "producthunt",
      raw_score: node.votesCount,
      metric_label: `${node.votesCount} ▲`,
      summary_hint: node.tagline || node.name,
      published_at: node.createdAt,
    });
  });
}

// --- Reddit RSS ---

const REDDIT_SUBS = ["SideProject", "LocalLLaMA", "vibecoding"] as const;

function parseAtomEntries(xml: string, sub: string): RawCandidate[] {
  const entries: RawCandidate[] = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/g;
  let match: RegExpExecArray | null;

  while ((match = entryRe.exec(xml)) !== null) {
    const block = match[1];
    const title = decodeXml(
      block.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "",
    ).trim();
    const link =
      block.match(/<link[^>]*href="([^"]+)"/)?.[1] ||
      block.match(/<id>([^<]+)<\/id>/)?.[1] ||
      "";
    const updated =
      block.match(/<updated>([^<]+)<\/updated>/)?.[1] ||
      new Date().toISOString();

    if (!title || !link) continue;

    entries.push(
      makeCandidate({
        title,
        url: link,
        source: "reddit",
        raw_score: 40,
        metric_label: `r/${sub}`,
        summary_hint: `Reddit r/${sub}`,
        published_at: updated,
      }),
    );
  }

  return entries;
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

interface RedditJsonChild {
  data?: {
    title?: string;
    url?: string;
    permalink?: string;
    created_utc?: number;
    score?: number;
  };
}

async function fetchRedditSubJson(sub: string): Promise<RawCandidate[]> {
  const url = `https://www.reddit.com/r/${sub}/top.json?t=day&limit=15`;
  const res = await fetchWithTimeout(url, {
    headers: {
      "User-Agent": "BuilderPulse/1.0 (+https://clientwise.tech/pulse)",
      Accept: "application/json",
    },
  });
  if (!res.ok) throw new Error(`Reddit JSON r/${sub} ${res.status}`);
  const data = (await res.json()) as {
    data?: { children?: RedditJsonChild[] };
  };

  return (data.data?.children ?? [])
    .map((child) => child.data)
    .filter((d): d is NonNullable<typeof d> => Boolean(d?.title && d?.permalink))
    .map((d) => {
      const thread = `https://www.reddit.com${d.permalink}`;
      const dest = d.url && !d.url.includes("reddit.com") ? d.url : thread;
      return makeCandidate({
        title: d.title!,
        url: dest,
        discussion_url: dest !== thread ? thread : undefined,
        source: "reddit",
        raw_score: d.score ?? 40,
        metric_label: `r/${sub}`,
        summary_hint: `Reddit r/${sub}`,
        published_at: new Date((d.created_utc ?? 0) * 1000).toISOString(),
      });
    });
}

async function fetchReddit(): Promise<RawCandidate[]> {
  const results = await Promise.all(
    REDDIT_SUBS.map(async (sub) => {
      const rssUrl = `https://www.reddit.com/r/${sub}/top/.rss?t=day&limit=15`;
      try {
        const res = await fetchWithTimeout(rssUrl, {
          headers: {
            "User-Agent": "BuilderPulse/1.0 (+https://clientwise.tech/pulse)",
            Accept: "application/atom+xml, application/xml, text/xml",
          },
        });
        if (res.ok) {
          const xml = await res.text();
          const parsed = parseAtomEntries(xml, sub);
          if (parsed.length > 0) return parsed;
        }
        console.warn(
          `[pulse] Reddit RSS r/${sub} ${res.status}; falling back to JSON`,
        );
      } catch (err) {
        console.warn(`[pulse] Reddit RSS r/${sub} failed; falling back to JSON`, err);
      }
      return fetchRedditSubJson(sub);
    }),
  );
  return results.flat();
}

export async function fetchAllPulseCandidates(): Promise<RawCandidate[]> {
  const adapters: { name: string; run: () => Promise<RawCandidate[]> }[] = [
    { name: "hn", run: fetchHn },
    { name: "github", run: fetchGithub },
    { name: "openrouter", run: fetchOpenRouter },
    { name: "producthunt", run: fetchProductHunt },
    { name: "reddit", run: fetchReddit },
  ];

  const settled = await Promise.allSettled(adapters.map((a) => a.run()));
  const all: RawCandidate[] = [];

  settled.forEach((result, i) => {
    const name = adapters[i].name;
    if (result.status === "fulfilled") {
      console.log(`[pulse] ${name}: ${result.value.length} candidates`);
      all.push(...result.value);
    } else {
      console.warn(`[pulse] ${name} adapter failed:`, result.reason);
    }
  });

  // Deduplicate by id within the batch (keep highest raw_score)
  const byId = new Map<string, RawCandidate>();
  for (const c of all) {
    const prev = byId.get(c.id);
    if (!prev || c.raw_score > prev.raw_score) byId.set(c.id, c);
  }

  return [...byId.values()].sort((a, b) => b.raw_score - a.raw_score);
}
