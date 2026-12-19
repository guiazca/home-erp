import type { Meta, StoryObj } from '@storybook/react-vite';
import { Loading } from '../index';

const meta = {
  title: 'Feedback/Loading',
  component: Loading,
  args: {},
} satisfies Meta<typeof Loading>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Carregamento: Story = {};
export const CarregamentoComEtiqueta: Story = { args: { label: 'A calcular saldos de exemplo…' } };
