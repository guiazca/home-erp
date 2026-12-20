import type { Meta, StoryObj } from '@storybook/react-vite';
import { MoneyField } from '../index';

// Valores-limite da regra de montantes (ficha 02, secção 4): vazio, zero, sinal explícito e leitura ilegível.
// Dados sintéticos: montantes de exemplo.
const noop = () => {};

const meta = {
  title: 'Forms/MoneyField',
  component: MoneyField,
  args: { label: 'Montante de exemplo', currency: 'EUR', value: '', onChange: noop, hint: 'Em euros' },
} satisfies Meta<typeof MoneyField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = {};
export const Positivo: Story = { args: { value: '12,50' } };
export const Zero: Story = { args: { value: '0,00' } };
export const NegativoComSinal: Story = { args: { value: '-3,00', signed: true } };
export const IlegivelComMotivo: Story = { args: { value: '1.2.3' } };
