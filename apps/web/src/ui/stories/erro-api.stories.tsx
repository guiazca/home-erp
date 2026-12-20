import type { Meta, StoryObj } from '@storybook/react-vite';
import { ApiError } from '../../lib/api';
import { ErrorAlert } from '../index';

// Dados sintéticos: mensagens de exemplo, sem dados reais.
const meta = {
  title: 'Feedback/ErrorAlert',
  component: ErrorAlert,
  args: { error: null },
} satisfies Meta<typeof ErrorAlert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SemErro: Story = {};
export const FalhaDeRede: Story = { args: { error: new TypeError('Failed to fetch') } };
export const ComMensagemDoServidor: Story = {
  args: {
    error: new ApiError(
      { type: 'exemplo', title: 'Pedido inválido', status: 400, detail: 'Campos inválidos.', errors: { name: ['Nome é obrigatório.'] } },
      400,
    ),
  },
};
