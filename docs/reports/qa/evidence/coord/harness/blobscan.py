# Scans every blob that some branches would publish, intermediate versions included.
# usage (repository root): blobscan.py [ref to exclude ...]   default: --remotes=origin
# The user and e-mail searched for come from the local environment, never from this file.
import subprocess, re, os, sys, collections, getpass
def git_config(key): return subprocess.run(['git','config',key],capture_output=True,text=True).stdout.strip()
me_user, me_mail, me_name = getpass.getuser(), git_config('user.email'), git_config('user.name')
branches=['docs/qa-001-deep-audit','fix/sec-001-body-parser','fix/sec-001-throttle-persistence']
objs=subprocess.check_output(['git','rev-list','--objects',*branches,'--not',*(sys.argv[1:] or ['--remotes=origin'])]).decode().splitlines()
meta=subprocess.run(['git','cat-file','--batch-check=%(objectname) %(objecttype)'],input='\n'.join(o.split(' ')[0] for o in objs).encode(),capture_output=True).stdout.decode().splitlines()
names={o.split(' ')[0]:(o.split(' ',1)[1] if ' ' in o else '') for o in objs}
blobs=[m.split()[0] for m in meta if m.endswith(' blob')]
secrets=[]
for l in open('.env',encoding='utf-8'):
    m=re.match(r'^([A-Z_]*(SECRET|PASSWORD|TOKEN|KEY|DATABASE_URL)[A-Z_]*)=(.*)$',l.strip())
    if m and len(m.group(3).strip('"'))>=8: secrets.append(m.group(3).strip('"'))
fake_domains=re.compile(r'@(exemplo\.local|example\.(com|org|test|local)|test\.local|qa\.local|exemplo\.(pt|com)|[a-z0-9-]+\.(test|local|invalid|example)|anthropic\.com)$',re.I)
pats={
 'personal path or user name': re.compile(re.escape(me_user)+r'|/Users/[A-Za-z]',re.I),
 'owner e-mail or name': re.compile('|'.join(re.escape(v) for v in (me_mail, me_name) if len(v) >= 8) or '(?!)', re.I),
 'session cookie value': re.compile(r'(?:home_erp_session|sessionid|sid|session)=[A-Za-z0-9_\-%\.]{24,}'),
 'bearer or jwt': re.compile(r'Bearer\s+[A-Za-z0-9_\-\.]{24,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.'),
 'password hash': re.compile(r'\$(argon2id|argon2i|2[aby])\$[^\s"\']{20,}'),
 'private key': re.compile(r'BEGIN [A-Z ]*PRIVATE KEY'),
 'IBAN-like': re.compile(r'\bPT50[ ]?\d{4}[ ]?\d{4}[ ]?\d{11}[ ]?\d{2}\b'),
}
email=re.compile(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}')
hits=collections.defaultdict(set); domains=collections.Counter()
p=subprocess.Popen(['git','cat-file','--batch'],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
for b in blobs:
    p.stdin.write((b+'\n').encode()); p.stdin.flush()
    size=int(p.stdout.readline().split()[2]); data=p.stdout.read(size); p.stdout.read(1)
    text=data.decode('utf-8','replace'); n=names.get(b,'')
    if any(s.encode() in data for s in secrets): hits['REAL .env SECRET'].add(n)
    for k,r in pats.items():
        if r.search(text): hits[k].add(n)
    for e in email.findall(text):
        if not fake_domains.search(e): domains[e.split('@')[1].lower()]+=1; hits['e-mail outside fictitious domains'].add(n)
print(f'new blobs scanned: {len(blobs)} | .env secret values compared: {len(secrets)}')
for k in ['REAL .env SECRET',*pats,'e-mail outside fictitious domains']:
    v=sorted(hits.get(k,[])); print(f'{k}: {len(v)} file(s)'); [print('    '+x) for x in v[:12]]
print('non-fictitious-looking domains:', dict(domains.most_common(15)))
