import type { Meta, StoryObj } from '@storybook/react-vite';
import { Badge } from '../../index';

// Os cinco tons; o texto diz o estado, a cor só reforça.
const meta = {
  title: 'Primitivos/Badge',
  component: Badge,
  args: { children: 'Pago', 'data-testid': 'etiqueta-estado' },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Palavra curta de estado com o seu tom. O texto diz o estado; a cor só reforça.\n\n**Quando usar.** Estado de um registo numa lista ou num cartão: pago, em atraso, arquivado.\n\n**Quando não usar.** Mensagem com instruções ou erro: use `Alert`.\n\n**Exemplo.**\n\n```tsx\n<Badge tone=\"negative\">Em atraso</Badge>\n```",
      },
    },
  },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Neutro: Story = { args: { tone: 'neutral', children: 'Arquivada' } };
export const Positivo: Story = { args: { tone: 'positive', children: 'Pago' } };
export const Negativo: Story = { args: { tone: 'negative', children: 'Em atraso' } };
export const Aviso: Story = { args: { tone: 'warning', children: 'Por confirmar' } };
export const Informacao: Story = { args: { tone: 'info', children: 'Previsto' } };
