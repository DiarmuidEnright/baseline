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
  min?: number; max?: number; mean?: number; median?: number; std_dev?: number;
  histogram?: HistogramBucket[];
  top_values?: TopValue[];
  other_count?: number;
}

export interface ChartSpec {
  type: "partition_bar" | "ranked_bar" | "scatter";
  title: string;
  partitionCol?: string;  // e.g. "region"
  entityCol?: string;     // e.g. "product_name"
  metricCol: string;      // e.g. "total_sales"
  xCol?: string;          // for scatter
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
