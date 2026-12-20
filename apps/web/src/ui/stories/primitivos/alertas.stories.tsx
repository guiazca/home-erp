import type { Meta, StoryObj } from '@storybook/react-vite';
import { Alert } from '../../index';

// Os três tons: erro é anunciado como alerta; aviso e informação como estado (plano 04, S3).
const meta = {
  title: 'Primitivos/Alert',
  component: Alert,
  args: { children: 'Mensagem de exemplo.', 'data-testid': 'alerta' },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Mensagem em destaque, com três tons. Erros são anunciados como alerta (`role=alert`); avisos e informações como estado (`role=status`).\n\n**Quando usar.** Uma mensagem em destaque: validação, aviso sobre dados, informação.\n\n**Quando não usar.** Erro de um pedido ao servidor: use `ErrorAlert`, que traduz o erro. Erros de um formulário: use `FormCard` com `error`.\n\n**Exemplo.**\n\n```tsx\n<Alert tone=\"warning\">Os valores deste exemplo são fictícios.</Alert>\n```",
      },
    },
  },
  argTypes: {
    tone: { description: "Tom: `error` (anunciado como alerta), `warning` ou `info` (anunciados como estado)." },
    children: { description: "Texto da mensagem." },
  },
} satisfies Meta<typeof Alert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Erro: Story = { args: { tone: 'error', children: 'Não foi possível guardar a conta de exemplo.' } };
export const Aviso: Story = { args: { tone: 'warning', children: 'Estes dados de exemplo podem estar desatualizados.' } };
export const Informacao: Story = { args: { tone: 'info', children: 'Os valores de exemplo são fictícios.' } };
