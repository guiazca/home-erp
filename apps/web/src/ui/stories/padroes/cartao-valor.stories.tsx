import type { Meta, StoryObj } from '@storybook/react-vite';
import { StatCard } from '../../index';

// Valores fictícios; a formatação monetária real vem do servidor, não do componente.
const meta = {
  title: 'Padrões/StatCard',
  component: StatCard,
  args: { label: 'Saldo de exemplo', value: '1 234,00 €', 'data-testid': 'cartao-valor' },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Um número com rótulo e, opcionalmente, uma indicação. O tom positivo ou negativo colore o valor.\n\n**Quando usar.** Um indicador isolado: saldo, total, contagem.\n\n**Quando não usar.** Muitos números em linhas: use `DataTable`.\n\n**Exemplo.**\n\n```tsx\n<StatCard label=\"Saldo\" value=\"1 234,56 €\" tone=\"negative\" />\n```",
      },
    },
  },
  argTypes: {
    label: { description: "Rótulo do indicador." },
    value: { description: "Valor já formatado." },
    hint: { description: "Nota curta por baixo do valor." },
    tone: { description: "`positive` ou `negative`: colore o valor." },
  },
} satisfies Meta<typeof StatCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Positivo: Story = { args: { tone: 'positive' } };
export const Negativo: Story = { args: { tone: 'negative', value: '-56,70 €' } };
export const ComAjuda: Story = { args: { hint: 'Último mês de exemplo' } };
export const ValorLongo: Story = { args: { value: '999 999 999,99 € (valor-limite de exemplo)' } };
