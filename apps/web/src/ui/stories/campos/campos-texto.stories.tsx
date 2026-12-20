import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { TextField } from '../../index';

// Dados sintéticos: nomes e contas de exemplo, nunca dados reais.
const noop = () => {};

// Estado sintético: o texto muda ao escrever, como num formulário real.
function CampoControlado(args: ComponentProps<typeof TextField>) {
  const [value, setValue] = useState(args.value);
  return <TextField {...args} value={value} onChange={setValue} />;
}

const meta = {
  title: 'Campos/TextField',
  component: TextField,
  args: { label: 'Nome da conta', value: 'Conta exemplo', onChange: noop, 'data-testid': 'campo-nome' },
  render: (args) => <CampoControlado {...args} />,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Campo de texto com rótulo e ajuda. A descrição do chamador é somada à ajuda, nunca a substitui.\n\n**Quando usar.** Texto livre com rótulo: nome, descrição, código.\n\n**Quando não usar.** Montantes: use `MoneyField`. Escolha entre opções: use `SelectField`.\n\n**Exemplo.**\n\n```tsx\n<TextField label=\"Nome da conta\" hint=\"Como aparece nas listas\" value={nome} onChange={setNome} />\n```",
      },
    },
  },
  argTypes: {
    label: { description: "Rótulo visível, ligado ao campo." },
    hint: { description: "Texto de ajuda por baixo do campo." },
    value: { description: "Texto atual do campo." },
    onChange: { description: "Recebe o novo texto." },
    invalid: { description: "Marca o valor como não utilizável tal como foi escrito." },
  },
} satisfies Meta<typeof TextField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = { args: { value: '' } };
export const ComAjuda: Story = { args: { hint: 'Como aparece nas listas' } };
export const Desativado: Story = { args: { disabled: true } };
