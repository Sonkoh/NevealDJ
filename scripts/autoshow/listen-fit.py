"""python listen-fit.py <work folder> <src/auto/foresightWeights.ts or -> [seeds]: trains the networks of foresight.ts with real songs.
The future of each song is the teacher (ref.json of drops-ref.py). It is measured with songs it has not heard; versions of one song stay together."""
import os
os.environ['OPENBLAS_NUM_THREADS']='2'
import numpy as np,json,sys,re,base64,glob
from concurrent.futures import ProcessPoolExecutor
C,S,Q,N,H=39,12,25,16,24; DEC=2e-2 # few songs: strong decay
NEAR=3 # the last bars before the drop count more
I=C+Q; W=4+C+S+N*Q
here=sys.argv[1]
def fam(p):
    n=os.path.basename(p).lower(); n=re.sub(r'^\d+ - |^james hype - |\.\w+$','',n); return re.split(r' \(| \[| feat',n)[0].strip()
def load():
    inv=json.load(open(here+'/inv.json')); ref={r['i']:r for r in json.load(open(here+'/ref.json'))}; out=[]
    for k,s in enumerate(inv):
        f=f'{here}/rows.{k}.bin'
        if not os.path.exists(f) or s.get('exam'): continue # the songs of the exam are never used
        x=np.fromfile(f,np.float32).reshape(-1,W); t,b,first=x[:,0],x[:,1].astype(float),x[:,2].astype(float); n=len(x); club='/Music/' in s['path'] and not re.search(r'acoustic|Sellados|Llamado Final|Puertas Abiertas|Arrebatamiento',s['path'],re.I)
        yd=np.full(n,N); yl=np.full(n,N); md=np.ones(n,bool); ml=np.zeros(n,bool); hard=[]; lv=[]
        def mark(y,times):
            nxt=np.full(n,1e9)
            for T in sorted(times,reverse=True): nxt[t<T-.15]=np.interp(T,t,b)
            j=np.round((nxt-first)/4); ok=(nxt<1e8)&(j<N); y[ok]=np.maximum(0,j[ok]); return nxt
        nd=np.full(n,1e9)
        if club:
            r=ref[k]; soft=[e for q,e in zip(r['drops'],r['exact']) if q[0]<34 and q[1]>q[0]-2]; hard=[e for e in r['exact'] if e not in soft]
            for T in soft: md[t<T+1]=False
            # the bass came back, but it is not clear that it was a drop: nothing is learned from the bars before it, nor held against it
            maybe=[q[0]+.3 for q in r['weak'] if q[1]>=2.5 and q[2]>.6]
            L=np.array(r['L'])>.55; m=len(L); i=0; runs=[]
            while i<m:
                j=i
                while j<m and L[j]==L[i]: j+=1
                runs.append((L[i],i*.2,j*.2)); i=j
            lv=[a[2]-.5 for a,z in zip(runs,runs[1:]) if a[0] and a[2]-a[1]>8 and z[2]-z[1]>=5.5]
            nd=mark(yd,hard)
            for T in maybe:
                last=max([e for e in hard if e<T]+[-1]); md[(t>max(last+4,T-32))&(t<T+1)&(nd>np.interp(T,t,b))]=False
            mark(yl,lv); ml[:]=True
        out.append(dict(k=k,name=s['path'],club=club,syn=False,fam=fam(s['path']),x=x,t=t,b=b,first=first,yd=yd,yl=yl,md=md,ml=ml,hard=hard,lv=lv,nd=nd))
    for s in [q for p in glob.glob(here+'/syn.*.json') for q in json.load(open(p))]:
        x=np.fromfile(f"{here}/rows.{s['k']}.bin",np.float32).reshape(-1,W); t,b,first=x[:,0],x[:,1].astype(float),x[:,2].astype(float); n=len(x); yd=np.full(n,N); yl=np.full(n,N); club=s['genre'] not in('live','ambient')
        nd=np.full(n,1e9)
        for y,T in((yd,s['drops']),(yl,s['lv'])):
            nxt=np.full(n,1e9)
            for v in sorted(T,reverse=True): nxt[t<v-.15]=np.interp(v,t,b)
            j=np.round((nxt-first)/4); ok=(nxt<1e8)&(j<N); y[ok]=np.maximum(0,j[ok])
            if y is yd: nd=nxt
        out.append(dict(k=s['k'],name='synthetic '+s['genre'],club=club,syn=True,fam='syn%d'%s['k'],x=x,t=t,b=b,first=first,yd=yd,yl=yl,md=np.ones(n,bool),ml=np.ones(n,bool),hard=[d for d in s['drops'] if d>12],lv=s['lv'],nd=nd))
    return out
