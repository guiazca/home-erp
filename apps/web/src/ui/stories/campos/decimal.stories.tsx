import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DecimalInput } from '../../index';
import { amountRule } from '../../../lib/amount';

// Dados sintéticos: valores de exemplo.
const noop = () => {};

// Estado sintético: o texto muda ao escrever, como num formulário real.
function DecimalControlado(args: ComponentProps<typeof DecimalInput>) {
  const [value, setValue] = useState(args.value);
  return <DecimalInput {...args} value={value} onChange={setValue} />;
}

const meta = {
  title: 'Campos/DecimalInput',
  component: DecimalInput,
  args: { 'aria-label': 'Quantidade de exemplo', value: '2,5', onChange: noop, rule: amountRule('EUR'), 'data-testid': 'campo-decimal' },
  render: (args) => <DecimalControlado {...args} />,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Campo de montante sem rótulo, para usar dentro de outros campos. Bloqueia o formulário enquanto o texto não puder ser lido com exatidão e explica porquê. Para um campo com rótulo, use `MoneyField`.\n\n**Quando usar.** Um montante dentro de outro bloco (ex.: uma célula de tabela), onde o rótulo está fora do campo.\n\n**Quando não usar.** Um formulário com rótulo: use `MoneyField`.\n\n**Exemplo.**\n\n```tsx\n<DecimalInput aria-label=\"Valor\" rule={amountRule('EUR')} value={valor} onChange={setValor} />\n```",
      },
    },
  },
  argTypes: {
    value: { description: "Texto tal como foi escrito." },
    onChange: { description: "Recebe o novo texto." },
    rule: { description: "Regra de leitura do montante (ver `amountRule`)." },
    prefilled: { description: "Valor guardado de onde veio o texto (ver `readField`)." },
  },
} satisfies Meta<typeof DecimalInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Lido: Story = {};
export const Ilegivel: Story = { args: { value: 'x' } };
