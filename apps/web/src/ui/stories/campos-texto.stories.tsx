import type { Meta, StoryObj } from '@storybook/react-vite';
import { TextField, useFieldIds } from '../index';

// Dados sintéticos: nomes e contas de exemplo, nunca dados reais.
const noop = () => {};

// Campo feito à mão com o hook: a ajuda fica ligada ao controlo da mesma forma que no TextField.
function CampoEmBruto({ hint }: { hint: string }) {
  const { id, hintId } = useFieldIds(hint);
  return (
    <div className="field">
      <label htmlFor={id}>Montante de exemplo</label>
      <input id={id} aria-describedby={hintId} defaultValue="0,00" />
      <span id={hintId} className="small muted">
        {hint}
      </span>
    </div>
  );
}

const meta = {
  title: 'Forms/TextField',
  component: TextField,
  args: { label: 'Nome da conta', value: 'Conta exemplo', onChange: noop },
} satisfies Meta<typeof TextField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = { args: { value: '' } };
export const ComAjuda: Story = { args: { hint: 'Como aparece nas listas' } };
export const Desativado: Story = { args: { disabled: true } };
export const EmBruto: Story = { render: () => <CampoEmBruto hint="Campo sem TextField, com useFieldIds" /> };
