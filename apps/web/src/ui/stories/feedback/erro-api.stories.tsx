import type { Meta, StoryObj } from '@storybook/react-vite';
import { ApiError } from '../../../lib/api';
import { ErrorAlert } from '../../index';

// Dados sintéticos: mensagens de exemplo, sem dados reais.
const meta = {
  title: 'Feedback/ErrorAlert',
  component: ErrorAlert,
  args: { error: null, 'data-testid': 'erro-estado' },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Mostra a mensagem de um pedido falhado (`problemMessage`). Sem erro, não mostra nada: `null` quer dizer «sem erro», não «erro desconhecido».\n\n**Quando usar.** Mostrar o erro de um pedido falhado, qualquer que seja o objeto de erro.\n\n**Quando não usar.** Erros de validação de campos: use o `error` de `FormCard`.\n\n**Exemplo.**\n\n```tsx\n<ErrorAlert error={mutation.error} />\n```",
      },
    },
  },
  argTypes: {
    error: { description: "Objeto de erro do pedido. `null` quer dizer «sem erro» e então não mostra nada." },
  },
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
