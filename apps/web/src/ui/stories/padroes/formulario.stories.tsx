import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ApiError } from '../../../lib/api';
import { FormCard, TextField } from '../../index';

// Dados sintéticos: título e campo de exemplo.
const noop = () => {};

// Estado sintético: o nome muda ao escrever, como num formulário real.
function NomeControlado() {
  const [value, setValue] = useState('Conta exemplo');
  return <TextField label="Nome" value={value} onChange={setValue} />;
}

const meta = {
  title: 'Padrões/FormCard',
  component: FormCard,
  args: {
    title: 'Nova conta de exemplo',
    onSubmit: noop,
    onCancel: noop,
    'data-testid': 'formulario',
    children: <NomeControlado />,
  },
  // FormCard uses the unsaved-changes guard, which needs a data router.
  decorators: [(Story) => <RouterProvider router={createMemoryRouter([{ path: '*', element: <Story /> }])} />],
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Formulário com título, ajuda, erro de pedido e botões de guardar e cancelar. Enquanto `pending`, ignora uma nova submissão.\n\n**Quando usar.** Um formulário de criação ou edição numa página.\n\n**Quando não usar.** Confirmar uma ação: use `ConfirmDialog`.\n\n**Exemplo.**\n\n```tsx\n<FormCard title=\"Nova conta\" pending={saving} error={error} onSubmit={guardar} onCancel={fechar}>\n  <TextField label=\"Nome\" value={nome} onChange={setNome} />\n</FormCard>\n```",
      },
    },
  },
  argTypes: {
    title: { description: "Título do formulário." },
    hint: { description: "Texto de ajuda por baixo do título." },
    submitLabel: { description: "Texto do botão de guardar (omissão: «Guardar»)." },
    pending: { description: "Enquanto `true`, bloqueia novas submissões e mostra «A guardar…»." },
    error: { description: "Erro do pedido, mostrado no topo do formulário." },
    onSubmit: { description: "Chamada ao submeter, sem repetir enquanto `pending`." },
    onCancel: { description: "Se definido, mostra o botão «Cancelar»." },
    children: { description: "Os campos do formulário." },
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
