import { LuaTool } from "lua-cli";
import { z } from "zod";

export default class NormalizeFieldsTool implements LuaTool {
    name = "normalize_fields";
    description = "Normalize specific fields in a JSON array of objects. Supports normalizing emails (lowercase), phone numbers (digits only), dates (ISO 8601), and string casing (upper/lower/title).";

    inputSchema = z.object({
        data: z.string().describe("JSON string — array of objects to normalize"),
        email_fields: z.array(z.string()).optional().describe("Field names to normalize as emails (lowercase, trimmed)"),
        phone_fields: z.array(z.string()).optional().describe("Field names to normalize as phone numbers (digits only)"),
        date_fields: z.array(z.string()).optional().describe("Field names to parse and convert to ISO 8601 date strings"),
        uppercase_fields: z.array(z.string()).optional().describe("Field names to convert to UPPERCASE"),
        lowercase_fields: z.array(z.string()).optional().describe("Field names to convert to lowercase"),
        titlecase_fields: z.array(z.string()).optional().describe("Field names to convert to Title Case"),
    });

    async execute(input: z.infer<typeof this.inputSchema>) {
        let rows: Record<string, unknown>[];
        try {
            rows = JSON.parse(input.data);
        } catch {
            return { error: "Invalid JSON input", rows: [] };
        }

        if (!Array.isArray(rows)) return { error: "Input must be a JSON array", rows: [] };

        const toTitle = (s: string) =>
            s.replace(/\w\S*/g, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());

        const normalized = rows.map(row => {
            const r = { ...row };

            for (const f of input.email_fields ?? []) {
                if (typeof r[f] === "string") r[f] = (r[f] as string).toLowerCase().trim();
            }
            for (const f of input.phone_fields ?? []) {
                if (typeof r[f] === "string") r[f] = (r[f] as string).replace(/\D/g, "");
            }
            for (const f of input.date_fields ?? []) {
                if (r[f]) {
                    const d = new Date(r[f] as string);
                    r[f] = isNaN(d.getTime()) ? r[f] : d.toISOString().split("T")[0];
                }
            }
            for (const f of input.uppercase_fields ?? []) {
                if (typeof r[f] === "string") r[f] = (r[f] as string).toUpperCase();
            }
            for (const f of input.lowercase_fields ?? []) {
                if (typeof r[f] === "string") r[f] = (r[f] as string).toLowerCase();
            }
            for (const f of input.titlecase_fields ?? []) {
                if (typeof r[f] === "string") r[f] = toTitle(r[f] as string);
            }

            return r;
        });

        return { rows: normalized, total_rows: normalized.length };
    }
}
