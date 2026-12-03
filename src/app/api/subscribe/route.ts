import { NextResponse } from "next/server";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const email =
    typeof body === "object" &&
    body !== null &&
    "email" in body &&
    typeof (body as { email: unknown }).email === "string"
      ? (body as { email: string }).email.trim().toLowerCase()
      : "";

  if (!email || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Valid email required" }, { status: 400 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const audienceId = process.env.RESEND_AUDIENCE_ID;

  if (!apiKey || !audienceId) {
    console.error("[subscribe] RESEND_API_KEY or RESEND_AUDIENCE_ID unset");
    return NextResponse.json(
      { error: "Subscription temporarily unavailable" },
      { status: 503 },
    );
  }

  const res = await fetch(
    `https://api.resend.com/audiences/${audienceId}/contacts`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        unsubscribed: false,
      }),
    },
  );

  if (!res.ok) {
    const text = await res.text();
    // Resend returns 409-ish / error for duplicates — treat as success for UX
    if (res.status === 409 || /already|exists/i.test(text)) {
      return NextResponse.json({ ok: true, duplicate: true });
    }
    console.error("[subscribe] Resend error:", res.status, text.slice(0, 300));
    return NextResponse.json(
      { error: "Could not subscribe right now" },
      { status: 502 },
    );
  }

  return NextResponse.json({ ok: true });
}
