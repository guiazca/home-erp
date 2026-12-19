import type { Meta, StoryObj } from '@storybook/react-vite';
import { EmptyState } from '../index';

const meta = {
  title: 'Feedback/EmptyState',
  component: EmptyState,
  args: { title: 'Sem movimentos de exemplo' },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = {};
export const VazioComExplicacao: Story = { args: { children: 'Importe um extrato de exemplo para começar.' } };
