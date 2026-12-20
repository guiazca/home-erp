import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DateField } from '../../index';

// Datas sintéticas: dia de exemplo, nunca datas reais.
const noop = () => {};

// Estado sintético: a data muda ao escrever, como num formulário real.
function DataControlada(args: ComponentProps<typeof DateField>) {
  const [value, setValue] = useState(args.value);
  return <DateField {...args} value={value} onChange={setValue} />;
}

const meta = {
  title: 'Campos/DateField',
  component: DateField,
  args: { label: 'Data de vencimento', value: '2026-01-15', onChange: noop, 'data-testid': 'campo-data' },
  render: (args) => <DataControlada {...args} />,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Data no selector nativo do navegador. O valor é o dia em ISO (AAAA-MM-DD), ou vazio quando está vazio ou incompleto.\n\n**Quando usar.** Uma data de calendário: vencimento, início, fim.\n\n**Quando não usar.** Datas com hora: a aplicação guarda só o dia.\n\n**Exemplo.**\n\n```tsx\n<DateField label=\"Data de vencimento\" value={data} onChange={setData} />\n```",
      },
    },
  },
} satisfies Meta<typeof DateField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Preenchida: Story = {};
export const Vazia: Story = { args: { value: '' } };
export const ComAjuda: Story = { args: { hint: 'Dia em que a fatura deve ser paga' } };
export const Desativada: Story = { args: { disabled: true } };
