import { LuaTool } from "lua-cli";
import { z } from "zod";
import axios from "axios";
import { parseCSV } from "../utils/csvParser";

export default class FetchAndCleanTool implements LuaTool {
    name = "fetch_and_clean";
    description = "Fetch data from a URL (JSON or CSV) and return cleaned rows. Trims string values, removes nulls, and removes duplicate records.";

    inputSchema = z.object({
        url: z.string().url().describe("URL to fetch data from"),
        format: z.enum(["json", "csv"]).describe("Expected response format"),
        headers: z.record(z.string()).optional().describe("Optional HTTP headers (e.g. Authorization)"),
        remove_nulls: z.boolean().optional().default(true),
        remove_duplicates: z.boolean().optional().default(true),
        keep_fields: z.array(z.string()).optional().describe("Only keep these fields if provided"),
    });

    async execute(input: z.infer<typeof this.inputSchema>) {
        let response: string;
        try {
            const res = await axios.get(input.url, {
                headers: input.headers ?? {},
                responseType: "text",
                timeout: 15000,
            });
            response = res.data;
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : String(err);
            return { error: `Fetch failed: ${msg}`, rows: [] };
        }

        if (input.format === "json") {
            let parsed: Record<string, unknown>[];
            try {
                parsed = typeof response === "string" ? JSON.parse(response) : response;
            } catch {
                return { error: "Response is not valid JSON", rows: [] };
            }
            if (!Array.isArray(parsed)) parsed = [parsed as Record<string, unknown>];

            const seen = new Set<string>();
            let removed_rows = 0;
            const rows: Record<string, unknown>[] = [];

            for (const item of parsed) {
                let row: Record<string, unknown> = input.keep_fields?.length
                    ? Object.fromEntries(input.keep_fields.filter(f => f in item).map(f => [f, item[f]]))
                    : { ...item };

                for (const [k, v] of Object.entries(row)) {
                    if (typeof v === "string") row[k] = v.trim();
                    if (input.remove_nulls && (v === null || v === undefined || v === "")) delete row[k];
                }

                const key = JSON.stringify(row);
                if (input.remove_duplicates && seen.has(key)) { removed_rows++; continue; }
                seen.add(key);
                rows.push(row);
            }
            return { rows, total_rows: rows.length, removed_rows };
        }

        // CSV — RFC 4180 parser handles quoted fields, embedded commas, escaped quotes
        const allRows = parseCSV(response as string);
        if (allRows.length === 0) return { rows: [], headers: [], removed_rows: 0 };

        const headers = allRows[0].map(h =>
            h.toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "")
        );
        const seen = new Set<string>();
        let removed_rows = 0;
        const rows: Record<string, string>[] = [];

        for (const cols of allRows.slice(1)) {
            const key = cols.join("|");
            if (input.remove_duplicates && seen.has(key)) { removed_rows++; continue; }
            seen.add(key);
            const row: Record<string, string> = {};
            headers.forEach((h, i) => { row[h] = cols[i] ?? ""; });
            rows.push(row);
        }

        return { headers, rows, total_rows: rows.length, removed_rows };
    }
}