def forward(P,c,p):
    h=np.tanh((c@P['A'][:,:C].T+P['a'])[:,None]+p@P['A'][:,C:].T); return h,h@P['O'].T+P['o']
def soft(z): e=np.exp(z-z.max(1,keepdims=True)); return e/e.sum(1,keepdims=True)
def places(x):
    p=np.zeros((len(x),N+1,Q),np.float32); p[:,:N]=x[:,4+C+S:].reshape(-1,N,Q); p[:,N,Q-1]=1; return p
def train(D,seed,steps=5000):
    g=np.random.default_rng(seed); X=[];Yd=[];Yl=[];Md=[];Ml=[]
    for s in D:
        near=(s['yd']<N)|(s['yl']<N); ix=np.arange(len(s['x']))[g.integers(0,3)::3] if s['club'] and not s['syn'] else np.arange(len(s['x']))[g.integers(0,6)::6] if s['syn'] else np.arange(len(s['x']))[g.integers(0,12)::12]
        X.append(s['x'][ix]);Yd.append(s['yd'][ix]);Yl.append(s['yl'][ix]);Md.append(s['md'][ix]);Ml.append(s['ml'][ix])
    X=np.concatenate(X);Yd,Yl,Md,Ml=map(np.concatenate,(Yd,Yl,Md,Ml))
    c=X[:,4:4+C]; pl=places(X[::4]).reshape(-1,Q); mu=np.r_[c.mean(0),pl.mean(0)]; sd=np.r_[c.std(0),pl.std(0)]+.05
    P=dict(A=(g.normal(size=(H,I))/np.sqrt(I)).astype(np.float32),a=np.zeros(H,np.float32),O=(g.normal(size=(2,H))*.1).astype(np.float32),o=np.zeros(2,np.float32))
    m={k:0*v for k,v in P.items()}; v={k:0*x for k,x in P.items()}; av={k:x.copy() for k,x in P.items()}
    for it in range(1,steps+1):
        b=g.integers(0,len(X),256); cc=((c[b]-mu[:C])/sd[:C]).astype(np.float32); pp=((places(X[b])-mu[C:])/sd[C:]).astype(np.float32)
        cc=cc+g.normal(size=cc.shape).astype(np.float32)*.15; cc*=g.random(cc.shape)>.12
        h,z=forward(P,cc,pp); R=np.zeros_like(z)
        for q,(Y,M) in enumerate(((Yd,Md),(Yl,Ml))):
            pr=soft(z[:,:,q]); t=np.zeros_like(pr); t[np.arange(len(b)),Y[b]]=1; R[:,:,q]=(pr-t)*(M[b]*np.where(Y[b]<4,NEAR,np.where(Y[b]<N,(NEAR+1)/2,1)))[:,None]/len(b)
        G={'O':np.einsum('bjq,bjh->qh',R,h),'o':R.sum((0,1))}; dh=(R@P['O'])*(1-h*h)
        G['A']=np.c_[dh.sum(1).T@cc,np.einsum('bjh,bjk->hk',dh,pp)]+DEC*P['A']; G['a']=dh.sum((0,1)); G['O']=G['O']+1e-3*P['O']
        lr=.004*min(1,it/200)*(.5+.5*np.cos(np.pi*it/steps))+1e-5
        for k in P:
            m[k]=.9*m[k]+.1*G[k]; v[k]=.999*v[k]+.001*G[k]**2; P[k]=(P[k]-lr*(m[k]/(1-.9**it))/(np.sqrt(v[k]/(1-.999**it))+1e-8)).astype(np.float32); av[k]=.997*av[k]+.003*P[k]
    return av,mu.astype(np.float32),sd.astype(np.float32)
