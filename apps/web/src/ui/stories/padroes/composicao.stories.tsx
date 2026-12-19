import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ConfirmDialog, FormCard, MoneyField, SelectField, TextField } from '../../index';

// Dados sintéticos: nomes e valores de exemplo.
function NovaContaExemplo() {
  const [nome, setNome] = useState('Conta exemplo');
  const [tipo, setTipo] = useState('corrente');
  const [saldo, setSaldo] = useState('1.234,50');
  const [aConfirmar, setAConfirmar] = useState(false);
  const [aGuardar, setAGuardar] = useState(false);

  // Simula o envio: o botão fica em espera durante um momento e depois termina.
  useEffect(() => {
    if (!aGuardar) return;
    const timer = window.setTimeout(() => setAGuardar(false), 1500);
    return () => window.clearTimeout(timer);
  }, [aGuardar]);

  return (
    <>
      <FormCard
        title="Nova conta de exemplo"
        hint="Os dados são fictícios. Ao continuar, pede-se confirmação antes de guardar."
        submitLabel="Continuar"
        pending={aGuardar}
        onSubmit={() => setAConfirmar(true)}
        onCancel={() => setNome('Conta exemplo')}
      >
        <TextField label="Nome" hint="Como aparece nas listas" value={nome} onChange={setNome} />
        <SelectField label="Tipo" value={tipo} onChange={setTipo}>
          <option value="corrente">Corrente</option>
          <option value="poupanca">Poupança</option>
        </SelectField>
        <MoneyField label="Saldo inicial" currency="EUR" signed value={saldo} onChange={setSaldo} hint="Use vírgula para os cêntimos." />
      </FormCard>
      {aConfirmar && (
        <ConfirmDialog
          title="Criar esta conta?"
          confirmLabel="Criar"
          onConfirm={() => {
            setAConfirmar(false);
            setAGuardar(true);
          }}
          onCancel={() => setAConfirmar(false)}
        >
          {`«${nome}», do tipo ${tipo}, com saldo inicial de ${saldo} €.`}
        </ConfirmDialog>
      )}
    </>
  );
}

const meta = {
  title: 'Padrões/Composição',
  component: NovaContaExemplo,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Exemplo de ecrã real: um `FormCard` com `TextField`, `SelectField` e `MoneyField`, que pede confirmação com `ConfirmDialog` antes de guardar. Mostra como as peças se juntam. Ver as páginas de cada componente para as regras de uso.',
      },
    },
  },
} satisfies Meta<typeof NovaContaExemplo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NovaConta: Story = {};
