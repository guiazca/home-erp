import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Checkbox } from '../index';

// Estado sintético: a caixa muda ao clicar, como num formulário real.
function CaixaControlada(args: ComponentProps<typeof Checkbox>) {
  const [checked, setChecked] = useState(args.checked);
  return <Checkbox {...args} checked={checked} onChange={setChecked} />;
}

const meta = {
  title: 'Forms/Checkbox',
  component: Checkbox,
  args: { label: 'Mostrar contas arquivadas', checked: false, onChange: () => {} },
  render: (args) => <CaixaControlada {...args} />,
} satisfies Meta<typeof Checkbox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desmarcada: Story = {};
export const Marcada: Story = { args: { checked: true } };
export const ComAjuda: Story = { args: { hint: 'Inclui contas sem movimentos recentes' } };
export const Desativada: Story = { args: { disabled: true } };
