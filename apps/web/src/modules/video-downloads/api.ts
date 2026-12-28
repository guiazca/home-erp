import { api } from '../../lib/api';

/**
 * Contrato da API do Downloader de vídeos (`/api/v1/video-downloads/jobs`). A interface só mostra
 * e pede; a validação do endereço e as fontes ativas são decididas pelo servidor.
 */

export type DownloadJobState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface DownloadJobView {
  id: string;
  sourceUrl: string;
  formatId: string;
  state: DownloadJobState;
  attempt: number;
  /** Bytes como texto decimal: nunca convertidos em `number`. */
  bytes: string;
  failureReason: string | null;
  /** Percentagem 0-100 da tentativa em curso, ou `null` quando não é conhecida. */
  progress: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnqueueJobBody {
  sourceUrl: string;
  formatId: string;
}

export const listDownloadJobs = async (): Promise<DownloadJobView[]> => {
  const body = await api.get<{ jobs: DownloadJobView[] }>('/video-downloads/jobs');
  return body.jobs;
};

export const enqueueDownloadJob = async (body: EnqueueJobBody): Promise<DownloadJobView> => {
  const response = await api.post<{ job: DownloadJobView }>('/video-downloads/jobs', body);
  return response.job;
};

export const cancelDownloadJob = async (jobId: string): Promise<DownloadJobView> => {
  const response = await api.post<{ job: DownloadJobView }>(`/video-downloads/jobs/${jobId}/cancel`);
  return response.job;
};

export const retryDownloadJob = async (jobId: string): Promise<DownloadJobView> => {
  const response = await api.post<{ job: DownloadJobView }>(`/video-downloads/jobs/${jobId}/retry`);
  return response.job;
};