def predict(M,x):
    P,mu,sd=M; z=forward(P,(x[:,4:4+C]-mu[:C])/sd[:C],(places(x)-mu[C:])/sd[C:])[1]; return soft(z[:,:,0]),soft(z[:,:,1])
def carry(s,pd,keep):
    """what it believed a moment ago still counts: the certainty of each line is averaged in time"""
    out=np.empty_like(pd); q=None; f0=0
    for i in range(len(pd)):
        z=np.log(pd[i]+1e-4)
        if q is not None:
            k=int(round((s['first'][i]-f0)/4)); w=np.full(N+1,np.nan); w[N]=q[N]
            for j in range(N):
                if 0<=j+k<N: w[j]=q[j+k]
            w=np.where(np.isnan(w),z,w); z=keep*w+(1-keep)*z
        q=z; f0=s['first'][i]; e=np.exp(z-z.max()); out[i]=e/e.sum()
    return out
def score(D,pred,tag):
    A={b:[] for b in(32,16,8,4,2)}; Z={b:[] for b in A}; false=0; hrs=0; con={i:[] for i in range(5)}; lvh=[]
    for s in D:
        pd,pl=pred[s['k']]; lines=s['first'][:,None]+4*np.arange(N); d=lines-s['b'][:,None]; hrs+=s['t'][-1]/3600
        soon=(pd[:,:N]*(d<8.5)).sum(1); on=soon>.5; real=(s['nd']-s['b']<12); i=0; ok=s['md']
        while i<len(on):
            if on[i] and ok[i]:
                j=i
                while j<len(on) and (on[j:j+15].any()): j+=1
                if not real[i:j+1].any(): false+=1
                i=j
            i+=1
        for T in s['hard']:
            B=np.interp(T,s['t'],s['b'])
            for q in A:
                i=np.searchsorted(s['b'],B-q)
                if i>=len(pd) or i<50: continue
                j=pd[i,:N].argmax(); A[q].append(abs(lines[i][j]-B)<1.1 and pd[i,N]<.6); Z[q].append(pd[i,max(0,j-0)])
        for T in s['lv']:
            B=np.interp(T,s['t'],s['b']); i=np.searchsorted(s['b'],B-8)
            if 50<i<len(pl): j=pl[i].argmax(); lvh.append(j<N and abs(lines[i][min(j,N-1)]-B)<2.1)
    print(tag,'songs',len(D),'drops',len(A[8]),'| right line this many beats before:',{q:f'{100*np.mean(a):.0f}%' for q,a in A.items()} if A[8] else '','| false alarms per hour %.1f'%(false/hrs),'| bass leaving, 8 beats before %.0f%%'%(100*np.mean(lvh)) if lvh else '',flush=True)
def job(a):
    f,F,seeds,steps=a; D=load(); tr=[s for i,s in enumerate(D) if F[i]!=f]; te=[s for i,s in enumerate(D) if F[i]==f]; out={}
    Ms=[train(tr,q,steps) for q in range(seeds)]
    for s in te:
        r=[predict(M,s['x']) for M in Ms]; out[s['k']]=tuple(np.mean([q[i] for q in r],0).astype(np.float32) for i in(0,1))
    return out
