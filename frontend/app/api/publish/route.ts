import { put } from "@vercel/blob";
import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const apiKey = process.env.PUBLISH_API_KEY;
  if (apiKey && req.headers.get("x-api-key") !== apiKey) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const data = await req.json();
  if (!data?.id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const blob = await put(`analyses/${data.id}.json`, JSON.stringify(data), {
    access: "public",
    contentType: "application/json",
    addRandomSuffix: false,
  });

  const base = process.env.NEXT_PUBLIC_BASE_URL ?? req.headers.get("origin") ?? "";
  return NextResponse.json({ id: data.id, url: `${base}/analysis/${data.id}`, blob_url: blob.url });
}
