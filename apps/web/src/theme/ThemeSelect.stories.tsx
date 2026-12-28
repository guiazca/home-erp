import type { Meta, StoryObj } from '@storybook/react-vite';
import { ThemeSelect } from './ThemeSelect';

// Seletor de tema da pessoa. Sem dados de API: a história usa só o estado local do tema,
// e as cores vêm dos tokens globais, por isso trocar de tema afeta o seletor como o resto.
const meta = {
  title: 'Padrões/Seletor de tema',
  component: ThemeSelect,
  tags: ['autodocs'],
} satisfies Meta<typeof ThemeSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Predefinido: Story = {};
