import { ImageResponse } from "next/og";
import { readArchivePulse, readLatestPulse } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const app = searchParams.get("app");
  const dateParam = searchParams.get("date");

  if (app && app !== "pulse") {
    return new Response("Not found", { status: 404 });
  }

  const edition = dateParam
    ? await readArchivePulse(dateParam)
    : await readLatestPulse();

  const date = edition?.date ?? dateParam ?? new Date().toISOString().slice(0, 10);
  const top = edition?.items?.[0];
  const title = top?.title ?? "Top AI & developer launches";
  const takeaway =
    top?.why_builders_care ?? "Daily digest for builders — curated at 7 AM ET.";
  const metric = top
    ? `${top.source.toUpperCase()} · ${top.metric_label}`
    : "Builder Pulse";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#09090B",
          color: "#f4f4f5",
          padding: "56px 64px",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <div
            style={{
              width: 12,
              height: 12,
              borderRadius: 999,
              background: "#34D399",
            }}
          />
          <div
            style={{
              fontSize: 28,
              fontWeight: 600,
              letterSpacing: "-0.02em",
            }}
          >
            Builder Pulse
          </div>
          <div
            style={{
              marginLeft: 8,
              fontFamily: "ui-monospace, monospace",
              fontSize: 20,
              color: "#71717A",
            }}
          >
            {date}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              fontFamily: "ui-monospace, monospace",
              fontSize: 22,
              color: "#34D399",
            }}
          >
            <span>#01</span>
            <span style={{ color: "#52525B" }}>{metric}</span>
          </div>
          <div
            style={{
              fontSize: 48,
              fontWeight: 650,
              lineHeight: 1.15,
              letterSpacing: "-0.03em",
              maxWidth: 1040,
            }}
          >
            {title.length > 90 ? `${title.slice(0, 87)}…` : title}
          </div>
          <div
            style={{
              fontSize: 24,
              lineHeight: 1.4,
              color: "#A1A1AA",
              maxWidth: 1000,
            }}
          >
            {takeaway.length > 140 ? `${takeaway.slice(0, 137)}…` : takeaway}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid #27272A",
            paddingTop: 28,
            fontSize: 20,
            color: "#71717A",
          }}
        >
          <span>Top 20 AI &amp; developer launches</span>
          <span>made with clientwise.tech</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
