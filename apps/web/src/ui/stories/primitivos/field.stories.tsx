import type { Meta, StoryObj } from '@storybook/react-vite';
import { Field, Input } from '../../index';

// O wrapper de todos os campos: rótulo, ajuda e o id que liga o rótulo ao controlo.
// Dados sintéticos.
const noop = () => {};

const meta = {
  title: 'Primitivos/Field',
  component: Field,
  args: {
    label: 'Nome da conta',
    children: (id: string, describedBy?: string) => <Input id={id} aria-describedby={describedBy} value="Conta exemplo" onChange={noop} />,
  },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Rótulo, ajuda e o `id` que liga o rótulo ao controlo. Todos os campos da aplicação são construídos sobre ele.\n\n**Quando usar.** Um controlo que não é texto nem lista (ex.: um grupo de botões de rádio) mas que precisa de rótulo e ajuda.\n\n**Quando não usar.** Texto, lista ou montante: use `TextField`, `SelectField` ou `MoneyField`, que já o fazem.\n\n**Exemplo.**\n\n```tsx\n<Field label="Nome" hint="Como aparece nas listas">\n  {(id, describedBy) => <Input id={id} aria-describedby={describedBy} value={nome} onChange={setNome} />}\n</Field>\n```',
      },
    },
  },
  argTypes: {
    label: { description: 'Rótulo visível, ligado ao controlo.' },
    hint: { description: 'Texto de ajuda por baixo do controlo.' },
    children: { description: 'Função que recebe `id` e `describedBy` e devolve o controlo.' },
  },
} satisfies Meta<typeof Field>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SemAjuda: Story = {};
export const ComAjuda: Story = { args: { hint: 'Como aparece nas listas' } };
