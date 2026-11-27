import json,re,os,collections
base='<home>/.claude/projects/<project>/60336bf6-1bf6-420e-b302-2b725533ede2/subagents/agent-a75733f3222c07fb5.jsonl'
last=None
for line in open(base):
    r=json.loads(line)
    if r.get('type')=='assistant':
        for b in (r.get('message') or {}).get('content') or []:
            if isinstance(b,dict) and b.get('type')=='text' and '<<<MATRIZ>>>' in b['text']: last=b['text']
assert last and '<<<END>>>' in last
marks=['MATRIZ','CENARIOS','LIMITACOES','ACESSIBILIDADE','COMPATIBILIDADE','END']
files={'MATRIZ':'matriz-de-cobertura.md','CENARIOS':'catalogo-de-cenarios.md','LIMITACOES':'limitacoes.md','ACESSIBILIDADE':'acessibilidade.md','COMPATIBILIDADE':'compatibilidade.md'}
parts={}
for a,b in zip(marks,marks[1:]):
    i=last.index(f'<<<{a}>>>')+len(a)+6; j=last.index(f'<<<{b}>>>')
    parts[a]=last[i:j].strip()+'\n'
for k,v in parts.items():
    note='\n> Redigido por um agente que **não participou** na auditoria, a partir do mandato e dos relatórios originais; a coordenação conferiu contagens e caminhos.\n'
    first,rest=v.split('\n',1)
    open('docs/reports/qa/'+files[k],'w').write(first+'\n'+note+rest)
# 1. recount the coverage matrix against its own summary table
m=parts['MATRIZ']
status=['PASSOU','FALHOU','PARCIAL','NÃO TESTADO','BLOQUEADO']
counted={}; sec=None
for l in m.split('\n'):
    h=re.match(r'## Secção (\d+)',l)
    if h: sec=int(h.group(1)); counted[sec]=collections.Counter(); continue
    if l.startswith('## '): sec=None
    if sec and l.startswith('|'):
        c=[x.strip() for x in l.strip('|').split('|')]
        if len(c)>=3 and c[1] in status: counted[sec][c[1]]+=1
        elif len(c)>=3 and c[1] not in ('Estado','---'): print('  row with unknown status:',sec,c[:2])
summary={}
for l in m.split('\n'):
    c=[x.strip() for x in l.strip('|').split('|')]
    mm=re.match(r'^(\d+) ',c[0]) if l.startswith('|') else None
    if mm and len(c)==7: summary[int(mm.group(1))]=[int(x) for x in c[1:7]]
bad=0; tot=[0]*6
for s,cnt in sorted(counted.items()):
    mine=[cnt[x] for x in status]+[sum(cnt.values())]
    tot=[a+b for a,b in zip(tot,mine)]
    if summary.get(s)!=mine: bad+=1; print('  section',s,'table says',summary.get(s),'rows give',mine)
print('sections:',len(counted),'mismatching:',bad,'totals from rows:',tot)
# 2. every evidence path cited in the scenario catalogue must exist
cited=set()
for tok in re.findall(r'`([^`]+)`',parts['CENARIOS']):
    for t in tok.split(', '):
        if re.search(r'\.(mjs|json|jsonl|txt|md|sh|cjs|diff)$',t) or t.endswith('/'): cited.add(t)
prev=None; missing=[]
for l in parts['CENARIOS'].split('\n'):
    prevdir=None
    for t in re.findall(r'`([^`]+)`',l):
        if '/' in t: prevdir=os.path.dirname(t.rstrip('/'))
        if not re.search(r'\.(mjs|json|jsonl|txt|md|sh|cjs|diff)$',t) and not t.endswith('/'): continue
        cands=[t] if '/' in t else [f'{prevdir}/{t}' if prevdir else t]
        if not any(os.path.exists(os.path.join('docs/reports/qa/evidence',c)) or os.path.exists(c) for c in cands):
            missing.append((t,prevdir))
print('paths cited:',len(cited),'not found:',len(missing))
for x in missing[:25]: print('  ',x)
