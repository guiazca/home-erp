import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { NavMenu } from '../../index';

// Dados sintéticos. O menu usa links do router, por isso cada história corre num MemoryRouter.
const meta = {
  title: 'Padrões/NavMenu',
  component: NavMenu,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={['/']}>
        <Story />
      </MemoryRouter>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          "Navegação agrupada por temas. Em ecrãs estreitos fica recolhida atrás do botão «Menu», que anuncia se está aberto (`aria-expanded`). Escape fecha-o e mudar de página também. A ligação da página atual é marcada pelo router.\n\n**Quando usar.** A navegação principal da aplicação.\n\n**Quando não usar.** Navegação dentro de uma página: use links locais.\n\n**Exemplo.**\n\n```tsx\n<NavMenu groups={[{ title: 'Dia a dia', links: [{ to: '/', label: 'Resumo' }] }]} />\n```",
      },
    },
  },
  args: {
    groups: [
      {
        title: 'Dia a dia',
        links: [
          { to: '/', label: 'Resumo' },
          { to: '/movimentos', label: 'Movimentos', badge: '3' },
        ],
      },
      {
        title: 'Configuração',
        links: [{ to: '/contas', label: 'Contas de exemplo' }],
      },
    ],
  },
  argTypes: {
    groups: { description: 'Grupos de ligações, cada um com título e lista de ligações.' },
  },
} satisfies Meta<typeof NavMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
