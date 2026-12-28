import type { Meta, StoryObj } from '@storybook/react-vite';
import { PriceChart } from './PriceChart';
import type { PriceObservation } from './api';

// Dados sintéticos: produto de exemplo, nunca dados reais.
const obs = (id: string, price: string, checkedAt: string): PriceObservation => ({
  id,
  price,
  currency: 'EUR',
  availability: 'IN_STOCK',
  checkedAt,
  origin: 'fetch',
});

const DESCIDA: PriceObservation[] = [
  obs('o1', '49.900000', '2026-12-01T10:00:00.000Z'),
  obs('o2', '45.900000', '2026-12-08T10:00:00.000Z'),
  obs('o3', '42.500000', '2026-12-15T10:00:00.000Z'),
  obs('o4', '39.900000', '2026-12-22T10:00:00.000Z'),
];

const meta = {
  title: 'Módulos/Seguidor de preços/Gráfico de preço',
  component: PriceChart,
  args: { observations: DESCIDA, targetPrice: '35.000000', label: 'Evolução do preço' },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Evolução do preço de um produto acompanhado, com a linha tracejada do preço-alvo. Só as posições no ecrã são números; os montantes ficam como texto decimal.\n\n**Quando usar.** Ver a tendência de um produto no detalhe.\n\n**Quando não usar.** Para valores exatos, use a tabela de histórico.',
      },
    },
  },
  argTypes: {
    observations: { description: 'Leituras por ordem cronológica, como a API as envia.' },
    targetPrice: { description: 'Preço-alvo em texto decimal, ou nulo sem alvo.' },
    label: { description: 'Nome acessível do gráfico.' },
  },
} satisfies Meta<typeof PriceChart>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Descida: Story = {};
export const SemAlvo: Story = { args: { targetPrice: null } };
export const SemLeituras: Story = { args: { observations: [] } };
export const UmaLeitura: Story = {
  args: { observations: [obs('o1', '49.900000', '2026-12-01T10:00:00.000Z')], targetPrice: null },
};
