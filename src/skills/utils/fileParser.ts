import { parseCSV } from "./csvParser";
import * as XLSX from "xlsx";
import { XMLParser } from "fast-xml-parser";

export interface ParsedFile {
    format: string;
    headers: string[];
    rows: Record<string, unknown>[];
    total_rows: number;
    removed_duplicates: number;
}

function dedup(rows: Record<string, unknown>[]): { rows: Record<string, unknown>[]; removed: number } {
    const seen = new Set<string>();
    const out: Record<string, unknown>[] = [];
    let removed = 0;
    for (const row of rows) {
        const key = JSON.stringify(row);
        if (seen.has(key)) { removed++; continue; }
        seen.add(key);
        out.push(row);
    }
    return { rows: out, removed };
}

function normaliseHeaders(headers: string[]): string[] {
    return headers.map(h => h.trim().toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, ""));
}

function cleanRow(row: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(row)
            .map(([k, v]) => [k, typeof v === "string" ? v.trim() : v])
            .filter(([, v]) => v !== null && v !== undefined && v !== "")
    );
}

// ── CSV / TSV ──────────────────────────────────────────────────────────────────

export function parseCSVBuffer(content: string, separator = ","): ParsedFile {
    // For TSV, replace tabs with commas after quoting awareness isn't needed
    // (TSV fields don't use quoting the same way — split on tab directly)
    let rows: Record<string, string>[];
    let headers: string[];

    if (separator === "\t") {
        const lines = content.split(/\r?\n/).filter(l => l.trim());
        if (lines.length === 0) return { format: "tsv", headers: [], rows: [], total_rows: 0, removed_duplicates: 0 };
        headers = normaliseHeaders(lines[0].split("\t"));
        rows = lines.slice(1)
            .map(l => l.split("\t").map(c => c.trim()))
            .filter(cols => cols.some(c => c))
            .map(cols => {
                const row: Record<string, string> = {};
                headers.forEach((h, i) => { row[h] = cols[i] ?? ""; });
                return row;
            });
    } else {
        const allRows = parseCSV(content);
        if (allRows.length === 0) return { format: "csv", headers: [], rows: [], total_rows: 0, removed_duplicates: 0 };
        headers = normaliseHeaders(allRows[0]);
        rows = allRows.slice(1)
            .filter(cols => cols.some(c => c))
            .map(cols => {
                const row: Record<string, string> = {};
                headers.forEach((h, i) => { row[h] = cols[i]?.trim() ?? ""; });
                return row;
            });
    }

    const { rows: deduped, removed } = dedup(rows);
    return { format: separator === "\t" ? "tsv" : "csv", headers, rows: deduped, total_rows: deduped.length, removed_duplicates: removed };
}

// ── JSON ───────────────────────────────────────────────────────────────────────

export function parseJSONBuffer(content: string): ParsedFile {
    let parsed: unknown;
    try { parsed = JSON.parse(content); } catch {
        throw new Error("Invalid JSON");
    }
    const arr: Record<string, unknown>[] = Array.isArray(parsed) ? parsed : [parsed as Record<string, unknown>];
    const cleaned = arr.map(cleanRow);
    const { rows, removed } = dedup(cleaned);
    const headers = Array.from(new Set(rows.flatMap(r => Object.keys(r))));
    return { format: "json", headers, rows, total_rows: rows.length, removed_duplicates: removed };
}

// ── JSONL / NDJSON ─────────────────────────────────────────────────────────────

export function parseJSONLBuffer(content: string): ParsedFile {
    const rows: Record<string, unknown>[] = content
        .split(/\r?\n/)
        .filter(l => l.trim())
        .map((l, i) => {
            try { return cleanRow(JSON.parse(l) as Record<string, unknown>); }
            catch { throw new Error(`Invalid JSON on line ${i + 1}: ${l.slice(0, 60)}`); }
        });
    const { rows: deduped, removed } = dedup(rows);
    const headers = Array.from(new Set(deduped.flatMap(r => Object.keys(r))));
    return { format: "jsonl", headers, rows: deduped, total_rows: deduped.length, removed_duplicates: removed };
}

// ── Excel (XLSX / XLS) ─────────────────────────────────────────────────────────

export function parseExcelBuffer(buffer: Buffer): ParsedFile {
    const wb = XLSX.read(buffer, { type: "buffer" });
    const sheetName = wb.SheetNames[0];
    const ws = wb.Sheets[sheetName];
    const raw: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });

    if (raw.length === 0) return { format: "xlsx", headers: [], rows: [], total_rows: 0, removed_duplicates: 0 };

    const headers = normaliseHeaders((raw[0] as string[]).map(String));
    const rows: Record<string, unknown>[] = raw.slice(1)
        .filter(cols => (cols as unknown[]).some(c => c !== "" && c !== null && c !== undefined))
        .map(cols => {
            const row: Record<string, unknown> = {};
            headers.forEach((h, i) => { row[h] = (cols as unknown[])[i] ?? ""; });
            return cleanRow(row);
        });

    const { rows: deduped, removed } = dedup(rows);
    return { format: "xlsx", headers, rows: deduped, total_rows: deduped.length, removed_duplicates: removed };
}

// ── XML ────────────────────────────────────────────────────────────────────────

export function parseXMLBuffer(content: string): ParsedFile {
    const parser = new XMLParser({ ignoreAttributes: false, parseAttributeValue: true });
    const parsed = parser.parse(content) as Record<string, unknown>;

    // Find the first array in the parsed object (handles <root><item>...</item></root>)
    const findArrays = (obj: Record<string, unknown>): unknown[] | null => {
        for (const val of Object.values(obj)) {
            if (Array.isArray(val)) return val;
            if (val && typeof val === "object") {
                const found = findArrays(val as Record<string, unknown>);
                if (found) return found;
            }
        }
        return null;
    };

    const arr = findArrays(parsed) ?? [parsed];
    const cleaned = (arr as Record<string, unknown>[]).map(cleanRow);
    const { rows, removed } = dedup(cleaned);
    const headers = Array.from(new Set(rows.flatMap(r => Object.keys(r))));
    return { format: "xml", headers, rows, total_rows: rows.length, removed_duplicates: removed };
}

// ── Dispatcher ─────────────────────────────────────────────────────────────────

export async function parseFile(cdnUrl: string, ext: string, fetchFn: (url: string, binary: boolean) => Promise<Buffer | string>): Promise<ParsedFile> {
    switch (ext) {
        case "csv":
            return parseCSVBuffer(await fetchFn(cdnUrl, false) as string);
        case "tsv":
        case "tab":
            return parseCSVBuffer(await fetchFn(cdnUrl, false) as string, "\t");
        case "json":
            return parseJSONBuffer(await fetchFn(cdnUrl, false) as string);
        case "jsonl":
        case "ndjson":
            return parseJSONLBuffer(await fetchFn(cdnUrl, false) as string);
        case "xlsx":
        case "xls":
        case "ods":
            return parseExcelBuffer(await fetchFn(cdnUrl, true) as Buffer);
        case "xml":
            return parseXMLBuffer(await fetchFn(cdnUrl, false) as string);
        default:
            throw new Error(`Unsupported format: .${ext}`);
    }
}
