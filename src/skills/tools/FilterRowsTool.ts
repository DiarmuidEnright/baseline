import { LuaTool } from "lua-cli";
import { z } from "zod";

const ConditionSchema = z.object({
    field: z.string().describe("Field name to filter on"),
    op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "contains", "starts_with", "ends_with", "is_null", "not_null"])
        .describe("Comparison operator"),
    value: z.string().optional().describe("Value to compare against (not needed for is_null/not_null)"),
});

export default class FilterRowsTool implements LuaTool {
    name = "filter_rows";
    description = "Filter rows in a JSON array by one or more field conditions. Supports eq, neq, gt, gte, lt, lte, contains, starts_with, ends_with, is_null, not_null. Multiple conditions are ANDed together.";

    inputSchema = z.object({
        data: z.string().describe("JSON string — array of objects to filter"),
        conditions: z.array(ConditionSchema).min(1).describe("One or more filter conditions (ANDed)"),
    });

    async execute(input: z.infer<typeof this.inputSchema>) {
        let rows: Record<string, unknown>[];
        try {
            rows = JSON.parse(input.data);
        } catch {
            return { error: "Invalid JSON input", rows: [] };
        }
        if (!Array.isArray(rows)) return { error: "Input must be a JSON array", rows: [] };

        const matches = rows.filter(row => {
            return input.conditions.every(cond => {
                const raw = row[cond.field];
                const cellStr = raw === null || raw === undefined ? "" : String(raw);
                const valStr = cond.value ?? "";
                const cellNum = parseFloat(cellStr);
                const valNum = parseFloat(valStr);

                switch (cond.op) {
                    case "eq":          return cellStr === valStr;
                    case "neq":         return cellStr !== valStr;
                    case "gt":          return !isNaN(cellNum) && !isNaN(valNum) ? cellNum > valNum : cellStr > valStr;
                    case "gte":         return !isNaN(cellNum) && !isNaN(valNum) ? cellNum >= valNum : cellStr >= valStr;
                    case "lt":          return !isNaN(cellNum) && !isNaN(valNum) ? cellNum < valNum : cellStr < valStr;
                    case "lte":         return !isNaN(cellNum) && !isNaN(valNum) ? cellNum <= valNum : cellStr <= valStr;
                    case "contains":    return cellStr.toLowerCase().includes(valStr.toLowerCase());
                    case "starts_with": return cellStr.toLowerCase().startsWith(valStr.toLowerCase());
                    case "ends_with":   return cellStr.toLowerCase().endsWith(valStr.toLowerCase());
                    case "is_null":     return raw === null || raw === undefined || raw === "";
                    case "not_null":    return raw !== null && raw !== undefined && raw !== "";
                    default:            return true;
                }
            });
        });

        return { rows: matches, total_rows: matches.length, filtered_out: rows.length - matches.length };
    }
}
