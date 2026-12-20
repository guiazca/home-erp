import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { SelectField } from '../../index';

// Dados sintéticos: categorias de exemplo.
const noop = () => {};

// Estado sintético: a escolha muda, como num formulário real.
function SeletorControlado(args: ComponentProps<typeof SelectField>) {
  const [value, setValue] = useState(args.value);
  return <SelectField {...args} value={value} onChange={setValue} />;
}

const meta = {
  title: 'Campos/SelectField',
  component: SelectField,
  args: {
    label: 'Categoria',
    value: 'alimentacao',
    onChange: noop,
    hint: 'Categoria de exemplo',
    'data-testid': 'campo-categoria',
    children: [
      <option key="a" value="alimentacao">Alimentação exemplo</option>,
      <option key="b" value="transporte">Transporte exemplo</option>,
    ],
  },
  render: (args) => <SeletorControlado {...args} />,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Lista de escolha com rótulo e ajuda. A descrição do chamador é somada à ajuda, nunca a substitui.\n\n**Quando usar.** Escolha entre opções conhecidas, com rótulo.\n\n**Quando não usar.** Um bloco sem rótulo: use `Select`.\n\n**Exemplo.**\n\n```tsx\n<SelectField label=\"Tipo\" value={tipo} onChange={setTipo}>\n  <option value=\"a\">A</option>\n</SelectField>\n```",
      },
    },
  },
  argTypes: {
    label: { description: "Rótulo visível, ligado à lista." },
    hint: { description: "Texto de ajuda por baixo da lista." },
    value: { description: "Opção escolhida." },
    onChange: { description: "Recebe o valor escolhido." },
    children: { description: "As opções (`<option>`)." },
  },
} satisfies Meta<typeof SelectField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Selecionado: Story = {};
export const Desativado: Story = { args: { disabled: true } };
