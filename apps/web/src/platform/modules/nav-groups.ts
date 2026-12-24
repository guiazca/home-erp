import type { ReactNode } from 'react';
import type { NavGroup } from '../../ui/NavMenu';
import { NAV_GROUP_ORDER, visibleModules, type NavViewer } from './navigation';

/**
 * Grupos do menu principal, a partir do registo de módulos. Grupos sem módulos visíveis
 * desaparecem. `badges` põe um indicador ao lado de um módulo, pelo id do registo.
 */
export function navGroupsFor(viewer: NavViewer, badges: Partial<Record<string, ReactNode>>, t: (key: string) => string): NavGroup[] {
  const visible = visibleModules(viewer);
  return NAV_GROUP_ORDER.map((group) => ({
    title: t(`nav.groups.${group}`),
    links: visible.filter((m) => m.group === group).map((m) => ({ to: m.path, label: t(m.labelKey), badge: badges[m.id] })),
  })).filter((group) => group.links.length > 0);
}
