import { canWrite } from '../auth/access-roles';
// The registry is shared with the web app (packages/module-registry): one list decides both.
import startPageRegistry from '@home-erp/module-registry/start-pages.json';

/**
 * Páginas que o utilizador pode escolher como primeira tela. Uma preferência nunca
 * concede acesso: o servidor só aceita as páginas que o papel do utilizador pode abrir
 * (`access: 'write'` exige escrita). A interface só as mostra.
 */
export const START_PAGE_REGISTRY = startPageRegistry as ReadonlyArray<{
  path: string;
  access: 'read' | 'write';
}>;

export type StartPagePath = (typeof START_PAGE_REGISTRY)[number]['path'];

export const START_PAGES: StartPagePath[] = START_PAGE_REGISTRY.map((p) => p.path);

/** Páginas que um papel pode escolher. Papel ausente ou desconhecido vê só as de leitura. */
export function startPagesFor(role: string | null) {
  const writer = role !== null && canWrite(role);
  return START_PAGE_REGISTRY.filter((p) => p.access === 'read' || writer);
}
