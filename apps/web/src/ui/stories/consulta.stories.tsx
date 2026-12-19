import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryState } from '../index';

// Estados de uma consulta: carregamento, erro e dados. Os dados são sintéticos.
const meta = {
  title: 'Feedback/QueryState',
  component: QueryState<string>,
  args: {
    query: { data: undefined, isError: false, error: null },
    children: (value: string) => <p>{value}</p>,
  },
} satisfies Meta<typeof QueryState<string>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Carregamento: Story = {};
export const Erro: Story = { args: { query: { data: undefined, isError: true, error: new TypeError('Failed to fetch') } } };
export const Dados: Story = { args: { query: { data: 'Saldo de exemplo: 10,00 €', isError: false, error: null } } };
export const DadosAntigosComFalha: Story = {
  args: { query: { data: 'Saldo de exemplo: 10,00 €', isError: true, error: new TypeError('Failed to fetch') } },
};
