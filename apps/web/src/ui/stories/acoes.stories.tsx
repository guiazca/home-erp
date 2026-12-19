import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../index';

const meta = {
  title: 'Actions/Button',
  component: Button,
  args: { children: 'Guardar' },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primario: Story = { args: { variant: 'primary' } };
export const Secundario: Story = { args: { variant: 'secondary', children: 'Cancelar' } };
export const Perigo: Story = { args: { variant: 'danger', children: 'Anular' } };
export const Ocupado: Story = { args: { busy: true, busyLabel: 'A guardar…' } };
export const Desativado: Story = { args: { disabled: true } };
