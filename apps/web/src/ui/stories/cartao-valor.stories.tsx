import type { Meta, StoryObj } from '@storybook/react-vite';
import { StatCard } from '../index';

// Valores fictícios; a formatação monetária real vem do servidor, não do componente.
const meta = {
  title: 'Data/StatCard',
  component: StatCard,
  args: { label: 'Saldo de exemplo', value: '1 234,00 €' },
} satisfies Meta<typeof StatCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Positivo: Story = { args: { tone: 'positive' } };
export const Negativo: Story = { args: { tone: 'negative', value: '-56,70 €' } };
export const ComAjuda: Story = { args: { hint: 'Último mês de exemplo' } };
export const ValorLongo: Story = { args: { value: '999 999 999,99 € (valor-limite de exemplo)' } };
