import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AlertsPanel } from './AlertsPanel';
import type { PriceAlert, TrackedItemView } from './api';
import { queryKeys } from '../../lib/query-keys';

// Dados sintéticos: produto de exemplo, nunca dados reais.
const ITEMS = [{ id: 'i1', name: 'Monitor 27 polegadas', targetPrice: '250.000000', targetCurrency: 'EUR' }] as TrackedItemView[];

const ALERTAS: PriceAlert[] = [
  {
    id: 'a2',
    itemId: 'i1',
    reason: 'TARGET_REACHED',
    price: '239.000000',
    currency: 'EUR',
    createdAt: '2026-12-28T09:00:00.000Z',
    readAt: null,
  },
  {
    id: 'a1',
    itemId: 'i1',
    reason: 'PRICE_DROP',
    price: '259.000000',
    currency: 'EUR',
    createdAt: '2026-12-26T09:00:00.000Z',
    readAt: '2026-12-26T10:00:00.000Z',
  },
];

const meta = {
  title: 'Módulos/Seguidor de preços/Alertas de preço',
  component: AlertsPanel,
  args: { items: ITEMS, writable: true },
  tags: ['autodocs'],
  decorators: [
    (Story, context: { parameters: object }) => {
      // A lista chega já carregada; o tempo de vida infinito impede um pedido à API na história.
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
      const alerts = (context.parameters as { alerts?: PriceAlert[] }).alerts ?? ALERTAS;
      client.setQueryData(queryKeys.priceTracking.alerts(), alerts);
      return (
        <QueryClientProvider client={client}>
          <Story />
        </QueryClientProvider>
      );
    },
  ],
  parameters: {
    docs: {
      description: {
        component:
          'Alertas de redução de preço e de alcance do preço-alvo, do mais recente para o mais antigo. Só os alertas por ler têm botão para marcar como lido.\n\n**Quando usar.** Ver o que mudou desde a última visita.\n\n**Quando não usar.** Para a evolução de um produto, use o gráfico de preço.',
      },
    },
  },
  argTypes: {
    items: { description: 'Produtos acompanhados, para mostrar o nome em cada alerta.' },
    writable: { description: 'Quem só lê não vê o botão de marcar como lido.' },
  },
} satisfies Meta<typeof AlertsPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Com: Story = {};
export const SoLeitura: Story = { args: { writable: false } };
export const Vazio: Story = { parameters: { alerts: [] } };
