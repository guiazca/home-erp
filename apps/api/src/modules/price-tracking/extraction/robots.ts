type Rule = { allow: boolean; path: string };
type Group = { agents: string[]; rules: Rule[] };

function parseGroups(robotsTxt: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  let readingAgents = false;

  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    const sep = line.indexOf(':');
    if (sep === -1) continue;
    const key = line.slice(0, sep).trim().toLowerCase();
    const value = line.slice(sep + 1).trim();

    if (key === 'user-agent') {
      if (!current || !readingAgents) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      readingAgents = true;
    } else if ((key === 'allow' || key === 'disallow') && current) {
      current.rules.push({ allow: key === 'allow', path: value });
      readingAgents = false;
    }
  }
  return groups;
}

/**
 * Applies robots.txt the way crawlers do for one product token: a group naming our
 * token wins over the wildcard group, and the longest matching rule decides, with
 * Allow winning ties. Path wildcards are not supported; a rule that needs them is
 * treated as a plain prefix, which is the stricter reading.
 */
export function isPathAllowed(robotsTxt: string, userAgent: string, path: string): boolean {
  const ua = userAgent.toLowerCase();
  const groups = parseGroups(robotsTxt);

  const specific = groups.filter((g) => g.agents.some((a) => a !== '*' && a !== '' && ua.includes(a)));
  const selected = specific.length > 0 ? specific : groups.filter((g) => g.agents.includes('*'));
  if (selected.length === 0) return true;

  let best: Rule | null = null;
  for (const group of selected) {
    for (const rule of group.rules) {
      if (rule.path === '' || !path.startsWith(rule.path)) continue;
      if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) {
        best = rule;
      }
    }
  }
  return best ? best.allow : true;
}
