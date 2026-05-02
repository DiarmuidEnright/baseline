import { LuaSkill } from "lua-cli";
import CleanCSVTool from "./tools/CleanCSVTool";
import CleanJSONTool from "./tools/CleanJSONTool";
import NormalizeFieldsTool from "./tools/NormalizeFieldsTool";
import FetchAndCleanTool from "./tools/FetchAndCleanTool";
import DescribeDataTool from "./tools/DescribeDataTool";
import FilterRowsTool from "./tools/FilterRowsTool";
import FlattenJSONTool from "./tools/FlattenJSONTool";
import AggregateDataTool from "./tools/AggregateDataTool";

const dataCleaningSkill = new LuaSkill({
    name: "data-cleaning",
    description: "Tools for cleaning, normalizing, and analyzing data from multiple sources",
    context: `Use these tools when the user wants to clean, deduplicate, normalize, filter, flatten, or analyze data.

Ingestion & Cleaning:
- clean_csv: parse and clean raw CSV strings (RFC 4180 — handles quoted fields, embedded commas)
- clean_json: clean JSON arrays (trim strings, remove nulls, deduplicate, field filter)
- fetch_and_clean: fetch data from a URL (REST API or hosted CSV/JSON) and clean it in one step
- normalize_fields: normalize emails, phones, dates (ISO 8601), and string casing on JSON data

Analysis:
- describe_data: statistical summary — row count, null count, unique count, min/max/mean/median per field
- filter_rows: filter a JSON array by field conditions (eq, gt, contains, is_null, etc.)
- flatten_json: flatten deeply nested JSON objects into flat rows for analysis
- aggregate_data: group by one or more fields and compute count/sum/avg/min/max per group`,
    tools: [
        new CleanCSVTool(),
        new CleanJSONTool(),
        new NormalizeFieldsTool(),
        new FetchAndCleanTool(),
        new DescribeDataTool(),
        new FilterRowsTool(),
        new FlattenJSONTool(),
        new AggregateDataTool(),
    ],
});

export default dataCleaningSkill;
