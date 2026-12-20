import type { Meta, StoryObj } from '@storybook/react-vite';
import { Loading } from '../../index';

const meta = {
  title: 'Feedback/Loading',
  component: Loading,
  args: { 'data-testid': 'carregamento' },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Estado de carregamento, anunciado como estado (`role=status`).\n\n**Quando usar.** Enquanto espera dados que não têm um formato próprio.\n\n**Quando não usar.** Dentro de uma consulta: `QueryState` mostra o carregamento sozinho.\n\n**Exemplo.**\n\n```tsx\n<Loading label=\"A calcular saldos…\" />\n```",
      },
    },
  },
  argTypes: {
    label: { description: "Texto anunciado enquanto carrega." },
  },
} satisfies Meta<typeof Loading>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Carregamento: Story = {};
export const CarregamentoComEtiqueta: Story = { args: { label: 'A calcular saldos de exemplo…' } };
