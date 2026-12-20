import type { Meta, StoryObj } from '@storybook/react-vite';
import { StaleDataAlert } from '../index';

// Aparece por cima de dados em cache quando a atualização falhou (#135). O texto é fixo no componente.
const meta = {
  title: 'Feedback/StaleDataAlert',
  component: StaleDataAlert,
} satisfies Meta<typeof StaleDataAlert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Padrao: Story = {};
