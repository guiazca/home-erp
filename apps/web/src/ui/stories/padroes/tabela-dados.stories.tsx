import type { Meta, StoryObj } from '@storybook/react-vite';
import { DataTable } from '../../index';

// Dados sintéticos.
type Row = { id: string; nome: string; valor: string; estado: string };

const linhas: Row[] = [
  { id: '1', nome: 'Conta exemplo A', valor: '1 234,56 €', estado: 'Ativa' },
  { id: '2', nome: 'Conta exemplo B', valor: '-89,00 €', estado: 'Arquivada' },
];

const meta = {
  title: 'Padrões/DataTable',
  component: DataTable<Row>,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          "Tabela que, em ecrãs estreitos, passa a lista com o nome de cada coluna em cada célula. Assim nenhuma coluna, sobretudo um montante, fica escondida numa deslocação horizontal. A legenda é lida por leitores de ecrã e fica invisível.\n\n**Quando usar.** Uma lista de registos com colunas: movimentos, contas, faturas.\n\n**Quando não usar.** Um só valor: use `StatCard`. Um formulário: use `FormCard`.\n\n**Exemplo.**\n\n```tsx\n<DataTable\n  caption=\"Contas\"\n  rows={contas}\n  rowKey={(c) => c.id}\n  columns={[\n    { header: 'Nome', cell: (c) => c.nome },\n    { header: 'Saldo', cell: (c) => c.saldo, numeric: true },\n  ]}\n/>\n```",
      },
    },
  },
  args: {
    caption: 'Contas de exemplo',
    rows: linhas,
    rowKey: (row: Row) => row.id,
    columns: [
      { header: 'Nome', cell: (row: Row) => row.nome },
      { header: 'Valor', cell: (row: Row) => row.valor, numeric: true },
      { header: 'Estado', cell: (row: Row) => row.estado },
    ],
  },
  argTypes: {
    caption: { description: 'Nome da tabela para leitores de ecrã (não visível).' },
    columns: { description: 'Colunas: cabeçalho, célula e se o conteúdo é numérico.' },
    rows: { description: 'Os registos a mostrar.' },
    rowKey: { description: 'Chave única de cada linha.' },
    rowClassName: { description: 'Classe extra por linha (ex.: linha arquivada).' },
  },
} satisfies Meta<typeof DataTable<Row>>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
export const Vazia: Story = { args: { rows: [] } };
export const LinhaArquivada: Story = { args: { rowClassName: (row: Row) => (row.estado === 'Arquivada' ? 'row--archived' : undefined) } };