def style(D):
    X=np.concatenate([s['x'][60::25,4+C:4+C+S] for s in D]); y=np.concatenate([np.full(len(s['x'][60::25]),float(s['club'])) for s in D]); g=np.concatenate([np.full(len(s['x'][60::25]),i) for i,s in enumerate(D)])
    def fit(X,y):
        m,s=X.mean(0),X.std(0)+.05; Z=np.c_[(X-m)/s,np.ones(len(X))]; w=np.zeros(S+1); k=np.where(y>0,.5/y.mean(),.5/(1-y.mean()))
        for _ in range(1500): p=1/(1+np.exp(-Z@w)); w-=1.*(Z.T@((p-y)*k)/len(Z)+.01*np.r_[w[:-1],0])
        return m,s,w
    pr=lambda M,X:1/(1+np.exp(-np.c_[(X-M[0])/M[1],np.ones(len(X))]@M[2]))
    fams=sorted({s['fam'] for s in D}); q=np.random.default_rng(3).permutation(len(fams)); fo={f:q[i]%5 for i,f in enumerate(fams)}; F=np.array([fo[D[i]['fam']] for i in g]); P=np.zeros(len(y))
    for f in range(5): P[F==f]=pr(fit(X[F!=f],y[F!=f]),X[F==f])
    song=np.array([P[g==i].mean() for i in range(len(D))]); ys=np.array([s['club'] for s in D]); re_=np.array([not s['syn'] for s in D]); rr=re_[g]
    kinds={}
    for i,s in enumerate(D):
        if s['syn']: kinds.setdefault(s['name'],[]).append((song[i]>.5)==s['club'])
    print('  synthetic',{a:round(float(np.mean(b)),2) for a,b in kinds.items()}); y,P,D,song,ys,Fy=y[rr],P[rr],[d for d in D if not d['syn']],song[re_],ys[re_],y
    print('kind of music, unseen songs: right %.0f%% of the time, %.0f%% of the songs'%(100*((P>.5)==(y>0)).mean(),100*((song>.5)==ys).mean())); print('  confused:',[(os.path.basename(D[i]['name'])[:40],round(float(song[i]),2)) for i in np.where((song>.5)!=ys)[0]])
    return fit(X,Fy)
if __name__=='__main__':
    D=load(); seeds=int(sys.argv[3]) if len(sys.argv)>3 else 1; steps=int(sys.argv[4]) if len(sys.argv)>4 else 4000
    st=style(D); fams=sorted({s['fam'] for s in D}); q=np.random.default_rng(1).permutation(len(fams)); fo={f:q[i]%5 for i,f in enumerate(fams)}; F=[fo[s['fam']] for s in D]; pred={}
    with ProcessPoolExecutor(5) as ex:
        for r in ex.map(job,[(f,F,seeds,steps) for f in range(5)]): pred.update(r)
    R=[s for s in D if not s['syn']]
    score([s for s in R if s['club']],pred,'CLUB, unseen'); score([s for s in R if not s['club']],pred,'SONGS, unseen'); score([s for s in D if s['syn'] and s['club']],pred,'SYNTHETIC CLUB, unseen')
    for keep in(.8,): score([s for s in R if s['club']],{s['k']:(carry(s,pred[s['k']][0],keep),pred[s['k']][1]) for s in R if s['club']},f'  with memory {keep}')
    import pickle; pickle.dump(pred,open(here+'/pred.pkl','wb'))
    if sys.argv[2]!='-':
        P,mu,sd=train(D,11,steps*2); flat=np.concatenate([mu,sd,P['A'].ravel(),P['a'],P['O'].ravel(),P['o']]).astype(np.float16)
        f=lambda a:'['+', '.join('%.4g'%v for v in a)+']'
        open(sys.argv[2],'w',newline='\n').write('/** GENERATED by scripts/autoshow/listen-fit.py: weights of foresight.ts, learned from real songs (float16, base64). Do not edit. */\n'
          f'export const FORE_SHAPE = {{ hidden: {H} }};\nexport const STYLE_M: readonly number[] = {f(st[0])};\nexport const STYLE_S: readonly number[] = {f(st[1])};\nexport const STYLE_W: readonly number[] = {f(st[2][:-1])};\nexport const STYLE_B = {st[2][-1]:.4g};\n'
          f'export const FORE_NET =\n  "{base64.b64encode(flat.tobytes()).decode()}";\n'); print('written')
