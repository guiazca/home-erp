import type { Meta, StoryObj } from '@storybook/react-vite';
import { ObservationsTable } from './ObservationsTable';
import type { PriceObservation } from './api';

// Dados sintéticos: produto de exemplo, nunca dados reais.
const HISTORICO: PriceObservation[] = [
  { id: 'o1', price: '42.500000', currency: 'EUR', availability: 'IN_STOCK', checkedAt: '2026-12-15T10:00:00.000Z', origin: 'fetch' },
  { id: 'o2', price: '39.900000', currency: 'EUR', availability: 'IN_STOCK', checkedAt: '2026-12-22T10:00:00.000Z', origin: 'fetch' },
  { id: 'o3', price: '39.900000', currency: 'EUR', availability: 'OUT_OF_STOCK', checkedAt: '2026-12-26T10:00:00.000Z', origin: 'ai' },
];

const meta = {
  title: 'Módulos/Seguidor de preços/Histórico de preços',
  component: ObservationsTable,
  args: { observations: HISTORICO },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Histórico de leituras de um produto, do mais antigo para o mais recente. Mostra a origem de cada leitura: verificada pelo sistema ou comunicada por um cliente de IA (ADR-0056).\n\n**Quando usar.** Auditar as leituras de um produto.\n\n**Quando não usar.** Para a tendência visual, use o gráfico de preço.',
      },
    },
  },
  argTypes: {
    observations: { description: 'Leituras já ordenadas pela API.' },
  },
} satisfies Meta<typeof ObservationsTable>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ComHistorico: Story = {};
export const Vazio: Story = { args: { observations: [] } };
