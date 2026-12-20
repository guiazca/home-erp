import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MoneyField } from '../../index';

// Valores-limite da regra de montantes (ficha 02, secção 4): vazio, zero, sinal explícito e leitura ilegível.
// Dados sintéticos: montantes de exemplo.
const noop = () => {};

// Estado sintético: o montante muda ao escrever, como num formulário real.
function MontanteControlado(args: ComponentProps<typeof MoneyField>) {
  const [value, setValue] = useState(args.value);
  return <MoneyField {...args} value={value} onChange={setValue} />;
}

const meta = {
  title: 'Campos/MoneyField',
  component: MoneyField,
  args: { label: 'Montante de exemplo', currency: 'EUR', value: '', onChange: noop, hint: 'Em euros', 'data-testid': 'campo-montante' },
  render: (args) => <MontanteControlado {...args} />,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Campo de montante com rótulo. Lê o texto segundo a regra da moeda (separadores, sinal, casas decimais) e mostra o valor entendido quando há separadores de milhares. O valor fica como o utilizador o escreveu.\n\n**Quando usar.** Qualquer montante num formulário. O texto é lido segundo a moeda e o utilizador vê como o valor foi entendido.\n\n**Quando não usar.** Quantidades que não são dinheiro: use `TextField`.\n\n**Exemplo.**\n\n```tsx\n<MoneyField label=\"Valor\" currency=\"EUR\" value={valor} onChange={setValor} />\n```",
      },
    },
  },
  argTypes: {
    label: { description: "Rótulo visível, ligado ao campo." },
    hint: { description: "Texto de ajuda por baixo do campo." },
    value: { description: "Texto tal como foi escrito." },
    onChange: { description: "Recebe o novo texto." },
    currency: { description: "Código da moeda (ex.: `EUR`), que define a regra de leitura." },
    signed: { description: "Permite sinal negativo (movimentos)." },
    prefilled: { description: "Valor guardado de onde veio o texto (ver `readField`)." },
    placeholder: { description: "Texto de exemplo (omissão: `0,00`)." },
  },
} satisfies Meta<typeof MoneyField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = {};
export const Positivo: Story = { args: { value: '12,50' } };
export const Zero: Story = { args: { value: '0,00' } };
export const NegativoComSinal: Story = { args: { value: '-3,00', signed: true } };
export const IlegivelComMotivo: Story = { args: { value: '1.2.3' } };
