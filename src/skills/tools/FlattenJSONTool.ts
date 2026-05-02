import { LuaTool } from "lua-cli";
import { z } from "zod";

function flattenObject(obj: Record<string, unknown>, prefix = "", sep = "."): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(obj)) {
        const fullKey = prefix ? `${prefix}${sep}${key}` : key;

        if (value !== null && typeof value === "object" && !Array.isArray(value)) {
            Object.assign(result, flattenObject(value as Record<string, unknown>, fullKey, sep));
        } else if (Array.isArray(value)) {
            // Flatten primitive arrays to comma-joined string; object arrays get indexed keys
            const allPrimitive = value.every(v => typeof v !== "object" || v === null);
            if (allPrimitive) {
                result[fullKey] = value.join(", ");
            } else {
                value.forEach((item, idx) => {
                    if (typeof item === "object" && item !== null) {
                        Object.assign(result, flattenObject(item as Record<string, unknown>, `${fullKey}[${idx}]`, sep));
                    } else {
                        result[`${fullKey}[${idx}]`] = item;
                    }
                });
            }
        } else {
            result[fullKey] = value;
        }
    }

    return result;
}

export default class FlattenJSONTool implements LuaTool {
    name = "flatten_json";
    description = "Flatten nested JSON objects in an array into flat key-value rows suitable for analysis. Nested keys are joined with a separator (default '.'). Arrays of primitives become comma-joined strings; arrays of objects get indexed keys.";

    inputSchema = z.object({
        data: z.string().describe("JSON string — array of (possibly nested) objects to flatten"),
        separator: z.string().optional().default(".").describe("Separator for nested key names, e.g. '.' gives 'address.city'"),
    });

    async execute(input: z.infer<typeof this.inputSchema>) {
        let rows: Record<string, unknown>[];
        try {
            rows = JSON.parse(input.data);
        } catch {
            return { error: "Invalid JSON input", rows: [] };
        }
        if (!Array.isArray(rows)) return { error: "Input must be a JSON array", rows: [] };

        const flattened = rows.map(row => flattenObject(row, "", input.separator ?? "."));
        const allKeys = Array.from(new Set(flattened.flatMap(r => Object.keys(r))));

        return { rows: flattened, total_rows: flattened.length, fields: allKeys };
    }
}
