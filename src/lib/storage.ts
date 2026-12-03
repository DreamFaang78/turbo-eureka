import { createHash } from "node:crypto";
import {
  DynamoDBClient,
  BatchGetItemCommand,
  BatchWriteItemCommand,
} from "@aws-sdk/client-dynamodb";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import type { DailyPulseEdition } from "@/types/pulse";

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "ref",
]);

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function getRegion(): string {
  return process.env.AWS_REGION || "us-east-1";
}

function getS3Client(): S3Client {
  return new S3Client({ region: getRegion() });
}

function getDynamoClient(): DynamoDBClient {
  return new DynamoDBClient({ region: getRegion() });
}

/** Lowercase hostname, strip hash, trailing slashes, and tracking params. */
export function canonicalizeUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();

    const params = new URLSearchParams(url.search);
    for (const key of [...params.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        params.delete(key);
      }
    }
    url.search = params.toString() ? `?${params.toString()}` : "";

    let href = url.toString();
    if (href.endsWith("/") && url.pathname !== "/") {
      href = href.slice(0, -1);
    }
    // Also strip trailing slash on root path variants after normalization
    if (url.pathname !== "/" && href.endsWith("/")) {
      href = href.replace(/\/+$/, "");
    }
    return href;
  } catch {
    return rawUrl.trim().toLowerCase().replace(/\/+$/, "");
  }
}

/** First 16 hex chars of SHA-256(canonical_url). */
export function hashCanonicalUrl(canonicalUrl: string): string {
  return createHash("sha256").update(canonicalUrl).digest("hex").slice(0, 16);
}

export async function filterSeenIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();

  const table = requireEnv("DYNAMODB_DEDUP_TABLE");
  const client = getDynamoClient();
  const seen = new Set<string>();

  // BatchGetItem supports up to 100 keys per request
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const result = await client.send(
      new BatchGetItemCommand({
        RequestItems: {
          [table]: {
            Keys: chunk.map((id) => ({ item_hash: { S: id } })),
            ProjectionExpression: "item_hash",
          },
        },
      }),
    );

    const rows = result.Responses?.[table] ?? [];
    for (const row of rows) {
      if (row.item_hash?.S) seen.add(row.item_hash.S);
    }
  }

  return seen;
}

export async function recordPublishedIds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;

  const table = requireEnv("DYNAMODB_DEDUP_TABLE");
  const client = getDynamoClient();
  const ttl = Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60; // 30 days

  for (let i = 0; i < ids.length; i += 25) {
    const chunk = ids.slice(i, i + 25);
    await client.send(
      new BatchWriteItemCommand({
        RequestItems: {
          [table]: chunk.map((id) => ({
            PutRequest: {
              Item: {
                item_hash: { S: id },
                ttl: { N: String(ttl) },
              },
            },
          })),
        },
      }),
    );
  }
}

async function streamToString(
  body: ReadableStream | NodeJS.ReadableStream | Blob | undefined,
): Promise<string> {
  if (!body) return "";
  if (typeof (body as Blob).text === "function") {
    return (body as Blob).text();
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf-8");
}

export async function writePulseEdition(
  edition: DailyPulseEdition,
): Promise<void> {
  const bucket = requireEnv("S3_BUCKET_NAME");
  const client = getS3Client();
  const body = JSON.stringify(edition, null, 2);

  await Promise.all([
    client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: "pulse/latest.json",
        Body: body,
        ContentType: "application/json",
        CacheControl: "public, max-age=300",
      }),
    ),
    client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: `pulse/archive/${edition.date}.json`,
        Body: body,
        ContentType: "application/json",
        CacheControl: "public, max-age=86400",
      }),
    ),
  ]);
}

export async function readLatestPulse(): Promise<DailyPulseEdition | null> {
  return readPulseObject("pulse/latest.json");
}

export async function readArchivePulse(
  date: string,
): Promise<DailyPulseEdition | null> {
  return readPulseObject(`pulse/archive/${date}.json`);
}

async function readFixtureEdition(
  date?: string,
): Promise<DailyPulseEdition | null> {
  try {
    const fixture = (await import("@/data/pulse-fixture.json"))
      .default as DailyPulseEdition;
    // Local/dev: reuse fixture content for any archive date so UI routes work
    return date ? { ...fixture, date } : fixture;
  } catch {
    return null;
  }
}

async function readPulseObject(
  key: string,
): Promise<DailyPulseEdition | null> {
  const bucket = process.env.S3_BUCKET_NAME;
  const useFixture =
    process.env.PULSE_USE_FIXTURE === "1" || !bucket;

  if (useFixture) {
    const dateMatch = key.match(/archive\/(\d{4}-\d{2}-\d{2})\.json$/);
    return readFixtureEdition(dateMatch?.[1]);
  }

  try {
    const client = getS3Client();
    const result = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
    );
    const text = await streamToString(result.Body as NodeJS.ReadableStream);
    return JSON.parse(text) as DailyPulseEdition;
  } catch (error) {
    const name = (error as { name?: string }).name;
    if (name === "NoSuchKey" || name === "NotFound") return null;
    console.error(`Failed to read s3://${bucket}/${key}`, error);
    // Dev fallback when credentials are missing/misconfigured
    if (process.env.NODE_ENV !== "production") {
      const dateMatch = key.match(/archive\/(\d{4}-\d{2}-\d{2})\.json$/);
      return readFixtureEdition(dateMatch?.[1]);
    }
    return null;
  }
}
