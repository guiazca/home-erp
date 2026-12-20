import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge } from '../index';

// Os cinco tons; o texto diz o estado, a cor só reforça.
const meta = {
  title: 'Data/Badge',
  component: Badge,
  args: { children: 'Pago' },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutro: Story = { args: { tone: 'neutral', children: 'Arquivada' } };
export const Positivo: Story = { args: { tone: 'positive', children: 'Pago' } };
export const Negativo: Story = { args: { tone: 'negative', children: 'Em atraso' } };
export const Aviso: Story = { args: { tone: 'warning', children: 'Por confirmar' } };
export const Informacao: Story = { args: { tone: 'info', children: 'Previsto' } };
