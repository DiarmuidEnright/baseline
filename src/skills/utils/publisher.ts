import axios from "axios";
import { env } from "lua-cli";
import type { AnalysisResult } from "./analyser";

export async function publishAnalysis(result: AnalysisResult): Promise<string> {
    const baseUrl = env("VERCEL_FRONTEND_URL");
    const apiKey = env("PUBLISH_API_KEY");

    if (!baseUrl) throw new Error("VERCEL_FRONTEND_URL env var is not set");

    const res = await axios.post(
        `${baseUrl}/api/publish`,
        result,
        {
            headers: {
                "Content-Type": "application/json",
                ...(apiKey ? { "x-api-key": apiKey } : {}),
            },
            timeout: 15000,
        }
    );

    return res.data.url as string;
}
