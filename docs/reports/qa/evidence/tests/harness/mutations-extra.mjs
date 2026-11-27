// EXTRA mutations, added AFTER the fixed list ran, to test specific suspicions
// found while reading the tests. Reported separately from the fixed list.
const HITLESS = '__HIT__';
export default [
  {
    id: 'X01', area: 'concorrência (extra)', desc: 'sem FOR SHARE: arquivar conta/cartão deixa de esperar pelo movimento em curso', app: 'api',
    file: 'apps/api/src/ledger/ledger.service.ts',
    edits: [{ find: 'FOR SHARE`;', replace: `\`;\n    ${HITLESS};` }],
  },
];
