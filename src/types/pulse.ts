export type PulseSource = "hn" | "github" | "openrouter" | "producthunt" | "reddit";

export type PulseTag = "models" | "agents" | "devtools" | "open-source" | "launches";

export interface RawCandidate {
  id: string; // First 16 hex chars of SHA-256(canonical_url)
  canonical_url: string;
  title: string;
  url: string;
  discussion_url?: string;
  source: PulseSource;
  raw_score: number; // Normalized signal score for initial sorting
  metric_label: string; // e.g., "342 pts", "1.4k ★", "FREE tier", "210 ▲"
  summary_hint: string; // Raw tagline, repo description, or model pricing metadata
  published_at: string; // ISO-8601 timestamp
}

export interface PulseItem {
  id: string;
  rank: number; // 1 to 20
  title: string; // Clean product/repo/model title (max 110 chars)
  url: string; // Direct destination URL
  discussion_url?: string; // HN/PH/Reddit thread URL when distinct from `url`
  source: PulseSource;
  metric_label: string;
  tag: PulseTag;
  why_builders_care: string; // Concrete 1-line engineering/product takeaway (max 140 chars)
}

export interface DailyPulseEdition {
  date: string; // "YYYY-MM-DD" (UTC)
  generated_at: string; // ISO-8601 timestamp
  items: PulseItem[]; // Strictly 20 items
  x_thread: string[]; // 6-tweet thread ready to copy/post
  linkedin_post: string; // Scannable LinkedIn post ready to copy/post
}
