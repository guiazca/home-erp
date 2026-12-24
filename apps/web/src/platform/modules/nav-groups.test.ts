import { describe, expect, it } from 'vitest';
import { navGroupsFor } from './nav-groups';

const t = (key: string) => `[${key}]`;
const titles = (groups: ReturnType<typeof navGroupsFor>) => groups.map((g) => g.title);
const labels = (groups: ReturnType<typeof navGroupsFor>, title: string) =>
  groups.find((g) => g.title === title)?.links.map((l) => l.label) ?? [];

describe('navGroupsFor', () => {
  const admin = { readOnly: false, instanceAdmin: true };

  it('builds the groups in the registered order, with translated titles and labels', () => {
    const groups = navGroupsFor(admin, {}, t);
    expect(titles(groups)).toEqual([
      '[nav.groups.today]',
      '[nav.groups.money]',
      '[nav.groups.commitments]',
      '[nav.groups.analysis]',
      '[nav.groups.home]',
    ]);
    expect(labels(groups, '[nav.groups.money]')).toEqual([
      '[nav.links.accounts]',
      '[nav.links.cards]',
      '[nav.links.benefitCards]',
      '[nav.links.investments]',
    ]);
  });

  it('points each link at its module path', () => {
    const links = navGroupsFor(admin, {}, t).flatMap((g) => g.links);
    expect(links.find((l) => l.label === '[nav.links.profile]')?.to).toBe('/perfil');
  });

  it('attaches the badge given for a module id and leaves the rest without one', () => {
    const badge = 'BADGE';
    const links = navGroupsFor(admin, { attention: badge }, t).flatMap((g) => g.links);
    expect(links.find((l) => l.to === '/atencao')?.badge).toBe(badge);
    expect(links.find((l) => l.to === '/perfil')?.badge).toBeUndefined();
  });

  it('hides the settings link and the write-only import link from users who may not see them', () => {
    const links = navGroupsFor({ readOnly: true, instanceAdmin: false }, {}, t).flatMap((g) => g.links);
    expect(links.map((l) => l.to)).not.toContain('/configuracoes');
    expect(links.map((l) => l.to)).not.toContain('/importar');
    expect(links.map((l) => l.to)).toContain('/transacoes');
  });

  it('keeps a group while it still has a visible module, and omits the settings link for non-admins', () => {
    const groups = navGroupsFor({ readOnly: true, instanceAdmin: false }, {}, t);
    expect(titles(groups)).toContain('[nav.groups.home]');
    const nonAdmin = navGroupsFor({ readOnly: false, instanceAdmin: false }, {}, t);
    expect(nonAdmin.flatMap((g) => g.links).map((l) => l.to)).not.toContain('/configuracoes');
  });
});
