import * as XLSX from "xlsx";
import { parseCSVBuffer, parseJSONBuffer, parseJSONLBuffer, parseExcelBuffer, parseXMLBuffer, type ParsedFile } from "./skills/utils/fileParser";

const pass = (label: string) => console.log(`  [PASS] ${label}`);
const fail = (label: string, detail: unknown) => console.error(`  [FAIL] ${label}:`, detail);

function check(result: ParsedFile, expected: { format: string; rows: number; removed: number; firstField: string }) {
    const ok =
        result.format === expected.format &&
        result.total_rows === expected.rows &&
        result.removed_duplicates === expected.removed &&
        result.headers[0] === expected.firstField;

    if (ok) {
        pass(`${expected.format.toUpperCase()} — ${result.total_rows} rows, ${result.removed_duplicates} dupes removed, fields: ${result.headers.join(", ")}`);
        console.log("  Sample row:", JSON.stringify(result.rows[0]));
    } else {
        fail(expected.format.toUpperCase(), {
            format: result.format,
            rows: result.total_rows,
            removed: result.removed_duplicates,
            firstField: result.headers[0],
            expected,
        });
    }
}

async function runAll() {
    console.log("\n=== File Format Parser Tests ===\n");

    // ── CSV ──────────────────────────────────────────────────────────────────
    console.log("1. CSV — quoted fields, embedded commas, blank rows, duplicates");
    const csv = `id,Full Name,Email Address,Revenue
1,"Smith, Alice","alice@example.com","$95,000"
2,"Jones, Bob",bob@example.com,"$72,000"
3,"Brown, Charlie",charlie@example.com,"$88,000"
2,"Jones, Bob",bob@example.com,"$72,000"

`;
    try {
        const r = parseCSVBuffer(csv);
        check(r, { format: "csv", rows: 3, removed: 1, firstField: "id" });
    } catch (e) { fail("CSV threw", e); }

    // ── TSV ──────────────────────────────────────────────────────────────────
    console.log("\n2. TSV — tab-separated, duplicates");
    const tsv = `id\tname\tcity\tscore
1\tAlice\tNew York\t95
2\tBob\tLos Angeles\t82
3\tCharlie\tChicago\t78
2\tBob\tLos Angeles\t82
`;
    try {
        const r = parseCSVBuffer(tsv, "\t");
        check(r, { format: "tsv", rows: 3, removed: 1, firstField: "id" });
    } catch (e) { fail("TSV threw", e); }

    // ── JSON ─────────────────────────────────────────────────────────────────
    console.log("\n3. JSON — nulls stripped, duplicates removed");
    const json = JSON.stringify([
        { id: 1, name: "Alice", email: "alice@example.com", phone: null, dept: "Engineering" },
        { id: 2, name: "Bob",   email: "bob@example.com",   phone: "555-1234", dept: "Marketing" },
        { id: 2, name: "Bob",   email: "bob@example.com",   phone: "555-1234", dept: "Marketing" },
        { id: 3, name: "Charlie", email: "", phone: "555-9999", dept: "Engineering" },
    ]);
    try {
        const r = parseJSONBuffer(json);
        check(r, { format: "json", rows: 3, removed: 1, firstField: "id" });
    } catch (e) { fail("JSON threw", e); }

    // ── JSONL ─────────────────────────────────────────────────────────────────
    console.log("\n4. JSONL (newline-delimited JSON)");
    const jsonl = [
        `{"id":1,"event":"click","user":"alice","value":10}`,
        `{"id":2,"event":"view","user":"bob","value":5}`,
        `{"id":3,"event":"click","user":"charlie","value":8}`,
        `{"id":2,"event":"view","user":"bob","value":5}`,
        `{"id":4,"event":"purchase","user":"diana","value":120}`,
    ].join("\n");
    try {
        const r = parseJSONLBuffer(jsonl);
        check(r, { format: "jsonl", rows: 4, removed: 1, firstField: "id" });
    } catch (e) { fail("JSONL threw", e); }

    // ── Excel XLSX ────────────────────────────────────────────────────────────
    console.log("\n5. Excel XLSX — generated in-memory");
    try {
        const wb = XLSX.utils.book_new();
        const data = [
            ["ID", "Product", "Category", "Price", "Stock"],
            [1, "Widget A", "Gadgets", 29.99, 100],
            [2, "Widget B", "Gadgets", 49.99, 50],
            [3, "Gizmo X",  "Tools",   19.99, 200],
            [2, "Widget B", "Gadgets", 49.99, 50],   // duplicate
            [4, "Gizmo Y",  "Tools",   39.99, 75],
        ];
        const ws = XLSX.utils.aoa_to_sheet(data);
        XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
        const buffer = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
        const r = parseExcelBuffer(buffer);
        check(r, { format: "xlsx", rows: 4, removed: 1, firstField: "id" });
    } catch (e) { fail("XLSX threw", e); }

    // ── XML ───────────────────────────────────────────────────────────────────
    console.log("\n6. XML — auto-detect row array");
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<employees>
  <employee>
    <id>1</id><name>Alice</name><dept>Engineering</dept><salary>95000</salary>
  </employee>
  <employee>
    <id>2</id><name>Bob</name><dept>Marketing</dept><salary>72000</salary>
  </employee>
  <employee>
    <id>3</id><name>Charlie</name><dept>Engineering</dept><salary>88000</salary>
  </employee>
  <employee>
    <id>2</id><name>Bob</name><dept>Marketing</dept><salary>72000</salary>
  </employee>
</employees>`;
    try {
        const r = parseXMLBuffer(xml);
        check(r, { format: "xml", rows: 3, removed: 1, firstField: "id" });
    } catch (e) { fail("XML threw", e); }

    // ── Multiple files (simulated) ────────────────────────────────────────────
    console.log("\n7. Multiple files processed together (CSV + JSON + JSONL)");
    try {
        const results = await Promise.allSettled([
            Promise.resolve(parseCSVBuffer(csv)),
            Promise.resolve(parseJSONBuffer(json)),
            Promise.resolve(parseJSONLBuffer(jsonl)),
        ]);

        const allOk = results.every(r => r.status === "fulfilled");
        const formats = results.map(r => r.status === "fulfilled" ? r.value.format : "error");
        const rowCounts = results.map(r => r.status === "fulfilled" ? r.value.total_rows : 0);

        if (allOk && formats.join(",") === "csv,json,jsonl") {
            pass(`3 files processed in parallel — rows: ${rowCounts.join(", ")}`);
        } else {
            fail("Multiple files", { formats, rowCounts });
        }
    } catch (e) { fail("Multiple files threw", e); }

    console.log("\n=== Tests complete ===\n");
}

runAll().catch(console.error);
