import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../../index';

const meta = {
  title: 'Primitivos/Button',
  component: Button,
  args: { children: 'Guardar', 'data-testid': 'acao-principal' },
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component: "Ação principal, secundária ou perigosa. Com `busy`, fica desativado e mostra o texto de espera. O `type` é `button` por omissão, para não submeter um formulário por engano.\n\n**Quando usar.** Ações explícitas: guardar, confirmar, cancelar. `variant=\"danger\"` para ações destrutivas e `secondary` para a alternativa.\n\n**Quando não usar.** Navegação: use um link (`NavLink`).\n\n**Exemplo.**\n\n```tsx\n<Button type=\"submit\" busy={pending}>Guardar</Button>\n<Button variant=\"secondary\" onClick={onCancel}>Cancelar</Button>\n```",
      },
    },
  },
  argTypes: {
    variant: { description: "Estilo: `primary` (omissão), `secondary` ou `danger`." },
    busy: { description: "Desativa o botão e mostra o texto de espera. Usar durante um envio." },
    busyLabel: { description: "Texto mostrado enquanto `busy` (omissão: «A guardar…»)." },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primario: Story = { args: { variant: 'primary' } };
export const Secundario: Story = { args: { variant: 'secondary', children: 'Cancelar' } };
export const Perigo: Story = { args: { variant: 'danger', children: 'Anular' } };
export const Ocupado: Story = { args: { busy: true, busyLabel: 'A guardar…' } };
export const Desativado: Story = { args: { disabled: true } };
