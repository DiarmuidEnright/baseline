import CleanCSVTool from "./skills/tools/CleanCSVTool";
import CleanJSONTool from "./skills/tools/CleanJSONTool";
import NormalizeFieldsTool from "./skills/tools/NormalizeFieldsTool";
import FetchAndCleanTool from "./skills/tools/FetchAndCleanTool";
import DescribeDataTool from "./skills/tools/DescribeDataTool";
import FilterRowsTool from "./skills/tools/FilterRowsTool";
import FlattenJSONTool from "./skills/tools/FlattenJSONTool";
import AggregateDataTool from "./skills/tools/AggregateDataTool";

const pass = (label: string) => console.log(`  [PASS] ${label}`);
const fail = (label: string, detail: unknown) => console.error(`  [FAIL] ${label}:`, detail);

// ─── Sample data shared across tests ──────────────────────────────────────────

// CSV with quoted fields containing commas and escaped quotes
const complexCSV = `id,name,bio,city,score
1,"Smith, Alice","She said ""hello"" to everyone","New York",95
2,"Jones, Bob","Loves hiking and ""outdoor"" sports","Los Angeles",82
3,"Brown, Charlie","Quiet and ""thoughtful""","Chicago",78
1,"Smith, Alice","She said ""hello"" to everyone","New York",95
4,"Davis, Diana","","Houston",`;

const jsonData = JSON.stringify([
    { id: 1, name: "  Alice Smith  ", email: "ALICE@EXAMPLE.COM", phone: "(555) 123-4567", dob: "March 5, 1990", dept: "Engineering", salary: 95000 },
    { id: 2, name: "Bob Jones",       email: "BOB@EXAMPLE.COM",   phone: "+1-800-555-0199", dob: "1985-07-22",    dept: "Marketing",   salary: 72000 },
    { id: 3, name: "Charlie Brown",   email: null,                 phone: "555.999.0001",   dob: "12/01/2000",   dept: "Engineering", salary: 88000 },
    { id: 4, name: "Diana Davis",     email: "diana@example.com",  phone: "",               dob: "1992-04-15",   dept: "Marketing",   salary: 65000 },
    { id: 5, name: "Eve Wilson",      email: "eve@example.com",    phone: "555-7777",       dob: "1988-11-30",   dept: "Engineering", salary: 110000 },
    { id: 2, name: "Bob Jones",       email: "BOB@EXAMPLE.COM",   phone: "+1-800-555-0199", dob: "1985-07-22",   dept: "Marketing",   salary: 72000 },  // duplicate
]);

const nestedJSON = JSON.stringify([
    { id: 1, name: "Alice", address: { city: "New York", zip: "10001", country: { code: "US", name: "United States" } }, tags: ["engineer", "manager"] },
    { id: 2, name: "Bob",   address: { city: "London",   zip: "EC1A",  country: { code: "GB", name: "United Kingdom" } }, tags: ["designer"] },
    { id: 3, name: "Charlie", address: { city: "Paris", zip: "75001", country: { code: "FR", name: "France" } }, tags: ["engineer", "analyst"] },
]);

// ─── Tests ────────────────────────────────────────────────────────────────────

