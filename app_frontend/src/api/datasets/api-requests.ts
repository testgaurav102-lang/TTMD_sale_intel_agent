import { AxiosProgressEvent } from 'axios';
import apiClient from '../apiClient';
import { DatasetResponse, Dataset, SQLQueryResponse } from './types';

export const getDatasets = async ({
  limit,
  remote,
  signal,
}: {
  limit: number;
  remote: boolean;
  signal?: AbortSignal;
}): Promise<Dataset[]> => {
  const { data } = await apiClient.get<Dataset[]>(
    `/v1/registry/datasets?limit=${limit}&remote=${remote}`,
    {
      signal,
    }
  );
  return data;
};

export const getDatasetById = async ({
  datasetId,
  skip = 0,
  limit = 1000,
  signal,
}: {
  datasetId: string;
  skip?: number;
  limit?: number;
  signal?: AbortSignal;
}): Promise<DatasetResponse> => {
  const { data } = await apiClient.get<DatasetResponse>(
    `/v1/datasets/${datasetId}?skip=${skip}&limit=${limit}`,
    {
      signal,
    }
  );
  return data;
};

export async function uploadDataset({
  files,
  onUploadProgress,
  catalogIds,
  dataSource,
  signal,
}: {
  files?: File[];
  catalogIds?: string[];
  dataSource?: string;
  onUploadProgress?: (progressEvent: AxiosProgressEvent) => void;
  signal?: AbortSignal;
}) {
  const formData = new FormData();

  dataSource ??= 'catalog';

  if (files && files.length > 0) {
    files.forEach(file => formData.append('files', file));
  }

  formData.append('registry_ids', JSON.stringify(catalogIds || []));

  const response = await apiClient.post(`/v1/datasets/upload?data_source=${dataSource}`, formData, {
    headers: {
      'content-type': 'multipart/form-data',
    },
    onUploadProgress,
    signal,
  });

  const { data } = response;

  return data;
}

export const deleteAllDatasets = async (): Promise<unknown> => {
  const { data } = await apiClient.delete(`/v1/datasets`);

  return data;
};

export async function getSupportedDataSourceTypes(): Promise<string[]> {
  const response = await apiClient.get('/v1/supported-data-source-types');

  const { data } = response;

  return data.supported_types;
}

export const executeSqlQuery = async ({
  query,
  maxRows = 10000,
  signal,
}: {
  query: string;
  maxRows?: number;
  signal?: AbortSignal;
}): Promise<SQLQueryResponse> => {
  const { data } = await apiClient.post<SQLQueryResponse>(
    '/v1/datasets/query',
    { query, max_rows: maxRows },
    { signal }
  );
  return data;
};

export const validateSqlQuery = async ({
  query,
  signal,
}: {
  query: string;
  signal?: AbortSignal;
}): Promise<SQLQueryResponse> => {
  const { data } = await apiClient.post<SQLQueryResponse>(
    '/v1/datasets/validate',
    { query },
    { signal }
  );
  return data;
};

export const downloadDataset = async ({
  datasetId,
  signal,
  includeBom,
}: {
  datasetId: string;
  signal?: AbortSignal;
  includeBom?: boolean;
}): Promise<void> => {
  try {
    const response = await apiClient.get(`/v1/datasets/${datasetId}/download`, {
      params: { bom: includeBom },
      responseType: 'blob',
      signal,
    });

    const blob = response.data;
    const contentDisposition = response.headers['content-disposition'];
    const filename = contentDisposition?.match(/filename="?([^"]+)"?/)?.[1] || 'dataset.csv';

    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();

    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  } catch (error) {
    console.error('DEBUG Error downloading dataset:', error);
    throw error;
  }
};
