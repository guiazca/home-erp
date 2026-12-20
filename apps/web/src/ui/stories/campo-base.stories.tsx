import type { Meta, StoryObj } from '@storybook/react-vite';
import { Field } from '../index';

// Estrutura de campo sem controlo próprio: o chamador desenha o input e recebe o id e a ajuda ligados.
const meta = {
  title: 'Forms/Field',
  component: Field,
  args: {
    label: 'Campo de exemplo',
    children: (id: string, describedBy?: string) => <input id={id} aria-describedby={describedBy} defaultValue="Valor de exemplo" />,
  },
} satisfies Meta<typeof Field>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Simples: Story = {};
export const ComAjuda: Story = { args: { hint: 'Texto de ajuda ligado ao campo' } };
