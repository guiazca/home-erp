import type { Meta, StoryObj } from '@storybook/react-vite';
import { Alert } from '../index';

// Os três tons: erro é anunciado como alerta; aviso e informação como estado (plano 04, S3).
const meta = {
  title: 'Feedback/Alert',
  component: Alert,
  args: { children: 'Mensagem de exemplo.' },
} satisfies Meta<typeof Alert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Erro: Story = { args: { tone: 'error', children: 'Não foi possível guardar a conta de exemplo.' } };
export const Aviso: Story = { args: { tone: 'warning', children: 'Estes dados de exemplo podem estar desatualizados.' } };
export const Informacao: Story = { args: { tone: 'info', children: 'Os valores de exemplo são fictícios.' } };
