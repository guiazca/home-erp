import type { Meta, StoryObj } from '@storybook/react-vite';
import { DecimalInput } from '../index';
import { amountRule } from '../../lib/amount';

// Dados sintéticos: valores de exemplo.
const noop = () => {};

const meta = {
  title: 'Forms/DecimalInput',
  component: DecimalInput,
  args: { 'aria-label': 'Quantidade de exemplo', value: '2,5', onChange: noop, rule: amountRule('EUR') },
} satisfies Meta<typeof DecimalInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Lido: Story = {};
export const Ilegivel: Story = { args: { value: 'x' } };
