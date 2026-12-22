import type { Meta, StoryObj } from '@storybook/react-vite';
import { Select } from '../../index';

// Primitiva sem rótulo: o nome acessível vem de aria-label nas histórias.
// Opções sintéticas.
const noop = () => {};

const meta = {
  title: 'Primitivos/Select',
  component: Select,
  args: {
    'aria-label': 'Tipo de exemplo',
    value: 'a',
    onChange: noop,
    children: (
      <>
        <option value="a">Opção A</option>
        <option value="b">Opção B</option>
      </>
    ),
  },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Lista de escolha sem rótulo nem regra de negócio, base de `SelectField`. Usa a mesma marcação `invalid` do `Input`.\n\n**Quando usar.** Escolha entre opções dentro de um bloco sem rótulo próprio.\n\n**Quando não usar.** Um formulário com rótulo: use `SelectField`.\n\n**Exemplo.**\n\n```tsx\n<Select aria-label="Tipo" value={tipo} onChange={setTipo}>\n  <option value="a">A</option>\n</Select>\n```',
      },
    },
  },
  argTypes: {
    value: { description: 'Opção escolhida.' },
    onChange: { description: 'Recebe o valor escolhido.' },
    invalid: { description: 'Marca a escolha como inválida (`aria-invalid`).' },
    children: { description: 'As opções (`<option>`).' },
  },
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
export const Invalido: Story = { args: { invalid: true } };
export const Desativado: Story = { args: { disabled: true } };
