import type { Meta, StoryObj } from '@storybook/react-vite';
import { StaleDataAlert } from '../../index';

const meta = {
  title: 'Feedback/StaleDataAlert',
  component: StaleDataAlert,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Aviso mostrado acima de dados em cache quando a atualização falhou: os dados podem estar desatualizados. Usado por `QueryState` (#135).\n\n**Quando usar.** Há dados em cache e a atualização falhou.\n\n**Quando não usar.** Não há dados: `QueryState` mostra o erro.\n\n**Exemplo.**\n\n```tsx\n<StaleDataAlert />\n```',
      },
    },
  },
} satisfies Meta<typeof StaleDataAlert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
