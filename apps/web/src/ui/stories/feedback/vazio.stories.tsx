import type { Meta, StoryObj } from '@storybook/react-vite';
import { EmptyState } from '../../index';

const meta = {
  title: 'Feedback/EmptyState',
  component: EmptyState,
  args: { title: 'Sem movimentos de exemplo', 'data-testid': 'vazio-estado' },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Estado vazio: um título e, opcionalmente, uma explicação.\n\n**Quando usar.** Uma lista ou ecrã sem resultados, com uma explicação curta.\n\n**Quando não usar.** Uma falha de leitura: isso é um erro (`QueryState`), não um vazio.\n\n**Exemplo.**\n\n```tsx\n<EmptyState title=\"Sem movimentos\">Importe um extrato.</EmptyState>\n```",
      },
    },
  },
  argTypes: {
    title: { description: "Título do estado vazio." },
    children: { description: "Explicação curta, opcional." },
  },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = {};
export const VazioComExplicacao: Story = { args: { children: 'Importe um extrato de exemplo para começar.' } };
