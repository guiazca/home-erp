import type { Meta, StoryObj } from '@storybook/react-vite';
import { TextField } from '../index';

// Dados sintéticos: nomes e contas de exemplo, nunca dados reais.
const noop = () => {};

const meta = {
  title: 'Forms/TextField',
  component: TextField,
  args: { label: 'Nome da conta', value: 'Conta exemplo', onChange: noop },
} satisfies Meta<typeof TextField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = { args: { value: '' } };
export const ComAjuda: Story = { args: { hint: 'Como aparece nas listas' } };
export const Desativado: Story = { args: { disabled: true } };
