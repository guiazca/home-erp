# Totals of the seeded reconciliation runs (exact integer micro units).
import json
def micro(s):
    neg = s.startswith('-'); u, _, f = s.lstrip('-').partition('.')
    v = int(u) * 1000000 + int((f + '000000')[:6]); return -v if neg else v
def fmt(v): return f"{'-' if v < 0 else ''}{abs(v)//1000000}.{abs(v)%1000000:06d}"
for seed in (20261126, 424242):
    d = json.load(open(f'evidence/s4-random-seed{seed}.json'))
    for label, sel in (('all', d), ('clean/file', [r for r in d if r['mode']=='clean' and r['order']=='file']), ('clean/reverse', [r for r in d if r['order']=='reverse']), ('shifting', [r for r in d if r['mode']=='shifting'])):
        s = lambda k: sum(r[k] for r in sel)
        print(seed, label, 'files', len(sel), {k: s(k) for k in ['physical','header','previewRecords','unaccountedPhysical','wrongLineNumbers','selected','imported','skippedWithoutReason','rejectedWithError','notSelected','errorLines','previewEquation','fieldMismatch']},
          'counterMismatchFiles', sum(1 for r in sel if not (r['batchImportedCounter']==r['imported']==r['apiImported']==r['dbImportedFlags'] and r['batchTotal']==r['previewRecords'])))
        for cur in ('EUR','BRL'):
            sub = [r for r in sel if r['currency']==cur]
            print('    ', cur, 'selected', fmt(sum(micro(r['selectedSum']) for r in sub)), 'ledger', fmt(sum(micro(r['ledgerSum']) for r in sub)), 'selected-ledger', fmt(sum(micro(r['difference']) for r in sub)))
