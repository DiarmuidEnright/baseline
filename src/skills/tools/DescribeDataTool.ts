import { LuaTool } from "lua-cli";
import { z } from "zod";

export default class DescribeDataTool implements LuaTool {
    name = "describe_data";
    description = "Produce a statistical summary of a JSON array of objects: row count, null count, unique value count per field, and min/max/mean/median for numeric fields.";

    inputSchema = z.object({
        data: z.string().describe("JSON string — array of objects to describe"),
    });

    async execute(input: z.infer<typeof this.inputSchema>) {
        let rows: Record<string, unknown>[];
        try {
            rows = JSON.parse(input.data);
        } catch {
            return { error: "Invalid JSON input" };
        }
        if (!Array.isArray(rows) || rows.length === 0) return { error: "Input must be a non-empty JSON array" };

        const fields = Array.from(new Set(rows.flatMap(r => Object.keys(r))));
        const summary: Record<string, Record<string, unknown>> = {};

        for (const field of fields) {
            const values = rows.map(r => r[field]);
            const nullCount = values.filter(v => v === null || v === undefined || v === "").length;
            const nonNull = values.filter(v => v !== null && v !== undefined && v !== "");
            const unique = new Set(nonNull.map(v => String(v))).size;

            const nums = nonNull.map(v => parseFloat(String(v))).filter(n => !isNaN(n));
            let numericStats: Record<string, number> | null = null;

            if (nums.length > 0 && nums.length === nonNull.length) {
                const sorted = [...nums].sort((a, b) => a - b);
                const sum = nums.reduce((a, b) => a + b, 0);
                const mid = Math.floor(sorted.length / 2);
                const median = sorted.length % 2 === 0
                    ? (sorted[mid - 1] + sorted[mid]) / 2
                    : sorted[mid];
                numericStats = {
                    min: sorted[0],
                    max: sorted[sorted.length - 1],
                    mean: Math.round((sum / nums.length) * 1000) / 1000,
                    median,
                };
            }

            summary[field] = {
                total: rows.length,
                null_count: nullCount,
                non_null_count: nonNull.length,
                unique_count: unique,
                ...(numericStats ?? {}),
            };
        }

        return { total_rows: rows.length, total_fields: fields.length, fields: summary };
    }
}
