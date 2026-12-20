import { useState, type ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button, ConfirmDialog } from '../../index';

// O diálogo abre-se ao montar (showModal), por isso nas histórias só existe depois de clicar:
// assim a página de documentação não fica coberta por um fundo modal.
// Escape e «Voltar» fecham-no; a confirmação também, para mostrar o fluxo completo.
const noop = () => {};

function ConfirmDemo(props: ComponentProps<typeof ConfirmDialog>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Abrir diálogo
      </Button>
      {open && (
        <ConfirmDialog
          {...props}
          onCancel={() => setOpen(false)}
          onConfirm={(reason) => {
            props.onConfirm(reason);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

const meta = {
  title: 'Padrões/ConfirmDialog',
  component: ConfirmDialog,
  render: (args) => <ConfirmDemo {...args} />,
  args: {
    title: 'Confirmar ação de exemplo?',
    confirmLabel: 'Confirmar',
    onConfirm: noop,
    onCancel: noop,
    children: 'Esta ação altera um registo de exemplo.',
    'data-testid': 'dialogo-confirmacao',
  },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Confirmação modal no `<dialog>` nativo: o foco fica preso e Escape cancela. Com `reasonLabel`, o utilizador tem de escrever o motivo antes de confirmar. Com `busy`, a confirmação fica bloqueada.\n\n**Quando usar.** Uma ação irreversível ou com consequências: anular, apagar, confirmar um pagamento.\n\n**Quando não usar.** Um formulário: use `FormCard`.\n\n**Exemplo.**\n\n```tsx\n<ConfirmDialog title=\"Anular conta?\" confirmLabel=\"Anular\" danger reasonLabel=\"Motivo\" onConfirm={(motivo) => anular(motivo)} onCancel={fechar} />\n```\n\nNas histórias, o botão «Abrir diálogo» mostra o componente.",
      },
    },
  },
  argTypes: {
    title: { description: "Título da pergunta." },
    children: { description: "Texto explicativo, opcional." },
    confirmLabel: { description: "Texto do botão de confirmar." },
    danger: { description: "Botão vermelho, para ações destrutivas." },
    busy: { description: "Enquanto `true`, bloqueia a confirmação e Escape." },
    reasonLabel: { description: "Se definido, exige um motivo com pelo menos 3 caracteres." },
    onConfirm: { description: "Recebe o motivo já sem espaços nas pontas." },
    onCancel: { description: "Chamada ao cancelar, com Escape ou «Voltar»." },
  },
} satisfies Meta<typeof ConfirmDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Normal: Story = {};
export const Perigosa: Story = { args: { danger: true, confirmLabel: 'Anular', reasonLabel: 'Motivo' } };
export const AConfirmar: Story = { args: { busy: true, danger: true, confirmLabel: 'Anular', reasonLabel: 'Motivo' } };
