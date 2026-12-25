/**
 * The order in which categorisation rules are tried. Rules with the same priority are applied
 * by creation and then by id, so the outcome never depends on the database's arbitrary order
 * (senior review, 01b FIN-45). Every reader of the rules uses this constant.
 */
export const RULE_ORDER = [{ priority: 'asc' as const }, { createdAt: 'asc' as const }, { id: 'asc' as const }];
