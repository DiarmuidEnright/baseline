import { v4 as uuid } from "uuid";

export interface HistogramBucket { label: string; count: number; }
export interface TopValue { label: string; count: number; }

export interface FieldStats {
    name: string;
    type: "numeric" | "categorical";
    total: number;
    non_null: number;
    null_count: number;
    null_pct: number;
    unique_count: number;
    // numeric
    min?: number;
    max?: number;
    mean?: number;
    median?: number;
    std_dev?: number;
    histogram?: HistogramBucket[];
    // categorical
    top_values?: TopValue[];
    other_count?: number;
}

export interface ChartSpec {
    type: "partition_bar" | "ranked_bar" | "scatter";
    title: string;
    partitionCol?: string;
    entityCol?: string;
    metricCol: string;
    xCol?: string;
    data: Record<string, unknown>[];
}

export interface AnalysisResult {
    id: string;
    filename: string;
    format: string;
    analysed_at: string;
    row_count: number;
    field_count: number;
    removed_duplicates: number;
    quality_score: number;
    fields: FieldStats[];
    sample_rows: Record<string, unknown>[];
    insights: string[];
    chart?: ChartSpec;
}

function isNumeric(val: unknown): boolean {
    if (val === null || val === undefined || val === "") return false;
    return !isNaN(parseFloat(String(val).replace(/[$,%]/g, "")));
}

function toNum(val: unknown): number {
    return parseFloat(String(val).replace(/[$,%]/g, ""));
}

function median(sorted: number[]): number {
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function stdDev(nums: number[], mean: number): number {
    const variance = nums.reduce((s, n) => s + (n - mean) ** 2, 0) / nums.length;
    return Math.sqrt(variance);
}

function histogram(nums: number[], buckets = 8): HistogramBucket[] {
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    if (min === max) return [{ label: String(min), count: nums.length }];
    const step = (max - min) / buckets;
    const counts = Array(buckets).fill(0);
    for (const n of nums) {
        const i = Math.min(Math.floor((n - min) / step), buckets - 1);
        counts[i]++;
    }
    return counts.map((count, i) => ({
        label: `${(min + i * step).toFixed(1)}–${(min + (i + 1) * step).toFixed(1)}`,
        count,
    }));
}

function analyseField(rows: Record<string, unknown>[], field: string): FieldStats {
    const values = rows.map(r => r[field]);
    const nonNull = values.filter(v => v !== null && v !== undefined && v !== "");
    const nullCount = values.length - nonNull.length;
    const unique = new Set(nonNull.map(String)).size;

    const numericValues = nonNull.filter(isNumeric).map(toNum);
    const isNumericField = numericValues.length / Math.max(nonNull.length, 1) >= 0.8;

    const base: FieldStats = {
        name: field,
        type: isNumericField ? "numeric" : "categorical",
        total: values.length,
        non_null: nonNull.length,
        null_count: nullCount,
        null_pct: Math.round((nullCount / values.length) * 100),
        unique_count: unique,
    };

    if (isNumericField && numericValues.length > 0) {
        const sorted = [...numericValues].sort((a, b) => a - b);
        const mean = numericValues.reduce((s, n) => s + n, 0) / numericValues.length;
        return {
            ...base,
            min: sorted[0],
            max: sorted[sorted.length - 1],
            mean: Math.round(mean * 100) / 100,
            median: median(sorted),
            std_dev: Math.round(stdDev(numericValues, mean) * 100) / 100,
            histogram: histogram(numericValues),
        };
    }

    // Categorical
    const counts = new Map<string, number>();
    for (const v of nonNull) {
        const k = String(v);
        counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 10);
    const otherCount = sorted.slice(10).reduce((s, [, c]) => s + c, 0);

    return {
        ...base,
        top_values: top.map(([label, count]) => ({ label, count })),
        other_count: otherCount,
    };
}

function fmt(n: unknown): string {
    const num = typeof n === "number" ? n : parseFloat(String(n).replace(/[$,%]/g, ""));
    if (isNaN(num)) return String(n ?? "");
    return num >= 1000 ? num.toLocaleString("en-US", { maximumFractionDigits: 0 }) : String(Math.round(num * 100) / 100);
}

function generateInsights(fieldStats: FieldStats[], rows: Record<string, unknown>[], question?: string): string[] {
    const out: string[] = [];
    const numFields = fieldStats.filter(f => f.type === "numeric");
    const catFields = fieldStats.filter(f => f.type === "categorical");

    // ── Question-aware: top per partition ───────────────────────────────────
    // Detect structure: 1 partition col (few unique values) + 1 entity col + 1 metric col
    // After topPerPartition, the partition col has unique_count === rows.length (one winner per partition)
    // The entity col may have fewer unique values (same entity winning multiple partitions)
    const partitionCol = catFields.find(f => f.unique_count === rows.length)
        ?? catFields.find(f => f.unique_count <= 10 && f.unique_count > 1);
    const entityCol = catFields.find(f => f !== partitionCol && f.unique_count > 1);
    const metricCol = numFields[numFields.length - 1]; // last numeric is usually the aggregated metric

    if (partitionCol && entityCol && metricCol) {
        // Group rows by partition and find the top entity per partition
        const groups = new Map<string, typeof rows>();
        for (const row of rows) {
            const key = String(row[partitionCol.name] ?? "");
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key)!.push(row);
        }

        const winners: string[] = [];
        for (const [partVal, group] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
            const top = group.reduce((best, r) => {
                const rv = typeof r[metricCol.name] === "number" ? (r[metricCol.name] as number) : parseFloat(String(r[metricCol.name]));
                const bv = typeof best[metricCol.name] === "number" ? (best[metricCol.name] as number) : parseFloat(String(best[metricCol.name]));
                return rv > bv ? r : best;
            });
            winners.push(`${partVal}: ${top[entityCol.name]} (${metricCol.name} ${fmt(top[metricCol.name])})`);
        }
        if (winners.length) out.push(...winners);
    } else {
        // ── Generic insights ───────────────────────────────────────────────
        const labelField = catFields[0]?.name;

        for (const f of numFields.slice(0, 2)) {
            if (f.max === undefined || f.mean === undefined) continue;
            const maxRow = rows.find(r => {
                const v = parseFloat(String(r[f.name]).replace(/[$,%]/g, ""));
                return Math.abs(v - f.max!) < 0.001;
            });
            const who = labelField && maxRow ? ` (${maxRow[labelField]})` : "";
            out.push(`Highest ${f.name}: ${fmt(f.max)}${who} — avg ${fmt(f.mean)}`);
        }

        const nullyFields = fieldStats.filter(f => f.null_pct >= 10);
        if (nullyFields.length) {
            out.push(`${nullyFields.map(f => `${f.name} (${f.null_pct}% empty)`).join(", ")} has missing data`);
        }

        for (const f of catFields.slice(0, 2)) {
            const top = f.top_values?.[0];
            if (!top) continue;
            const pct = Math.round((top.count / f.total) * 100);
            out.push(`Top ${f.name}: "${top.label}" — ${pct}% of rows`);
        }
    }

    void question; // acknowledged — used implicitly via structure detection above
    return out.slice(0, 6);
}

