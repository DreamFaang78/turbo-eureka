# Builder Pulse

Daily AI & developer launch digest for [clientwise.tech/pulse](https://clientwise.tech/pulse).

## Stack

- Next.js 15 (App Router) + Tailwind CSS
- AWS Lambda ingest worker → S3 JSON snapshots + DynamoDB 30-day dedup
- Gemini 3.5 Flash-Lite curation (OpenRouter free + deterministic fallback)

## Setup

```bash
cp .env.example .env.local
npm install
npm run dev
```

Without `S3_BUCKET_NAME` (or with `PULSE_USE_FIXTURE=1`), the UI loads `src/data/pulse-fixture.json`.

## Ingest worker

```bash
npm run ingest
# or
npx tsx src/workers/ingest-pulse.ts
```

Writes `pulse/latest.json` and `pulse/archive/YYYY-MM-DD.json` to S3, then records item hashes in DynamoDB.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Local Next.js |
| `npm run build` | Production build |
| `npm run ingest` | Run daily curation pipeline |
| `npm run lint` | ESLint |
