import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PulseFeedClient from "@/components/PulseFeedClient";
import { readArchivePulse } from "@/lib/storage";

export const revalidate = 86400;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
  "https://clientwise.tech";

interface PageProps {
  params: Promise<{ date: string }>;
}

function isValidUtcDate(date: string): boolean {
  if (!DATE_RE.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { date } = await params;
  if (!isValidUtcDate(date)) {
    return { title: "Builder Pulse Archive" };
  }

  const edition = await readArchivePulse(date);
  const title = `Builder Pulse — ${date}`;
  const description = edition
    ? `Archive of the top 20 AI & developer launches for ${date}.`
    : `Builder Pulse archive for ${date}.`;
  const og = `${siteUrl}/api/og?app=pulse&date=${date}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${siteUrl}/pulse/${date}`,
      type: "article",
      images: [{ url: og, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [og],
    },
    alternates: { canonical: `${siteUrl}/pulse/${date}` },
  };
}

export default async function PulseArchivePage({ params }: PageProps) {
  const { date } = await params;
  if (!isValidUtcDate(date)) notFound();

  const edition = await readArchivePulse(date);
  if (!edition || !edition.items?.length) notFound();

  return <PulseFeedClient edition={edition} isArchive />;
}
