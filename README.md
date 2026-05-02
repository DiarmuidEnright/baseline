# File Analysis Agent

A lua.ai agent that accepts file uploads (CSV, JSON, Excel, XML, etc.), converts them to an in-memory SQL database, translates the user's natural language question into SQL using Claude, executes the query, and publishes an interactive analysis dashboard to Vercel — returning the link and key insights to the user on WhatsApp.

## How it works

1. User uploads a file and asks a question (e.g. "top 5 products per region")
2. The preprocessor detects the CDN file URL and downloads it
3. The file is parsed and loaded into an in-memory SQL table
4. Claude (`claude-haiku-4-5-20251001`) converts the question into a SQL query
5. The query is executed and results are post-processed (top-N per partition if applicable)
6. Statistical analysis and a chart spec are generated from the results
7. The analysis is published to Vercel Blob and a dashboard URL is returned

## Project structure

```
src/
  preprocessors/
    file-to-text.preprocessor.ts   # Main pipeline orchestration
  skills/
    utils/
      analyser.ts                  # Statistical analysis + chart spec generation
      database.ts                  # Zero-dependency in-memory SQL executor
      fileParser.ts                # CSV, JSON, XLSX, XML parser
      publisher.ts                 # Posts analysis JSON to Vercel
      textToSQL.ts                 # Natural language → SQL via Claude API

frontend/
  app/
    analysis/[id]/page.tsx         # Analysis dashboard (Next.js App Router)
    api/publish/route.ts           # Stores analysis JSON to Vercel Blob
  components/
    Charts.tsx                     # Recharts: partition_bar, ranked_bar
  lib/
    types.ts                       # Shared TypeScript interfaces
```

## Supported file formats

CSV, TSV, JSON, JSONL, NDJSON, XLSX, XLS, ODS, XML

## Environment variables

| Variable | Description |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key for SQL generation |
| `VERCEL_FRONTEND_URL` | Base URL of the deployed frontend |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob token (set in frontend environment) |
| `NEXT_PUBLIC_BASE_URL` | Public URL used to build analysis links |

## Deploy

```bash
# Deploy the agent preprocessor
npx lua push preprocessor --name file-to-text --force --auto-deploy

# Deploy the frontend
cd frontend && npx vercel --prod
```
