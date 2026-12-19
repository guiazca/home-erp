import type { Meta, StoryObj } from '@storybook/react-vite';
import { ConfirmDialog } from '../index';

// Diálogo nativo: nas histórias fica aberto. Escape e «Voltar» chamam onCancel (sem ação real aqui).
const noop = () => {};

const meta = {
  title: 'Feedback/ConfirmDialog',
  component: ConfirmDialog,
  args: {
    title: 'Confirmar ação de exemplo?',
    confirmLabel: 'Confirmar',
    onConfirm: noop,
    onCancel: noop,
    children: 'Esta ação altera um registo de exemplo.',
  },
} satisfies Meta<typeof ConfirmDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
export const Perigosa: Story = { args: { danger: true, confirmLabel: 'Anular', reasonLabel: 'Motivo' } };
export const AConfirmar: Story = { args: { busy: true, danger: true, confirmLabel: 'Anular', reasonLabel: 'Motivo' } };
