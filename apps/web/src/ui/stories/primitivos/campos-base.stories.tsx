import type { Meta, StoryObj } from '@storybook/react-vite';
import { Input } from '../../index';

// Primitiva sem rótulo: o nome acessível vem de aria-label nas histórias.
// Dados sintéticos: códigos de exemplo.
const noop = () => {};

const meta = {
  title: 'Primitivos/Input',
  component: Input,
  args: { 'aria-label': 'Código de exemplo', value: 'EX-001', onChange: noop },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Campo de texto sem rótulo nem regra de negócio. É a base de `TextField` e de `DecimalInput`. Com `invalid`, marca um valor que não pode ser usado tal como foi escrito.\n\n**Quando usar.** Dentro de um bloco que já tem rótulo, ou numa tabela onde o rótulo está no cabeçalho.\n\n**Quando não usar.** Um formulário com rótulo visível: use `TextField`.\n\n**Exemplo.**\n\n```tsx\n<Input aria-label="Código" value={codigo} onChange={setCodigo} invalid={!codigoValido} />\n```',
      },
    },
  },
  argTypes: {
    value: { description: 'Texto atual do campo.' },
    onChange: { description: 'Recebe o novo texto (não o evento).' },
    invalid: { description: 'Marca o valor como não utilizável tal como foi escrito (`aria-invalid`).' },
  },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Preenchido: Story = {};
export const Vazio: Story = { args: { value: '' } };
export const Invalido: Story = { args: { invalid: true } };
export const Desativado: Story = { args: { disabled: true } };
