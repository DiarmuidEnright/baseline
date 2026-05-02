import { LuaTool } from "lua-cli";
import { z } from "zod";

export default class CleanJSONTool implements LuaTool {
    name = "clean_json";
    description = "Clean a JSON array of objects. Trims string values, removes null/undefined fields, removes duplicate objects, and optionally keeps only specified fields.";

    inputSchema = z.object({
        data: z.string().describe("JSON string — must be an array of objects"),
        remove_nulls: z.boolean().optional().default(true).describe("Strip keys with null or empty string values"),
        remove_duplicates: z.boolean().optional().default(true).describe("Remove duplicate objects"),
        keep_fields: z.array(z.string()).optional().describe("If provided, only these fields are kept in each row"),
    });

    async execute(input: z.infer<typeof this.inputSchema>) {
        let parsed: Record<string, unknown>[];
        try {
            parsed = JSON.parse(input.data);
        } catch {
            return { error: "Invalid JSON input", rows: [] };
        }

        if (!Array.isArray(parsed)) {
            return { error: "Input must be a JSON array", rows: [] };
        }

        const seen = new Set<string>();
        let removed_rows = 0;
        const rows: Record<string, unknown>[] = [];

        for (const item of parsed) {
            let row: Record<string, unknown> = { ...item };

            // Keep only specified fields
            if (input.keep_fields && input.keep_fields.length > 0) {
                row = Object.fromEntries(
                    input.keep_fields.filter(f => f in row).map(f => [f, row[f]])
                );
            }

            // Trim strings and remove nulls
            for (const [k, v] of Object.entries(row)) {
                if (typeof v === "string") row[k] = v.trim();
                if (input.remove_nulls && (v === null || v === undefined || v === "")) {
                    delete row[k];
                }
            }

            const key = JSON.stringify(row);
            if (input.remove_duplicates && seen.has(key)) {
                removed_rows++;
                continue;
            }
            seen.add(key);
            rows.push(row);
        }

        return { rows, total_rows: rows.length, removed_rows };
    }
}