function buildChartSpec(
    fieldStats: FieldStats[],
    rows: Record<string, unknown>[],
    question?: string,
): ChartSpec | undefined {
    const numFields = fieldStats.filter(f => f.type === "numeric");
    const catFields = fieldStats.filter(f => f.type === "categorical");
    const metricField = numFields[numFields.length - 1];
    if (!metricField) return undefined;

    // partition_bar: partition col (few unique) + entity col + metric
    const uniqueCounts = catFields.map(f => ({ f, n: f.unique_count })).sort((a, b) => a.n - b.n);
    const partitionCat = uniqueCounts[0];
    const entityCat = uniqueCounts[1];

    // Prefer the col where unique_count === rows.length as the partition (each partition has one winner)
    const exactPartition = uniqueCounts.find(x => x.f.unique_count === rows.length);
    const resolvedPartition = exactPartition ?? partitionCat;
    const resolvedEntity = uniqueCounts.find(x => x !== resolvedPartition && x.f.unique_count > 1);

    // partition_bar only when there is exactly 1 winner per partition (unique_count === rows.length)
    if (resolvedPartition && resolvedEntity && resolvedPartition.f.unique_count === rows.length) {
        const label = question
            ? question.slice(0, 80)
            : `${metricField.name} by ${resolvedEntity.f.name} per ${resolvedPartition.f.name}`;
        return {
            type: "partition_bar",
            title: label,
            partitionCol: resolvedPartition.f.name,
            entityCol: resolvedEntity.f.name,
            metricCol: metricField.name,
            data: rows as Record<string, unknown>[],
        };
    }

    // ranked_bar: entity col + metric, optionally colored by partition
    if (catFields.length >= 1) {
        // Use resolvedEntity (the non-partition col) as the entity axis — avoids picking the partition col
        const entityF = resolvedEntity?.f ?? catFields.find(f => f !== resolvedPartition?.f && f.unique_count > 1) ?? catFields[0];
        // Include partition col if it's distinct from entity (e.g. region when showing top-N per region)
        const partF = resolvedPartition && resolvedPartition.f !== entityF ? resolvedPartition.f : undefined;
        const label = question
            ? question.slice(0, 80)
            : `${metricField.name} by ${entityF.name}`;
        return {
            type: "ranked_bar",
            title: label,
            entityCol: entityF.name,
            partitionCol: partF?.name,
            metricCol: metricField.name,
            data: rows as Record<string, unknown>[],
        };
    }

    return undefined;
}

export function analyseData(
    rows: Record<string, unknown>[],
    filename: string,
    format: string,
    removedDuplicates: number,
    question?: string,
): AnalysisResult {
    const fields = Array.from(new Set(rows.flatMap(r => Object.keys(r))));
    const totalCells = rows.length * fields.length;
    const nullCells = fields.reduce((s, f) =>
        s + rows.filter(r => r[f] === null || r[f] === undefined || r[f] === "").length, 0);
    const qualityScore = totalCells > 0 ? Math.round(((totalCells - nullCells) / totalCells) * 100) : 100;

    const fieldStats = fields.map(f => analyseField(rows, f));

    return {
        id: uuid().replace(/-/g, "").slice(0, 12),
        filename,
        format,
        analysed_at: new Date().toISOString(),
        row_count: rows.length,
        field_count: fields.length,
        removed_duplicates: removedDuplicates,
        quality_score: qualityScore,
        fields: fieldStats,
        sample_rows: rows,
        insights: generateInsights(fieldStats, rows, question),
        chart: buildChartSpec(fieldStats, rows, question),
    };
}
