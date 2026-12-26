import { canWrite } from '../auth/access-roles';

/**
 * Páginas que o utilizador pode escolher como primeira tela. Uma preferência nunca
 * concede acesso: o servidor só aceita as páginas que o papel do utilizador pode abrir
 * (`access: 'write'` exige escrita). A interface só as mostra.
 */
export const START_PAGE_REGISTRY = [
  // The home screen, where the person picks an application. It is the default.
  { path: '/', access: 'read' },
  { path: '/financeiro', access: 'read' },
  { path: '/atencao', access: 'read' },
  { path: '/calendario', access: 'read' },
  { path: '/transacoes', access: 'read' },
  { path: '/contas', access: 'read' },
  { path: '/beneficios', access: 'read' },
  { path: '/orcamento', access: 'read' },
  { path: '/relatorio', access: 'read' },
  { path: '/contratos', access: 'read' },
  { path: '/importar', access: 'write' },
  { path: '/acompanhamento-precos', access: 'read' },
] as const satisfies ReadonlyArray<{ path: string; access: 'read' | 'write' }>;

export type StartPagePath = (typeof START_PAGE_REGISTRY)[number]['path'];

export const START_PAGES: StartPagePath[] = START_PAGE_REGISTRY.map((p) => p.path);

/** Páginas que um papel pode escolher. Papel ausente ou desconhecido vê só as de leitura. */
export function startPagesFor(role: string | null) {
  const writer = role !== null && canWrite(role);
  return START_PAGE_REGISTRY.filter((p) => p.access === 'read' || writer);
}
