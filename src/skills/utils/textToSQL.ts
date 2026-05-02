import Anthropic from "@anthropic-ai/sdk";
import { env } from "lua-cli";
import type { TableSchema } from "./database";

const DEFAULT_LIMIT = 500;

export async function toSQL(question: string, schema: TableSchema): Promise<string> {
    const apiKey = env("ANTHROPIC_API_KEY");
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");

    const client = new Anthropic({ apiKey });

    const schemaSummary = schema.columns
        .map(c => `  \`${c.name}\` (${c.type}) — e.g. ${JSON.stringify(c.sample)}`)
        .join("\n");

    const system = `You are a SQL expert. Convert the user's question into a single valid SQL SELECT query for an in-memory database (alasql dialect, SQLite-compatible syntax).

Table name: \`${schema.tableName}\`
Row count: ${schema.rowCount}
Columns:
${schemaSummary}

## Grouping rules (critical)
- Always GROUP BY the entity the user is asking about (product, customer, region, category, etc.)
- Only include a partition dimension in GROUP BY when the user explicitly says "per [dimension]", "for each [dimension]", "in each [dimension]", or "by [dimension]" where [dimension] is a grouping column — NOT when "by" refers to the metric being sorted
- Distinguishing "by metric" vs "by dimension":
  - "top 3 products by revenue" → revenue is the sort metric → GROUP BY [product_name] ORDER BY SUM([revenue]) DESC LIMIT 3
  - "top 5 products per region" → region is the partition → GROUP BY [region], [product_name] ORDER BY SUM([sales]) DESC (NO LIMIT — post-processing handles top-N per partition)
  - "top 3 products by region" → region is a dimension → GROUP BY [region], [product_name] ORDER BY SUM([sales]) DESC (NO LIMIT)
  - "best selling product" → no partition → GROUP BY [product_name] ORDER BY SUM([sales]) DESC LIMIT 1
  - "total sales by category" → category is a dimension → GROUP BY [category] ORDER BY SUM([sales]) DESC
  - "top 10 customers" → no partition → GROUP BY [customer_name] ORDER BY SUM([amount]) DESC LIMIT 10
- When grouping by both entity and partition (per-partition queries), do NOT add a LIMIT — the application handles top-N selection per partition
- Always aggregate metrics with SUM() when grouping rows about sales, revenue, quantity, amount, count

## General rules
- Return ONLY the raw SQL query — no markdown fences, no explanation
- Always quote column names with backticks
- Always reference the table as \`${schema.tableName}\`
- Prefer readable column aliases (AS keyword) for computed columns
- If no LIMIT is specified and the question does not imply aggregation, add LIMIT ${DEFAULT_LIMIT}
- For vague questions ("show me the data", "analyse", "overview"), return: SELECT * FROM \`${schema.tableName}\` LIMIT ${DEFAULT_LIMIT}`;

    const response = await client.messages.create({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 300,
        system,
        messages: [{ role: "user", content: question }],
    });

    const raw = (response.content[0] as { type: string; text: string }).text.trim();
    // Strip any accidental markdown fences
    return raw.replace(/^```sql\s*/i, "").replace(/\s*```$/, "").trim();
}
