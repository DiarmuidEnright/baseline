import { list } from "@vercel/blob";
import { NumericChart, CategoricalChart, QueryChart } from "../../../components/Charts";
import type { AnalysisResult, FieldStats } from "../../../lib/types";
import { notFound } from "next/navigation";

async function getAnalysis(id: string): Promise<AnalysisResult | null> {
  try {
    const { blobs } = await list({ prefix: `analyses/${id}.json` });
    if (!blobs.length) return null;
    const res = await fetch(blobs[0].url, { next: { revalidate: 3600 } });
    return res.json();
  } catch {
    return null;
  }
}

function QualityBadge({ score }: { score: number }) {
  const color = score >= 90 ? "text-green-400" : score >= 70 ? "text-yellow-400" : "text-red-400";
  return <span className={`text-2xl font-bold ${color}`}>{score}%</span>;
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-gray-900 rounded-xl p-3 sm:p-4 border border-gray-800">
      <p className="text-xs text-gray-500 uppercase tracking-widest mb-1 leading-tight">{label}</p>
      <p className="text-lg sm:text-xl font-semibold text-white">{value}</p>
    </div>
  );
}

function InsightsPanel({ insights }: { insights: string[] }) {
  if (!insights?.length) return null;
  return (
    <div className="bg-indigo-950/40 border border-indigo-800/50 rounded-xl p-4 sm:p-5 space-y-2">
      <h2 className="text-sm font-semibold text-indigo-300 uppercase tracking-widest">Key Insights</h2>
      <ul className="space-y-2">
        {insights.map((insight, i) => (
          <li key={i} className="flex gap-2 text-sm text-gray-200 leading-snug">
            <span className="text-indigo-400 mt-0.5 shrink-0">→</span>
            <span>{insight}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FieldCard({ field }: { field: FieldStats }) {
  return (
    <div className="bg-gray-900 rounded-xl p-3 sm:p-4 border border-gray-800 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium text-white truncate text-sm sm:text-base">{field.name}</h3>
        <span className={`shrink-0 text-xs px-2 py-0.5 rounded-full font-medium ${field.type === "numeric" ? "bg-indigo-900 text-indigo-300" : "bg-purple-900 text-purple-300"}`}>
          {field.type}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 text-xs">
        <div><span className="text-gray-500 block">Non-null</span><p className="text-white font-medium">{field.non_null}</p></div>
        <div><span className="text-gray-500 block">Nulls</span><p className={`font-medium ${field.null_count > 0 ? "text-yellow-400" : "text-white"}`}>{field.null_pct}%</p></div>
        <div><span className="text-gray-500 block">Unique</span><p className="text-white font-medium">{field.unique_count}</p></div>
      </div>

      {field.type === "numeric" && (
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div><span className="text-gray-500 block">Min</span><p className="text-indigo-300 font-medium">{field.min}</p></div>
          <div><span className="text-gray-500 block">Mean</span><p className="text-indigo-300 font-medium">{field.mean}</p></div>
          <div><span className="text-gray-500 block">Max</span><p className="text-indigo-300 font-medium">{field.max}</p></div>
        </div>
      )}

      {field.type === "numeric" ? <NumericChart field={field} /> : <CategoricalChart field={field} />}
    </div>
  );
}

function DataTable({ rows }: { rows: Record<string, unknown>[] }) {
  if (!rows.length) return null;
  const headers = Object.keys(rows[0]);
  return (
    <div className="overflow-x-auto -mx-4 sm:mx-0 rounded-none sm:rounded-xl border-y sm:border border-gray-800">
      <table className="w-full text-sm">
        <thead className="bg-gray-900 sticky top-0 z-10">
          <tr>
            {headers.map(h => (
              <th key={h} className="px-3 sm:px-4 py-3 text-left text-xs font-medium text-gray-400 uppercase tracking-wider whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-800">
          {rows.map((row, i) => (
            <tr key={i} className="hover:bg-gray-900/50 active:bg-gray-900/70 transition-colors">
              {headers.map(h => (
                <td key={h} className="px-3 sm:px-4 py-3 text-gray-300 whitespace-nowrap text-xs max-w-[160px] truncate">
                  {String(row[h] ?? "")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function AnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getAnalysis(id);
  if (!data) notFound();

  const date = new Date(data.analysed_at).toLocaleString("en-GB", {
    dateStyle: "medium", timeStyle: "short",
  });

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-white break-all">{data.filename}</h1>
          <p className="text-gray-400 text-sm mt-1">{date} · {data.format.toUpperCase()}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500">Data quality</span>
          <QualityBadge score={data.quality_score} />
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard label="Rows" value={data.row_count.toLocaleString()} />
        <StatCard label="Fields" value={data.field_count} />
        <StatCard label="Duplicates removed" value={data.removed_duplicates} />
        <StatCard label="Quality score" value={`${data.quality_score}%`} />
      </div>

      {/* Insights */}
      <InsightsPanel insights={data.insights ?? []} />

      {/* Primary query chart — shown when a structured chart spec exists */}
      {data.chart ? (
        <div className="bg-gray-900 rounded-xl p-4 sm:p-6 border border-gray-800">
          <h2 className="text-base sm:text-lg font-semibold text-white mb-1">{data.chart.title}</h2>
          <p className="text-xs text-gray-500 mb-4">
            {data.chart.metricCol}
            {data.chart.entityCol ? ` · grouped by ${data.chart.entityCol}` : ""}
            {data.chart.partitionCol ? ` · per ${data.chart.partitionCol}` : ""}
          </p>
          <QueryChart spec={data.chart} />
        </div>
      ) : (
        /* Fallback: generic field cards when no chart spec */
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-white mb-3 sm:mb-4">Field Analysis</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {data.fields.map(f => <FieldCard key={f.name} field={f} />)}
          </div>
        </div>
      )}

      {/* Sample data */}
      <div>
        <h2 className="text-base sm:text-lg font-semibold text-white mb-3 sm:mb-4">
          Query Results <span className="text-sm text-gray-500 font-normal">({data.sample_rows.length} rows)</span>
        </h2>
        <DataTable rows={data.sample_rows} />
      </div>
    </main>
  );
}
