import type { Meta, StoryObj } from '@storybook/react-vite';
import { SelectField } from '../index';

// Dados sintéticos: categorias de exemplo.
const noop = () => {};

const meta = {
  title: 'Forms/SelectField',
  component: SelectField,
  args: {
    label: 'Categoria',
    value: 'alimentacao',
    onChange: noop,
    hint: 'Categoria de exemplo',
    children: [
      <option key="a" value="alimentacao">Alimentação exemplo</option>,
      <option key="b" value="transporte">Transporte exemplo</option>,
    ],
  },
} satisfies Meta<typeof SelectField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Selecionado: Story = {};
export const Desativado: Story = { args: { disabled: true } };
