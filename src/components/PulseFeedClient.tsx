"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  MessageSquare,
} from "lucide-react";
import type { DailyPulseEdition, PulseItem, PulseTag } from "@/types/pulse";

const TAGS: { key: PulseTag | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "models", label: "Models" },
  { key: "agents", label: "Agents" },
  { key: "devtools", label: "DevTools" },
  { key: "open-source", label: "Open Source" },
  { key: "launches", label: "Launches" },
];

const SOURCE_SHORT: Record<PulseItem["source"], string> = {
  hn: "HN",
  github: "GH",
  openrouter: "OR",
  producthunt: "PH",
  reddit: "RD",
};

function previousUtcDate(date: string): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function rankLabel(rank: number): string {
  return String(rank).padStart(2, "0");
}

interface Props {
  edition: DailyPulseEdition;
  isArchive?: boolean;
}

export default function PulseFeedClient({ edition, isArchive = false }: Props) {
  const [filter, setFilter] = useState<PulseTag | "all">("all");
  const [activeIdx, setActiveIdx] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copied, setCopied] = useState<"x" | "li" | null>(null);
  const [email, setEmail] = useState("");
  const [subscribeState, setSubscribeState] = useState<
    "idle" | "loading" | "ok" | "error"
  >("idle");
  const [subscribeMsg, setSubscribeMsg] = useState("");

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: edition.items.length };
    for (const tag of TAGS) {
      if (tag.key === "all") continue;
      map[tag.key] = edition.items.filter((i) => i.tag === tag.key).length;
    }
    return map;
  }, [edition.items]);

  const visible = useMemo(() => {
    if (filter === "all") return edition.items;
    return edition.items.filter((i) => i.tag === filter);
  }, [edition.items, filter]);

  useEffect(() => {
    setActiveIdx(0);
  }, [filter]);

  const copyText = useCallback(async (key: "x" | "li", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "j") {
        e.preventDefault();
        setActiveIdx((i) => Math.min(i + 1, Math.max(visible.length - 1, 0)));
      } else if (e.key === "k") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(i - 1, 0));
      } else if (e.key === "o" || e.key === "Enter") {
        const item = visible[activeIdx];
        if (item) {
          e.preventDefault();
          window.open(item.url, "_blank", "noopener,noreferrer");
        }
      } else if (/^[1-6]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (TAGS[idx]) {
          e.preventDefault();
          setFilter(TAGS[idx].key);
        }
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeIdx, visible]);

  async function onSubscribe(e: React.FormEvent) {
    e.preventDefault();
    setSubscribeState("loading");
    setSubscribeMsg("");
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setSubscribeState("error");
        setSubscribeMsg(data.error || "Subscribe failed");
        return;
      }
      setSubscribeState("ok");
      setSubscribeMsg("You're on the list.");
      setEmail("");
    } catch {
      setSubscribeState("error");
      setSubscribeMsg("Network error");
    }
  }

  const prevDate = previousUtcDate(edition.date);
  const xText = edition.x_thread.join("\n\n");

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="relative flex h-2 w-2 shrink-0"
              aria-hidden
            >
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            <h1 className="truncate text-base font-semibold tracking-tight text-zinc-100">
              Builder Pulse
            </h1>
            <span className="font-mono text-xs text-zinc-500">
              {edition.date}
            </span>
            {isArchive && (
              <span className="rounded border border-zinc-800 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-zinc-500">
                Archive
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href={`/pulse/${prevDate}`}
              className="hidden text-sm text-zinc-400 transition hover:text-zinc-100 sm:inline"
            >
              ← Prev Day
            </Link>
            <button
              type="button"
              onClick={() => setDrawerOpen((o) => !o)}
              className="rounded-md bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-950 transition hover:bg-white"
            >
              Export Thread
            </button>
          </div>
        </div>

        {drawerOpen && (
          <div className="border-t border-zinc-800/80 bg-zinc-950/95">
            <div className="mx-auto grid max-w-3xl gap-4 px-4 py-4 sm:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-sm font-medium text-zinc-200">X Thread</h2>
                  <button
                    type="button"
                    onClick={() => copyText("x", xText)}
                    className="inline-flex items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-900"
                  >
                    {copied === "x" ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" /> Copied ✓
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy
                      </>
                    )}
                  </button>
                </div>
                <ol className="space-y-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3 text-xs leading-relaxed text-zinc-300">
                  {edition.x_thread.map((tweet, i) => (
                    <li key={i} className="whitespace-pre-wrap">
                      <span className="mr-1 font-mono text-zinc-600">
                        {i + 1}.
                      </span>
                      {tweet}
                    </li>
                  ))}
                </ol>
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-sm font-medium text-zinc-200">
                    LinkedIn Post
                  </h2>
                  <button
                    type="button"
                    onClick={() => copyText("li", edition.linkedin_post)}
                    className="inline-flex items-center gap-1 rounded border border-zinc-800 px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-900"
                  >
                    {copied === "li" ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" /> Copied ✓
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-3 font-sans text-xs leading-relaxed text-zinc-300">
                  {edition.linkedin_post}
                </pre>
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <form
          onSubmit={onSubscribe}
          className="flex flex-col gap-2 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 sm:flex-row sm:items-center"
        >
          <p className="flex-1 text-sm text-zinc-400">
            Get the top 20 AI &amp; dev launches at 7 AM ET
          </p>
          <div className="flex gap-2">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-600 sm:w-48"
            />
            <button
              type="submit"
              disabled={subscribeState === "loading"}
              className="rounded-md bg-emerald-400 px-3 py-1.5 text-sm font-medium text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60"
            >
              {subscribeState === "loading" ? "…" : "Subscribe"}
            </button>
          </div>
          {subscribeMsg && (
            <p
              className={`w-full text-xs ${
                subscribeState === "ok" ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {subscribeMsg}
            </p>
          )}
        </form>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {TAGS.map((tag, i) => {
            const active = filter === tag.key;
            return (
              <button
                key={tag.key}
                type="button"
                onClick={() => setFilter(tag.key)}
                className={`shrink-0 rounded-md px-3 py-1.5 text-sm transition ${
                  active
                    ? "bg-zinc-100 font-medium text-zinc-950"
                    : "border border-zinc-800 text-zinc-400 hover:bg-zinc-900/70 hover:text-zinc-200"
                }`}
                title={`Shortcut: ${i + 1}`}
              >
                {tag.label}
                <span className="ml-1.5 font-mono text-xs opacity-70">
                  ({counts[tag.key] ?? 0})
                </span>
              </button>
            );
          })}
        </div>

        <div className="overflow-hidden rounded-xl border border-zinc-800/80 divide-y divide-zinc-800/60">
          {visible.length === 0 ? (
            <p className="p-6 text-sm text-zinc-500">
              No items in this category today.
            </p>
          ) : (
            visible.map((item, idx) => {
              const isActive = idx === activeIdx;
              const showThread =
                Boolean(item.discussion_url) &&
                item.discussion_url !== item.url;

              return (
                <article
                  key={item.id}
                  onMouseEnter={() => setActiveIdx(idx)}
                  className={`group px-4 py-3.5 transition ${
                    isActive
                      ? "bg-zinc-900/70 ring-1 ring-inset ring-emerald-400/40"
                      : "hover:bg-zinc-900/70"
                  }`}
                >
                  <div className="flex gap-3">
                    <span className="w-7 shrink-0 pt-0.5 font-mono text-sm text-zinc-500">
                      {rankLabel(item.rank)}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start gap-2">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[15px] font-medium leading-snug text-zinc-100 transition hover:text-white"
                        >
                          {item.title}
                          <ArrowUpRight className="ml-1 inline h-3.5 w-3.5 align-[-2px] text-zinc-500 opacity-0 transition group-hover:opacity-100" />
                        </a>
                        {showThread && (
                          <a
                            href={item.discussion_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-0.5 shrink-0 text-zinc-500 hover:text-zinc-300"
                            title="Discussion thread"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded border border-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-400">
                          {SOURCE_SHORT[item.source]} · {item.metric_label}
                        </span>
                        <span className="rounded border border-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-500">
                          #{item.tag}
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed text-zinc-300">
                        <span className="font-medium text-emerald-400">
                          Why builders care:{" "}
                        </span>
                        {item.why_builders_care}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>

        <p className="pt-2 text-center text-xs text-zinc-600">
          <kbd className="font-mono text-zinc-500">j</kbd>/
          <kbd className="font-mono text-zinc-500">k</kbd> navigate ·{" "}
          <kbd className="font-mono text-zinc-500">o</kbd> open ·{" "}
          <kbd className="font-mono text-zinc-500">1–6</kbd> filters
        </p>
      </main>

      <footer className="border-t border-zinc-800/80 py-8 text-center">
        <a
          href="https://clientwise.tech"
          className="inline-flex items-center gap-1 text-sm text-zinc-500 transition hover:text-zinc-300"
        >
          made with clientwise.tech
          <ExternalLink className="h-3 w-3" />
        </a>
      </footer>
    </div>
  );
}
