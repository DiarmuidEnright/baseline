"use client";

import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, LabelList,
} from "recharts";
import type { ChartSpec, FieldStats } from "../lib/types";

const COLORS = ["#6366f1", "#8b5cf6", "#a78bfa", "#c4b5fd", "#ddd6fe", "#7c3aed", "#5b21b6", "#4c1d95", "#ede9fe", "#f5f3ff"];

export function NumericChart({ field }: { field: FieldStats }) {
  if (!field.histogram?.length) return null;
  return (
    <ResponsiveContainer width="100%" height={140}>
      <BarChart data={field.histogram} margin={{ top: 4, right: 4, left: -20, bottom: 4 }}>
        <XAxis dataKey="label" tick={{ fontSize: 9, fill: "#9ca3af" }} interval="preserveStartEnd" />
        <YAxis tick={{ fontSize: 9, fill: "#9ca3af" }} />
        <Tooltip
          contentStyle={{ background: "#1f2937", border: "1px solid #374151", borderRadius: 6, fontSize: 11 }}
          labelStyle={{ color: "#e5e7eb" }}
          itemStyle={{ color: "#a5b4fc" }}
        />
        <Bar dataKey="count" radius={[3, 3, 0, 0]}>
          {field.histogram.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

const PARTITION_COLORS = ["#818cf8", "#34d399", "#f472b6", "#fb923c", "#38bdf8", "#a3e635", "#e879f9", "#facc15", "#4ade80", "#f87171"];

function fmtNum(v: unknown): string {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  if (isNaN(n)) return String(v ?? "");
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(Math.round(n * 100) / 100);
}

/** Primary query chart — rendered instead of generic field cards */
export function QueryChart({ spec }: { spec: ChartSpec }) {
  const { type, data, metricCol, entityCol, partitionCol } = spec;

  if (type === "partition_bar" && partitionCol && entityCol) {
    // One bar per partition, height = metric, labelled with entity name
    const chartData = [...data]
      .map(row => ({
        partition: String(row[partitionCol] ?? ""),
        entity: String(row[entityCol] ?? ""),
        metric: typeof row[metricCol] === "number" ? row[metricCol] as number : parseFloat(String(row[metricCol] ?? "0")),
      }))
      .sort((a, b) => b.metric - a.metric);

    return (
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={chartData} margin={{ top: 20, right: 16, left: 8, bottom: 40 }}>
          <XAxis dataKey="partition" tick={{ fontSize: 12, fill: "#d1d5db" }} />
          <YAxis tick={{ fontSize: 11, fill: "#9ca3af" }} tickFormatter={fmtNum} />
          <Tooltip
            contentStyle={{ background: "#111827", border: "1px solid #374151", borderRadius: 8, fontSize: 12 }}
            labelStyle={{ color: "#f3f4f6", fontWeight: 600 }}
            itemStyle={{ color: "#a5b4fc" }}
            formatter={(val: unknown, _name: string, props: { payload?: { entity?: string } }) => [
              fmtNum(val), `${metricCol}${props.payload?.entity ? ` (${props.payload.entity})` : ""}`
            ]}
          />
          <Bar dataKey="metric" radius={[6, 6, 0, 0]} maxBarSize={80}>
            {chartData.map((_, i) => <Cell key={i} fill={PARTITION_COLORS[i % PARTITION_COLORS.length]} />)}
            <LabelList dataKey="entity" position="top" style={{ fontSize: 11, fill: "#e5e7eb" }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
  }

  if (type === "ranked_bar" && entityCol) {
    const rawData = [...data].map(row => ({
      entity: String(row[entityCol] ?? ""),
      metric: typeof row[metricCol] === "number" ? row[metricCol] as number : parseFloat(String(row[metricCol] ?? "0")),
      partition: partitionCol ? String(row[partitionCol] ?? "") : null,
    }));

    const chartData = rawData
      .sort((a, b) => {
        // Group by partition asc, then metric desc within each partition
        if (a.partition && b.partition && a.partition !== b.partition)
          return a.partition.localeCompare(b.partition);
        return b.metric - a.metric;
      })
      .slice(0, 30)
      .map(d => ({
        ...d,
        // Y-axis shows partition (e.g. region) when available, otherwise entity
        yLabel: d.partition ?? d.entity,
        // Right-end label: "ProductName  527" when partition exists, else just "527"
        rightLabel: d.partition ? `${d.entity}  ${fmtNum(d.metric)}` : fmtNum(d.metric),
      }));

    // Stable color per partition (all bars in same region share a color)
    const partitionValues = [...new Set(chartData.map(d => d.partition).filter(Boolean))];
    const partitionColorMap = new Map(
      partitionValues.map((p, i) => [p, PARTITION_COLORS[i % PARTITION_COLORS.length]])
    );

    return (
      <ResponsiveContainer width="100%" height={Math.max(200, chartData.length * 38)}>
        <BarChart data={chartData} layout="vertical" margin={{ top: 4, right: partitionCol ? 180 : 64, left: 8, bottom: 4 }}>
          <XAxis type="number" tick={{ fontSize: 10, fill: "#9ca3af" }} tickFormatter={fmtNum} />
          <YAxis type="category" dataKey="yLabel" tick={{ fontSize: 11, fill: "#d1d5db" }} width={partitionCol ? 72 : 140} />
          <Tooltip
            contentStyle={{ background: "#111827", border: "1px solid #374151", borderRadius: 8, fontSize: 12 }}
            labelStyle={{ color: "#f3f4f6", fontWeight: 600 }}
            itemStyle={{ color: "#a5b4fc" }}
            formatter={(val: unknown, _name: string, props: { payload?: { entity?: string } }) => [
              fmtNum(val),
              props.payload?.entity ? `${metricCol} (${props.payload.entity})` : metricCol,
            ]}
          />
          <Bar dataKey="metric" radius={[0, 6, 6, 0]}>
            {chartData.map((d, i) => (
              <Cell key={i} fill={
                d.partition
                  ? (partitionColorMap.get(d.partition) ?? PARTITION_COLORS[i % PARTITION_COLORS.length])
                  : PARTITION_COLORS[i % PARTITION_COLORS.length]
              } />
            ))}
            <LabelList dataKey="rightLabel" position="right" style={{ fontSize: 10, fill: "#e5e7eb" }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
  }

  return null;
}

export function CategoricalChart({ field }: { field: FieldStats }) {
  if (!field.top_values?.length) return null;
  const data = field.top_values.slice(0, 8);
  return (
    <ResponsiveContainer width="100%" height={140}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 4, left: 4, bottom: 4 }}>
        <XAxis type="number" tick={{ fontSize: 9, fill: "#9ca3af" }} />
        <YAxis type="category" dataKey="label" tick={{ fontSize: 9, fill: "#9ca3af" }} width={80} />
        <Tooltip
          contentStyle={{ background: "#1f2937", border: "1px solid #374151", borderRadius: 6, fontSize: 11 }}
          labelStyle={{ color: "#e5e7eb" }}
          itemStyle={{ color: "#a5b4fc" }}
        />
        <Bar dataKey="count" fill="#6366f1" radius={[0, 3, 3, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
