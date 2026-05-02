import { LuaTool } from "lua-cli";
import { z } from "zod";

const AggSchema = z.object({
    field: z.string().describe("Field to aggregate"),
    fn: z.enum(["count", "sum", "avg", "min", "max", "unique_count"])
        .describe("Aggregation function"),
    alias: z.string().optional().describe("Output column name (defaults to field_fn)"),
});

export default class AggregateDataTool implements LuaTool {
    name = "aggregate_data";
    description = "Group a JSON array by one or more fields and compute aggregations (count, sum, avg, min, max, unique_count) per group. Useful for pivot-style analysis.";

    inputSchema = z.object({
        data: z.string().describe("JSON string — array of objects"),
        group_by: z.array(z.string()).min(1).describe("Fields to group by"),
        aggregations: z.array(AggSchema).min(1).describe("Aggregations to compute per group"),
        sort_by: z.string().optional().describe("Output field to sort results by (descending)"),
    });

    async execute(input: z.infer<typeof this.inputSchema>) {
        let rows: Record<string, unknown>[];
        try {
            rows = JSON.parse(input.data);
        } catch {
            return { error: "Invalid JSON input", rows: [] };
        }
        if (!Array.isArray(rows)) return { error: "Input must be a JSON array", rows: [] };

        // Group rows by the composite key
        const groups = new Map<string, Record<string, unknown>[]>();
        for (const row of rows) {
            const key = input.group_by.map(f => String(row[f] ?? "")).join("__||__");
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(row);
        }

        const results: Record<string, unknown>[] = [];

        for (const [key, groupRows] of groups) {
            const keyParts = key.split("__||__");
            const result: Record<string, unknown> = {};

            // Restore group-by values
            input.group_by.forEach((f, i) => { result[f] = keyParts[i]; });

            for (const agg of input.aggregations) {
                const outKey = agg.alias ?? `${agg.field}_${agg.fn}`;
                const vals = groupRows.map(r => r[agg.field]);

                if (agg.fn === "count") {
                    result[outKey] = groupRows.length;
                    continue;
                }
                if (agg.fn === "unique_count") {
                    result[outKey] = new Set(vals.filter(v => v !== null && v !== undefined && v !== "").map(String)).size;
                    continue;
                }

                const nums = vals.map(v => parseFloat(String(v ?? ""))).filter(n => !isNaN(n));
                if (nums.length === 0) { result[outKey] = null; continue; }

                switch (agg.fn) {
                    case "sum": result[outKey] = Math.round(nums.reduce((a, b) => a + b, 0) * 1000) / 1000; break;
                    case "avg": result[outKey] = Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 1000) / 1000; break;
                    case "min": result[outKey] = Math.min(...nums); break;
                    case "max": result[outKey] = Math.max(...nums); break;
                }
            }

            results.push(result);
        }

        if (input.sort_by) {
            const sf = input.sort_by;
            results.sort((a, b) => {
                const av = parseFloat(String(a[sf] ?? ""));
                const bv = parseFloat(String(b[sf] ?? ""));
                return isNaN(av) || isNaN(bv) ? String(b[sf]).localeCompare(String(a[sf])) : bv - av;
            });
        }

        return { rows: results, total_groups: results.length };
    }
}
