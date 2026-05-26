export type Dataset = {
  id: string;
  name: string;
  created: string;
  size: string;
  file_size?: number;
};

export type DatasetResponse = {
  dataset: {
    name: string;
    data_records: Record<string, unknown>[];
  };
  cleaning_report?: unknown[];
  dataset_name?: string;
};

export interface SQLQueryResponse {
  success: boolean;
  data?: Record<string, unknown>[] | null;
  columns?: string[] | null;
  row_count: number;
  execution_time_ms?: number;
  error?: string | null;
}
