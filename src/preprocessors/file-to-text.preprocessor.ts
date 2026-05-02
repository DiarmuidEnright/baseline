import { PreProcessor } from "lua-cli";
import axios from "axios";
import { parseFile } from "../skills/utils/fileParser";
import { loadTable, queryTable } from "../skills/utils/database";
import { toSQL } from "../skills/utils/textToSQL";
import { analyseData } from "../skills/utils/analyser";
import { publishAnalysis } from "../skills/utils/publisher";

const SUPPORTED_EXTS = new Set(["csv", "tsv", "tab", "json", "jsonl", "ndjson", "xlsx", "xls", "ods", "xml"]);
const CDN_PATTERN = /https:\/\/cdn\.heylua\.ai\/[^\s\)\]]+\.([a-z0-9]+)/gi;

async function fetchFile(url: string, binary: boolean): Promise<Buffer | string> {
    const res = await axios.get(url, {
        responseType: binary ? "arraybuffer" : "text",
        timeout: 15000,
    });
    return binary ? Buffer.from(res.data as ArrayBuffer) : res.data as string;
}

type Row = Record<string, unknown>;

/**
 * If the result has a clear partition+entity+metric structure
 * (e.g. region × product × total_sales), keep only the top row per partition value.
 * This converts "top product per region" from 40 rows → 4 rows (one winner per region).
 */
function topPerPartition(rows: Row[], limit = 1): Row[] {
    if (rows.length === 0) return rows;
    const cols = Object.keys(rows[0]);

    // Identify numeric columns (likely aggregated metrics)
    const numCols = cols.filter(c => rows.some(r => typeof r[c] === "number" && r[c] !== null));
    const catCols = cols.filter(c => !numCols.includes(c));

    // Need at least 2 categorical + 1 numeric to apply grouping
    if (catCols.length < 2 || numCols.length === 0) return rows;

    // Partition column = categorical with fewest unique values (e.g. 4 regions vs 10 products)
    const uniqueCounts = catCols.map(c => ({ col: c, n: new Set(rows.map(r => r[c])).size }));
    uniqueCounts.sort((a, b) => a.n - b.n);
    const partitionCol = uniqueCounts[0].col;
    const metricCol = numCols[numCols.length - 1]; // last numeric = most likely the aggregated metric

    // Only apply if partition has significantly fewer unique values than total rows
    const partitionUniques = uniqueCounts[0].n;
    if (partitionUniques >= rows.length / 2) return rows; // doesn't look like a partition

    // Group rows by partition value
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
        const key = String(row[partitionCol] ?? "");
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(row);
    }

    // Keep top `limit` rows per partition, sorted by metric desc
    const result: Row[] = [];
    for (const group of groups.values()) {
        const sorted = [...group].sort((a, b) => {
            const av = typeof a[metricCol] === "number" ? (a[metricCol] as number) : 0;
            const bv = typeof b[metricCol] === "number" ? (b[metricCol] as number) : 0;
            return bv - av;
        });
        result.push(...sorted.slice(0, limit));
    }

    // Sort output: by partition value asc, then metric desc within partition
    return result.sort((a, b) => {
        const pk = String(a[partitionCol] ?? "").localeCompare(String(b[partitionCol] ?? ""));
        if (pk !== 0) return pk;
        const av = typeof a[metricCol] === "number" ? (a[metricCol] as number) : 0;
        const bv = typeof b[metricCol] === "number" ? (b[metricCol] as number) : 0;
        return bv - av;
    });
}

/** Extract "top N" limit from the user's question, e.g. "top 5 products" → 5 */
function extractTopN(question: string): number {
    const match = question.match(/\btop\s+(\d+)\b/i);
    return match ? Math.min(parseInt(match[1], 10), 30) : 1;
}

/** Extract any natural-language text the user typed alongside the file */
function extractQuestion(messages: Array<{ type: string; text?: string }>): string {
    return messages
        .filter(m => m.type === "text" && m.text)
        .map(m => m.text!
            .replace(CDN_PATTERN, "")
            .replace(/Document:.*$/gm, "")
            .replace(/:{3}\s*hide[\s\S]*?:{3}/gi, "")  // strip ::: hide ... ::: platform metadata
            .replace(/!?\[.*?\]\(.*?\)/g, "")           // strip markdown links/images
            .trim()
        )
        .join(" ")
        .trim();
}

/**
 * Extract original filenames from message text.
 * lua.ai embeds files as markdown links: [original_name.csv](https://cdn.heylua.ai/uuid.csv)
 * Returns a map of CDN URL → original filename.
 */
function extractOriginalFilenames(messages: Array<{ type: string; text?: string }>): Map<string, string> {
    const map = new Map<string, string>();
    const linkPattern = /!?\[([^\]]+)\]\((https:\/\/cdn\.heylua\.ai\/[^\)]+)\)/g;
    for (const part of messages) {
        if (part.type !== "text" || !part.text) continue;
        for (const match of part.text.matchAll(linkPattern)) {
            const label = match[1].trim();
            const url = match[2].trim();
            // Skip if the label is itself a URL (platform uses cdn url as both label and href)
            if (label.startsWith("http")) continue;
            const ext = label.split(".").pop()?.toLowerCase() ?? "";
            if (SUPPORTED_EXTS.has(ext)) map.set(url, label);
        }
        // Also check "Document: originalname.ext" format
        for (const match of part.text.matchAll(/Document:\s*([^\s\n]+\.[a-z0-9]+)/gi)) {
            const label = match[1].trim();
            if (label.startsWith("http")) continue;
            const ext = label.split(".").pop()?.toLowerCase() ?? "";
            if (SUPPORTED_EXTS.has(ext)) {
                const urlMatch = part.text.match(CDN_PATTERN);
                if (urlMatch) map.set(urlMatch[0], label);
            }
        }
    }
    return map;
}

