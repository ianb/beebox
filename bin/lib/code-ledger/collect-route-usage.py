"""Count successful requests per route pattern in the web server's logs.

Reads only; prints counts keyed by route patterns from the public code. Put a
line `PATS = [...]` (the `http:` surfaces of usage.json) before this file and
send both to the server's python3. A request that reaches a box without passing
the web server, such as a command an agent runs, is not in these logs.
"""
import re,glob,gzip,collections,json
def rx(p):
    out=[]
    for s in p.replace('${SESSION_MEDIA_ROUTE}','session-media').strip('/').split('/'):
        out.append('.+' if s=='*' or s.startswith('$') else '[^/]+' if s.startswith(':') else re.escape(s))
    return re.compile('/'.join(out)+'/?$')
R=sorted(((p,rx(p)) for p in PATS if p!='/'),key=lambda x:(x[0].count(':')+5*x[0].count('*'),-len(x[0])))
c=collections.Counter();un=collections.Counter()
KNOWN={w for p in PATS for w in p.split('/') if re.fullmatch('[a-z-]+',w)}
for f in glob.glob('/var/log/nginx/access.log*'):
    for line in (gzip.open if f.endswith('.gz') else open)(f,'rt',errors='replace'):
        m=re.search(r'"(?:GET|POST|PUT|DELETE|PATCH|HEAD) (\S+) [^"]*" (\d{3})',line)
        if not m or m.group(2)[0] in '45' : continue
        u=m.group(1).split('?')[0].strip('/')
        if '/trpc' in u: continue
        cands=[u]+([u.split('/',1)[1]] if '/' in u else [])
        for p,r in R:
            if any(r.match(x) for x in cands): c[p]+=1;break
        else:
            if '/api/' in '/'+u: 
                t=('/'+u).split('/api/',1)[1].split('/'); un['/'.join(x if x in KNOWN else '?' for x in t[:3])]+=1
print(json.dumps({'routes':{p:c[p] for p in PATS},'unmatched':un.most_common(20)}))

