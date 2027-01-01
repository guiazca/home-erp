import '../../i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { Me } from '../../lib/api';
import { ProfilePage, type MenuChoice } from './ProfilePage';
import { queryKeys } from '../../lib/query-keys';

// Dados sintéticos: pessoa de exemplo, nunca dados reais. A página lê o perfil e as sessões
// da cache do TanStack Query, por isso a história preenche essa cache e não chama a API.
const ME: Me = {
  user: { id: 'u-exemplo', email: 'perfil.exemplo@exemplo.local', displayName: 'Pessoa de exemplo' },
  household: { id: 'h-exemplo', name: 'Casa de exemplo', baseCurrency: 'EUR', timezone: 'Europe/Lisbon', locale: 'pt-PT' },
  role: 'OWNER',
  language: 'pt-PT',
};

const MENU: MenuChoice[] = [
  { id: 'transactions', label: 'Transações' },
  { id: 'cards', label: 'Cartões de crédito' },
  { id: 'budget', label: 'Orçamento' },
];

const START_PAGES = ['/', '/financeiro', '/transacoes', '/orcamento', '/calendario'];

/** Cache preenchida antes de a página montar: perfil, sessões vazias e sem chamadas de rede. */
function seededClient(hiddenModules: string[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(queryKeys.profile.all, {
    user: { email: ME.user.email, displayName: ME.user.displayName },
    preferences: { country: 'PT', language: 'pt-PT', currency: 'EUR', timezone: 'Europe/Lisbon', startPage: '/', hiddenModules },
    hasAvatar: false,
    startPages: START_PAGES,
  });
  client.setQueryData(queryKeys.auth.sessions(), []);
  return client;
}

function ProfileDemo({ hiddenModules }: { hiddenModules: string[] }) {
  const client = seededClient(hiddenModules);
  const router = createMemoryRouter([{ path: '*', element: <ProfilePage me={ME} menuModules={MENU} /> }], {
    initialEntries: ['/perfil'],
  });
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

const meta = {
  title: 'Padrões/Página de perfil',
  component: ProfilePage,
  args: { me: ME, menuModules: MENU },
  tags: ['autodocs'],
  render: () => <ProfileDemo hiddenModules={[]} />,
  parameters: {
    docs: {
      description: {
        component:
          'Perfil da pessoa: nome, preferências, módulos do menu, palavra-passe e sessões. Usa as cores e tokens globais, por isso trocar de tema afeta a página toda.\n\n**Quando usar.** Ver o ecrã completo de preferências com dados de exemplo.\n\n**Quando não usar.** Para testar um campo isolado, use a história desse campo.',
      },
    },
  },
} satisfies Meta<typeof ProfilePage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Predefinido: Story = {};

export const ComModulosOcultos: Story = {
  render: () => <ProfileDemo hiddenModules={['cards']} />,
};
