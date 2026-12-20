import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';
import { TextField, UnsavedChangesGuard } from '../../index';

// O guarda precisa de um router de dados (useBlocker). Cada história corre num router
// próprio, com duas rotas: o formulário e uma página de destino.
// Dados sintéticos.
const SAVED = 'Valor de exemplo';

function FormDemo({ startDirty }: { startDirty: boolean }) {
  const [text, setText] = useState(startDirty ? 'Valor alterado' : SAVED);
  return (
    <>
      <UnsavedChangesGuard dirty={text !== SAVED} />
      <TextField label="Nome de apresentação" value={text} onChange={setText} maxLength={100} />
      <p>
        <Link to="/outra">Ir para outra página</Link>
      </p>
    </>
  );
}

const meta = {
  title: 'Padrões/Alterações não guardadas',
  component: UnsavedChangesGuard,
  render: (args) => {
    const router = createMemoryRouter(
      [
        { path: '/', element: <FormDemo startDirty={args.dirty} /> },
        { path: '/outra', element: <p>Página de destino.</p> },
      ],
      { initialEntries: ['/'] },
    );
    return <RouterProvider router={router} />;
  },
  args: { dirty: true },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Protege um formulário com alterações não guardadas: pede confirmação antes de sair pela navegação interna e pede ao navegador confirmação ao fechar ou recarregar o separador. Só enquanto `dirty` for `true`.\n\n**Quando usar.** Um formulário onde o utilizador escreve dados que se perdem se sair.\n\n**Quando não usar.** Ecrãs só de leitura. Logout e expiração da sessão não passam pelo router, por isso não são bloqueados.\n\n**Requisito.** Tem de estar dentro de um router de dados (`createBrowserRouter`), por causa do `useBlocker` (ADR-0044).\n\n**Exemplo.**\n\n```tsx\n<UnsavedChangesGuard dirty={alterado} />\n```\n\nNa história, o argumento `dirty` só define se o campo começa alterado; depois, escreva no campo e clique na ligação.',
      },
    },
  },
  argTypes: {
    dirty: { description: 'Se `true`, há alterações por guardar e a navegação é interrompida.' },
  },
} satisfies Meta<typeof UnsavedChangesGuard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ComAlteracoes: Story = { args: { dirty: true } };
export const SemAlteracoes: Story = { args: { dirty: false } };
