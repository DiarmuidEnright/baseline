import { LuaSkill } from "lua-cli";
import PublishReportTool from "./tools/PublishReportTool";
import DescribeDataTool from "./tools/DescribeDataTool";
import AggregateDataTool from "./tools/AggregateDataTool";
import FilterRowsTool from "./tools/FilterRowsTool";

const analysisSkill = new LuaSkill({
    name: "data-analysis",
    description: "Analyse cleaned datasets and publish interactive Vercel reports",
    context: `Use these tools after data has been cleaned to perform analysis and publish results.
- publish_report: analyse a JSON dataset and publish an interactive dashboard to Vercel — always call this after cleaning
- describe_data: statistical summary (counts, nulls, min/max/mean/median per field)
- aggregate_data: group by fields and compute count/sum/avg/min/max
- filter_rows: filter rows by field conditions before analysis`,
    tools: [
        new PublishReportTool(),
        new DescribeDataTool(),
        new AggregateDataTool(),
        new FilterRowsTool(),
    ],
});

export default analysisSkill;
