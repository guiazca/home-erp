# Lists every POST/PUT/PATCH/DELETE call in the web app with the useMutation it belongs to, and whether any control uses that mutation's isPending.
import re, sys, pathlib
root = pathlib.Path(sys.argv[1])
for f in sorted(root.rglob('*.tsx')):
    if '.test.' in f.name: continue
    src = f.read_text()
    lines = src.split('\n')
    for i, l in enumerate(lines):
        if re.search(r'api\.(post|put|patch|delete|del)\b', l):
            # nearest enclosing "const X = useMutation" above
            name = None
            for j in range(i, max(-1, i-60), -1):
                m = re.search(r'const (\w+) = useMutation', lines[j])
                if m: name = m.group(1); break
                if re.search(r'^(export )?(default )?function ', lines[j]) and j != i: break
            guarded = bool(name and re.search(r'\b%s\.isPending|\bisPending' % name, src) and re.search(r'%s\.isPending' % name, src))
            print(f'{f.relative_to(root)}:{i+1}\t{name}\t{"isPending-used" if guarded else "NO-isPending-ref"}\t{l.strip()[:110]}')