/** Sanitise a filename into a valid SQL table name */
function tableNameFrom(filename: string): string {
    return "t_" + filename.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9]/g, "_").toLowerCase().slice(0, 40);
}

const fileToTextPreProcessor = new PreProcessor({
    name: "file-to-text",
    description: "Loads uploaded files into an in-memory database, translates the user's question to SQL, runs the query, analyses the result, and publishes a Vercel report",
    priority: 1,
    execute: async (_user, messages, _channel) => {
        // ── 1. Find CDN file URLs ────────────────────────────────────────────
        const typedMessages = messages as Array<{ type: string; text?: string }>;
        const originalFilenames = extractOriginalFilenames(typedMessages);

        const found: Array<{ url: string; ext: string; filename: string }> = [];
        const seen = new Set<string>();

        for (const part of messages) {
            if (part.type !== "text") continue;
            const matches = [...part.text.matchAll(CDN_PATTERN)];
            for (const match of matches) {
                const url = match[0];
                const ext = match[1].toLowerCase();
                if (seen.has(url) || !SUPPORTED_EXTS.has(ext)) continue;
                seen.add(url);
                // Prefer the original upload name; fall back to the UUID basename from the CDN URL
                const candidate = originalFilenames.get(url);
                const filename = (candidate && !candidate.startsWith("http"))
                    ? candidate
                    : url.split("/").pop() ?? url;
                found.push({ url, ext, filename });
            }
        }

        if (found.length === 0) return { action: "proceed" };

        const userQuestion = extractQuestion(typedMessages);

        // ── 2. Parse + load each file into the database, then query ─────────
        const results = await Promise.allSettled(
            found.map(async ({ url, ext, filename }) => {
                // Parse raw file
                const parsed = await parseFile(url, ext, fetchFile);

                // Load into in-memory SQL table
                const tableName = tableNameFrom(filename);
                const schema = loadTable(parsed.rows as Record<string, unknown>[], tableName);

                // Generate SQL from user question (or default SELECT *)
                let sql: string;
                let queryLabel: string;
                if (userQuestion) {
                    try {
                        sql = await toSQL(userQuestion, schema);
                        queryLabel = `Query: \`${sql}\``;
                    } catch (e) {
                        // Fall back to full table if SQL generation fails (e.g. missing API key)
                        sql = `SELECT * FROM \`${tableName}\``;
                        queryLabel = `⚠️ SQL generation failed (${e instanceof Error ? e.message : String(e)}) — showing full dataset`;
                    }
                } else {
                    sql = `SELECT * FROM \`${tableName}\``;
                    queryLabel = "";
                }

                // Execute query
                let queryRows = queryTable(sql);

                if (!queryRows.length) {
                    return { filename, reportUrl: null, analysis: null, queryLabel };
                }

                // Post-process: apply per-partition grouping only when the question explicitly
                // asks for results per/for-each a dimension (not just "top N by metric")
                const isPerPartitionQuery = /\b(per|for each|in each)\b/i.test(userQuestion ?? "")
                    || /\btop\s+\d*\s+\w+\s+by\s+(?!revenue|sales|price|amount|total|count|quantity|value|score|rate|avg|average|sum|mean|units|orders|profit|margin)/i.test(userQuestion ?? "");
                if (isPerPartitionQuery) {
                    const topN = userQuestion ? extractTopN(userQuestion) : 1;
                    queryRows = topPerPartition(queryRows, topN);
                }

                // Analyse query result (pass question for context-aware insights)
                const analysis = analyseData(
                    queryRows,
                    filename,
                    parsed.format,
                    parsed.removed_duplicates,
                    userQuestion || undefined,
                );

                // Publish to Vercel
                let reportUrl: string | null = null;
                try {
                    reportUrl = await publishAnalysis(analysis);
                } catch { /* publish failure is non-fatal */ }

                return { filename, reportUrl, analysis, queryLabel };
            })
        );

        // ── 3. Build WhatsApp response ───────────────────────────────────────
        const parts: string[] = [];
        const errors: string[] = [];

        for (const result of results) {
            if (result.status === "rejected") {
                const filename = found[results.indexOf(result)]?.filename ?? "file";
                errors.push(`❌ ${filename}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
                continue;
            }

            const { filename, reportUrl, analysis, queryLabel } = result.value;
            const fileLabel = found.length > 1 ? `*${filename}*\n` : "";
            const linkLine = reportUrl ? `📊 Analysis:\n${reportUrl}` : `✅ ${filename} — no report (publish failed)`;

            const insightLines = analysis?.insights.slice(0, 3).map(s => `→ ${s}`).join("\n") ?? "";
            const queryNote = queryLabel ? `\n\n${queryLabel}` : "";

            parts.push(`${fileLabel}${linkLine}${insightLines ? `\n\n${insightLines}` : ""}${queryNote}`);
        }

        if (errors.length) parts.push(`\n⚠️ ${errors.join("\n")}`);

        return {
            action: "block",
            response: parts.join("\n\n---\n\n"),
        };
    },
});

export default fileToTextPreProcessor;
