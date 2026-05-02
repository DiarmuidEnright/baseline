import { LuaTool } from "lua-cli";
import { z } from "zod";
import { parseCSV } from "../utils/csvParser";

export default class CleanCSVTool implements LuaTool {
    name = "clean_csv";
    description = "Parse and clean CSV data. Handles quoted fields, embedded commas, and escaped quotes (RFC 4180). Trims whitespace, removes blank rows, normalizes headers to snake_case, and optionally removes duplicate rows.";

    inputSchema = z.object({
        csv: z.string().describe("Raw CSV string to clean"),
        remove_duplicates: z.boolean().optional().default(true).describe("Remove duplicate rows"),
        lowercase_headers: z.boolean().optional().default(true).describe("Convert headers to lowercase snake_case"),
    });

    async execute(input: z.infer<typeof this.inputSchema>) {
        const allRows = parseCSV(input.csv);
        if (allRows.length === 0) return { rows: [], headers: [], removed_rows: 0 };

        const rawHeaders = allRows[0];
        const headers = input.lowercase_headers
            ? rawHeaders.map(h => h.toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, ""))
            : rawHeaders;

        const seen = new Set<string>();
        const rows: Record<string, string>[] = [];
        let removed_rows = 0;

        for (const cols of allRows.slice(1)) {
            const key = cols.join("|");
            if (input.remove_duplicates && seen.has(key)) {
                removed_rows++;
                continue;
            }
            seen.add(key);
            const row: Record<string, string> = {};
            headers.forEach((h, i) => { row[h] = cols[i] ?? ""; });
            rows.push(row);
        }

        return { headers, rows, total_rows: rows.length, removed_rows };
    }
}
