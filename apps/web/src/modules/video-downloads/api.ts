import { API_BASE, api } from '../../lib/api';

/**
 * Contrato da API do Descarregador de vídeos (`/api/v1/video-downloads/jobs`). A interface só mostra
 * e pede; a validação do endereço e as fontes ativas são decididas pelo servidor.
 */

export type DownloadJobState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface DownloadJobView {
  id: string;
  sourceUrl: string;
  formatId: string;
  /** Título dado pela fonte; `null` até o descarregamento terminar. */
  title: string | null;
  state: DownloadJobState;
  attempt: number;
  /** Bytes como texto decimal: nunca convertidos em `number`. */
  bytes: string;
  failureReason: string | null;
  /** Percentagem 0-100 da tentativa em curso, ou `null` quando não é conhecida. */
  progress: number | null;
  /** O ficheiro concluído está no servidor e pode ser guardado agora. */
  hasFile: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EnqueueJobBody {
  sourceUrl: string;
  formatId: string;
}

export interface DownloadJobList {
  jobs: DownloadJobView[];
  /** `false` quando este servidor não tem os descarregamentos ligados. */
  enabled: boolean;
}

export const listDownloadJobs = (): Promise<DownloadJobList> => api.get<DownloadJobList>('/video-downloads/jobs');

export const removeDownloadJob = (jobId: string): Promise<void> => api.del(`/video-downloads/jobs/${jobId}`);

/** Endereço do ficheiro: o browser guarda-o diretamente, sem o carregar para a memória da página. */
export const downloadFileUrl = (jobId: string): string => `${API_BASE}/video-downloads/jobs/${jobId}/file`;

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
