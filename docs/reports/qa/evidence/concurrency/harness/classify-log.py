# Classifies every 5xx in an API log. usage: python3 -I classify-log.py <log> [<log>...]
import sys, re, json, collections
for path in sys.argv[1:]:
    c = collections.Counter(); status = collections.Counter(); total = 0
    for l in open(path, errors='replace'):
        m = re.search(r'\{"msg":"(request|unhandled_error)".*\}', l)
        if not m: continue
        try: j = json.loads(m.group(0))
        except Exception: continue
        if j['msg'] == 'request': total += 1; status[j['status'] // 100] += 1; continue
        e = j['error']
        k = ('P2028 expired interactive transaction (>5 s)' if ('expired transaction' in e or 'old closed transaction' in e) else
             'P2028 unable to start transaction (maxWait 2 s)' if 'Unable to start a transaction' in e else
             'P2024 pool timeout' if 'Timed out fetching a new connection' in e else
             'deadlock 40P01' if re.search('deadlock|40P01', e) else
             'P2034 / serialisation' if re.search('P2034|serializ', e) else
             "database unreachable" if re.search("Can't reach database|P1001", e) else
             'connection closed by server' if re.search('closed the connection|terminating connection|P1017|57P01|Closed', e) else
             re.sub(r'\s+', ' ', e)[-120:])
        c[(j['method'], re.sub(r'[0-9a-f]{8}-[0-9a-f-]{27}', '{id}', j['path']), k)] += 1
    print(f'## {path.split("/")[-1]}: {total} requests, by class {dict(status)}')
    for k, v in c.most_common(): print(v, *k)