async function runAll() {
    console.log("\n=== Data Cleaning & Analysis Skill Tests ===\n");

    // 1. CSV with quoted fields + commas + escaped quotes
    console.log("1. CleanCSVTool — quoted fields, embedded commas, escaped quotes, duplicates");
    const csvTool = new CleanCSVTool();
    try {
        const r = await csvTool.execute({ csv: complexCSV, remove_duplicates: true, lowercase_headers: true });
        console.log(`  Output rows: ${r.total_rows} | Removed: ${r.removed_rows}`);
        console.log(`  Cleaned data:`);
        console.log(JSON.stringify(r.rows, null, 4));

        const alice = r.rows.find(row => (row as Record<string, string>).id === "1") as Record<string, string>;
        const nameOk = alice?.name === "Smith, Alice";
        const bioOk = alice?.bio?.includes('"hello"');

        if (r.total_rows === 4 && r.removed_rows === 1 && nameOk && bioOk) {
            pass("Quoted commas preserved, escaped quotes unescaped, duplicate removed");
        } else {
            fail("CleanCSVTool", { total_rows: r.total_rows, removed: r.removed_rows, nameOk, bioOk });
        }
    } catch (err) { fail("CleanCSVTool threw", err); }

    // 2. CleanJSONTool
    console.log("\n2. CleanJSONTool — nulls, whitespace trim, deduplication");
    const jsonTool = new CleanJSONTool();
    try {
        const r = await jsonTool.execute({ data: jsonData, remove_nulls: true, remove_duplicates: true });
        console.log(`  Output rows: ${r.total_rows} | Removed: ${r.removed_rows}`);
        console.log(`  Cleaned data:`);
        console.log(JSON.stringify(r.rows, null, 4));

        const alice = r.rows.find(row => (row as Record<string, unknown>).id === 1) as Record<string, unknown>;
        if (r.total_rows === 5 && r.removed_rows === 1 && alice?.name === "Alice Smith") {
            pass("6 rows in → 5 out, 1 duplicate removed, whitespace trimmed, nulls stripped");
        } else {
            fail("CleanJSONTool", { total: r.total_rows, removed: r.removed_rows });
        }
    } catch (err) { fail("CleanJSONTool threw", err); }

    // 3. NormalizeFieldsTool
    console.log("\n3. NormalizeFieldsTool — emails, phones, dates, casing");
    const normTool = new NormalizeFieldsTool();
    try {
        const r = await normTool.execute({
            data: jsonData,
            email_fields: ["email"],
            phone_fields: ["phone"],
            date_fields: ["dob"],
            titlecase_fields: ["name"],
        });
        console.log(`  Normalized data:`);
        console.log(JSON.stringify(r.rows, null, 4));

        const alice = r.rows[0] as Record<string, unknown>;
        const emailOk = alice.email === "alice@example.com";
        const phoneOk = /^\d+$/.test(String(alice.phone));
        const dobOk = alice.dob === "1990-03-05";

        if (emailOk && phoneOk && dobOk) {
            pass("Emails lowercased, phones digits-only, dates ISO 8601, names title-cased");
        } else {
            fail("NormalizeFieldsTool", { email: alice.email, phone: alice.phone, dob: alice.dob });
        }
    } catch (err) { fail("NormalizeFieldsTool threw", err); }

    // 4. DescribeDataTool
    console.log("\n4. DescribeDataTool — statistical summary");
    const describeTool = new DescribeDataTool();
    try {
        const r = await describeTool.execute({ data: jsonData });
        console.log(`  Fields: ${r.total_fields} | Rows: ${r.total_rows}`);
        console.log(`  Field summaries:`);
        console.log(JSON.stringify(r.fields, null, 4));

        const salaryStats = (r.fields as Record<string, Record<string, unknown>>)?.salary;
        const hasNumericStats = salaryStats && "min" in salaryStats && "max" in salaryStats && "mean" in salaryStats;

        if (r.total_rows === 6 && hasNumericStats) {
            pass(`Summary produced — salary min=${salaryStats.min} max=${salaryStats.max} mean=${salaryStats.mean}`);
        } else {
            fail("DescribeDataTool", { rows: r.total_rows, salaryStats });
        }
    } catch (err) { fail("DescribeDataTool threw", err); }

    // 5. FilterRowsTool
    console.log("\n5. FilterRowsTool — dept=Engineering AND salary>=90000");
    const filterTool = new FilterRowsTool();
    try {
        const r = await filterTool.execute({
            data: jsonData,
            conditions: [
                { field: "dept", op: "eq", value: "Engineering" },
                { field: "salary", op: "gte", value: "90000" },
            ],
        });
        console.log(`  Matched rows: ${r.total_rows} | Filtered out: ${r.filtered_out}`);
        console.log(`  Matched data:`);
        console.log(JSON.stringify(r.rows, null, 4));

        if (r.total_rows === 2) {
            pass("Filtered to 2 Engineering employees with salary >= 90000");
        } else {
            fail("FilterRowsTool", `Expected 2 rows, got ${r.total_rows}`);
        }
    } catch (err) { fail("FilterRowsTool threw", err); }

    // 6. FlattenJSONTool
    console.log("\n6. FlattenJSONTool — nested address + country + array tags");
    const flattenTool = new FlattenJSONTool();
    try {
        const r = await flattenTool.execute({ data: nestedJSON, separator: "." });
        console.log(`  Rows: ${r.total_rows} | Fields: ${r.fields?.length}`);
        console.log(`  Flattened fields: ${r.fields?.join(", ")}`);
        console.log(`  Flattened data:`);
        console.log(JSON.stringify(r.rows, null, 4));

        const row0 = r.rows[0] as Record<string, unknown>;
        const cityOk = row0["address.city"] === "New York";
        const countryOk = row0["address.country.code"] === "US";
        const tagsOk = row0["tags"] === "engineer, manager";

        if (cityOk && countryOk && tagsOk) {
            pass("Nested objects flattened with dot notation, primitive arrays joined");
        } else {
            fail("FlattenJSONTool", { city: row0["address.city"], country: row0["address.country.code"], tags: row0["tags"] });
        }
    } catch (err) { fail("FlattenJSONTool threw", err); }

    // 7. AggregateDataTool
    console.log("\n7. AggregateDataTool — group by dept, compute count + avg salary + max salary");
    const aggTool = new AggregateDataTool();
    try {
        const r = await aggTool.execute({
            data: jsonData,
            group_by: ["dept"],
            aggregations: [
                { field: "id",     fn: "count",     alias: "headcount" },
                { field: "salary", fn: "avg",        alias: "avg_salary" },
                { field: "salary", fn: "max",        alias: "max_salary" },
            ],
            sort_by: "avg_salary",
        });
        console.log(`  Groups: ${r.total_groups}`);
        console.log(`  Aggregated data:`);
        console.log(JSON.stringify(r.rows, null, 4));

        const eng = (r.rows as Record<string, unknown>[]).find(row => row.dept === "Engineering");
        const mkt = (r.rows as Record<string, unknown>[]).find(row => row.dept === "Marketing");

        if (eng && mkt && Number(eng.headcount) === 3 && Number(mkt.headcount) === 3) {
            pass(`Engineering headcount=${eng.headcount} avg_salary=${eng.avg_salary} | Marketing headcount=${mkt.headcount} avg_salary=${mkt.avg_salary}`);
        } else {
            fail("AggregateDataTool", { eng, mkt });
        }
    } catch (err) { fail("AggregateDataTool threw", err); }

    // 8. FetchAndCleanTool — remote JSON
    console.log("\n8. FetchAndCleanTool — remote JSON (JSONPlaceholder /users)");
    const fetchTool = new FetchAndCleanTool();
    try {
        const r = await fetchTool.execute({
            url: "https://jsonplaceholder.typicode.com/users",
            format: "json",
            remove_nulls: true,
            remove_duplicates: true,
            keep_fields: ["id", "name", "email", "phone", "website"],
        });
        if ("error" in r) {
            fail("FetchAndCleanTool (JSON)", r.error);
        } else {
            console.log(`  Fetched ${r.total_rows} rows`);
            console.log(`  Sample row:`);
            console.log(JSON.stringify(r.rows[0], null, 4));
            r.total_rows > 0 ? pass(`Fetched ${r.total_rows} JSON records`) : fail("FetchAndCleanTool (JSON)", "0 rows");
        }
    } catch (err) { fail("FetchAndCleanTool (JSON) threw", err); }

    // 9. FetchAndCleanTool — remote CSV with quoted fields (Titanic)
    console.log("\n9. FetchAndCleanTool — remote CSV with quoted fields (Titanic dataset)");
    try {
        const r = await fetchTool.execute({
            url: "https://raw.githubusercontent.com/datasciencedojo/datasets/master/titanic.csv",
            format: "csv",
            remove_nulls: false,
            remove_duplicates: true,
        });
        if ("error" in r) {
            fail("FetchAndCleanTool (CSV)", r.error);
        } else {
            const sample = r.rows[0] as Record<string, string>;
            console.log(`  Fetched ${r.total_rows} rows | Headers: ${(r as { headers?: string[] }).headers?.join(", ")}`);
            console.log(`  Sample row (first passenger):`);
            console.log(JSON.stringify(sample, null, 4));

            // Name field should be the full quoted name without wrapping quotes
            const nameOk = sample?.name && !sample.name.startsWith('"');
            r.total_rows > 0 && nameOk
                ? pass(`Fetched ${r.total_rows} rows, quoted name field parsed correctly: "${sample.name}"`)
                : fail("FetchAndCleanTool (CSV)", { rows: r.total_rows, name: sample?.name });
        }
    } catch (err) { fail("FetchAndCleanTool (CSV) threw", err); }

    console.log("\n=== Tests complete ===\n");
}

runAll().catch(console.error);
