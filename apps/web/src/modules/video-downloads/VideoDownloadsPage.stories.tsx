import '../../i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Me } from '../../lib/api';
import { VideoDownloadsPage } from './VideoDownloadsPage';
import type { DownloadJobView } from './api';
import { queryKeys } from '../../lib/query-keys';

// Dados sintéticos: endereços de exemplo, nunca pedidos reais. A página lê a lista da cache do
// TanStack Query, por isso a história preenche essa cache e não chama a API.
const ME: Me = {
  user: { id: 'u-exemplo', email: 'videos.exemplo@exemplo.local', displayName: 'Pessoa de exemplo' },
  household: { id: 'h-exemplo', name: 'Casa de exemplo', baseCurrency: 'EUR', timezone: 'Europe/Lisbon', locale: 'pt-PT' },
  role: 'OWNER',
  language: 'pt-PT',
};

const SOMENTE_LEITURA: Me = { ...ME, readOnly: true };

function job(over: Partial<DownloadJobView> & Pick<DownloadJobView, 'id' | 'state'>): DownloadJobView {
  return {
    sourceUrl: 'https://exemplo.local/video/aula-1',
    formatId: 'best',
    title: null,
    attempt: 0,
    bytes: '0',
    failureReason: null,
    progress: null,
    hasFile: false,
    createdAt: '2026-12-28T10:00:00.000Z',
    updatedAt: '2026-12-28T10:00:00.000Z',
    ...over,
  };
}

const PEDIDOS: DownloadJobView[] = [
  job({ id: 'j1', state: 'queued', sourceUrl: 'https://exemplo.local/video/aula-1' }),
  job({ id: 'j2', state: 'running', progress: 42, sourceUrl: 'https://exemplo.local/video/aula-2', attempt: 1 }),
  job({
    id: 'j3',
    state: 'completed',
    formatId: 'audio',
    bytes: '5242880',
    title: 'Podcast de exemplo',
    hasFile: true,
    sourceUrl: 'https://exemplo.local/audio/podcast-1',
  }),
  job({
    id: 'j4',
    state: 'failed',
    failureReason: 'provider-unavailable',
    sourceUrl: 'https://exemplo.local/video/aula-3',
    attempt: 2,
  }),
  job({ id: 'j5', state: 'cancelled', sourceUrl: 'https://exemplo.local/video/aula-4' }),
];

/** Cache preenchida antes de a página montar: lista de pedidos sem chamadas de rede. */
function seededClient(jobs: DownloadJobView[], enabled: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(queryKeys.videoDownloads.jobs(), { jobs, enabled });
  return client;
}

function VideoDownloadsDemo({ me, jobs, enabled = true }: { me: Me; jobs: DownloadJobView[]; enabled?: boolean }) {
  return (
    <QueryClientProvider client={seededClient(jobs, enabled)}>
      <VideoDownloadsPage me={me} />
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Módulos/Descarregador de vídeos/Pedidos',
  component: VideoDownloadsPage,
  args: { me: ME },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Pedidos de descarregamento de vídeo ou áudio: formulário de endereço e formato, lista com o estado de cada pedido, progresso da tentativa em curso quando é conhecido, ficheiro concluído para guardar, cancelamento, repetição e remoção.\n\n**Quando usar.** Ver o ecrã com pedidos em todos os estados.\n\n**Quando não usar.** Para a regra de fontes ou de direitos, que vive no servidor.',
      },
    },
  },
  render: (args) => <VideoDownloadsDemo me={args.me} jobs={PEDIDOS} />,
} satisfies Meta<typeof VideoDownloadsPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ComPedidos: Story = {};

export const SomenteLeitura: Story = {
  args: { me: SOMENTE_LEITURA },
};

export const Vazio: Story = {
  render: (args) => <VideoDownloadsDemo me={args.me} jobs={[]} />,
};

export const Desligado: Story = {
  render: (args) => <VideoDownloadsDemo me={args.me} jobs={[]} enabled={false} />,
};
