import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Checkbox } from '../../index';

// Estado sintético: a caixa muda ao clicar, como num formulário real.
function CaixaControlada(args: ComponentProps<typeof Checkbox>) {
  const [checked, setChecked] = useState(args.checked);
  return <Checkbox {...args} checked={checked} onChange={setChecked} />;
}

const meta = {
  title: 'Campos/Checkbox',
  component: Checkbox,
  args: { label: 'Mostrar contas arquivadas', checked: false, onChange: () => {}, 'data-testid': 'caixa-arquivadas' },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Escolha sim ou não. O rótulo é o texto que o utilizador lê e fica ao lado da caixa.\n\n**Quando usar.** Uma opção ligada ou desligada, sem mais de duas escolhas.\n\n**Quando não usar.** Escolha entre várias opções: use `SelectField`.\n\n**Exemplo.**\n\n```tsx\n<Checkbox label=\"Mostrar contas arquivadas\" checked={mostrar} onChange={setMostrar} />\n```",
      },
    },
  },
  render: (args) => <CaixaControlada {...args} />,
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desmarcada: Story = {};
export const Marcada: Story = { args: { checked: true } };
export const ComAjuda: Story = { args: { hint: 'Inclui contas sem movimentos recentes' } };
export const Desativada: Story = { args: { disabled: true } };
