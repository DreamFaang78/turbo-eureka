import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PulseFeedClient from "@/components/PulseFeedClient";
import { readLatestPulse } from "@/lib/storage";

export const revalidate = 900;

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
  "https://clientwise.tech";

export async function generateMetadata(): Promise<Metadata> {
  const edition = await readLatestPulse();
  const title = edition
    ? `Builder Pulse — ${edition.date}`
    : "Builder Pulse";
  const description =
    "Daily top 20 AI & developer launches — curated for builders at 7 AM ET.";
  const og = `${siteUrl}/api/og?app=pulse`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${siteUrl}/pulse`,
      type: "website",
      images: [{ url: og, width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [og],
    },
    alternates: { canonical: `${siteUrl}/pulse` },
  };
}

export default async function PulsePage() {
  const edition = await readLatestPulse();
  if (!edition || !edition.items?.length) {
    notFound();
  }

  return <PulseFeedClient edition={edition} />;
}
