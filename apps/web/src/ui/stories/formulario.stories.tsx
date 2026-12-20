import type { Meta, StoryObj } from '@storybook/react-vite';
import { ApiError } from '../../lib/api';
import { FormCard, TextField } from '../index';

// Dados sintéticos: título e campo de exemplo.
const noop = () => {};

const meta = {
  title: 'Forms/FormCard',
  component: FormCard,
  args: {
    title: 'Nova conta de exemplo',
    onSubmit: noop,
    onCancel: noop,
    children: <TextField label="Nome" value="Conta exemplo" onChange={noop} />,
  },
} satisfies Meta<typeof FormCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Inicial: Story = {};
export const AGuardar: Story = { args: { pending: true } };
export const ComErro: Story = {
  args: {
    error: new ApiError(
      { type: 'exemplo', title: 'Pedido inválido', status: 400, detail: 'Campos inválidos.', errors: { name: ['Nome é obrigatório.'] } },
      400,
    ),
  },
};
// Ação extra de exemplo, depois de Guardar e Cancelar.
export const ComAcoes: Story = {
  args: { actions: <button type="button" className="secondary">Arquivar conta</button> },
};
