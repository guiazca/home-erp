import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryState } from '../../index';

// Estados de uma consulta: carregamento, erro e dados. Os dados são sintéticos.
const meta = {
  title: 'Feedback/QueryState',
  component: QueryState<string>,
  args: {
    query: { data: undefined, isError: false, error: null },
    children: (value: string) => <p>{value}</p>,
  },
  // QueryState renders no element of its own: the story wraps it in one, for the test id.
  render: (args) => (
    <div data-testid="consulta-estado">
      <QueryState {...args} />
    </div>
  ),
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Estados de uma consulta: carregamento, erro e dados. Com dados antigos e falha na atualização, mostra os dados e avisa que podem estar desatualizados. Uma falha sem motivo continua a ser mostrada como erro.\n\n**Quando usar.** Qualquer leitura de API numa página.\n\n**Quando não usar.** Operações de escrita: use `FormCard` ou `ConfirmDialog`.\n\n**Exemplo.**\n\n```tsx\n<QueryState query={contas}>\n  {(lista) => <DataTable caption=\"Contas\" rows={lista} rowKey={(c) => c.id} columns={colunas} />}\n</QueryState>\n```",
      },
    },
  },
  argTypes: {
    query: { description: "Estado da consulta: `data`, `isError` e `error`." },
    children: { description: "Função que recebe os dados e devolve o conteúdo." },
  },
} satisfies Meta<typeof QueryState<string>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Carregamento: Story = {};
export const Erro: Story = { args: { query: { data: undefined, isError: true, error: new TypeError('Failed to fetch') } } };
export const Dados: Story = { args: { query: { data: 'Saldo de exemplo: 10,00 €', isError: false, error: null } } };
export const ErroSemMotivo: Story = { args: { query: { data: undefined, isError: true, error: null } } };
export const DadosAntigosComFalha: Story = {
  args: { query: { data: 'Saldo de exemplo: 10,00 €', isError: true, error: new TypeError('Failed to fetch') } },
};
