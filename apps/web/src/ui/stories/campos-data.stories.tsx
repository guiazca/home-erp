import type { Meta, StoryObj } from '@storybook/react-vite';
import { DateField } from '../index';

// Datas sintéticas: dia de exemplo, nunca datas reais.
const noop = () => {};

const meta = {
  title: 'Forms/DateField',
  component: DateField,
  args: { label: 'Data de vencimento', value: '2026-01-15', onChange: noop },
} satisfies Meta<typeof DateField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Preenchida: Story = {};
export const Vazia: Story = { args: { value: '' } };
export const ComAjuda: Story = { args: { hint: 'Dia em que a fatura deve ser paga' } };
export const Desativada: Story = { args: { disabled: true } };
