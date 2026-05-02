import { LuaTool } from "lua-cli";
import { z } from "zod";
import { analyseData } from "../utils/analyser";
import { publishAnalysis } from "../utils/publisher";

export default class PublishReportTool implements LuaTool {
    name = "publish_report";
    description = "Analyse a cleaned JSON dataset and publish an interactive report to Vercel. Returns the unique report URL.";

    inputSchema = z.object({
        data: z.string().describe("JSON string — array of cleaned objects to analyse and publish"),
        filename: z.string().describe("Original filename or descriptive label for the dataset"),
        format: z.string().optional().default("json").describe("Source format (csv, json, xlsx, etc.)"),
        removed_duplicates: z.number().optional().default(0),
    });

    async execute(input: z.infer<typeof this.inputSchema>) {
        let rows: Record<string, unknown>[];
        try {
            rows = JSON.parse(input.data);
        } catch {
            return { error: "Invalid JSON input" };
        }
        if (!Array.isArray(rows) || rows.length === 0) {
            return { error: "Input must be a non-empty JSON array" };
        }

        const analysis = analyseData(rows, input.filename, input.format, input.removed_duplicates);

        try {
            const url = await publishAnalysis(analysis);
            return {
                url,
                id: analysis.id,
                row_count: analysis.row_count,
                field_count: analysis.field_count,
                quality_score: analysis.quality_score,
            };
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return { error: `Failed to publish: ${msg}` };
        }
    }
}
