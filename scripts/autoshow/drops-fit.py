"""python drops-fit.py <work folder> <full path of src/auto/dropWeights.ts>: trains the classifier of the drop detector.
It is measured with songs it has not seen; versions of the same song always stay together."""
import numpy as np,json,glob,sys
import os,re
os.chdir(sys.argv[1]); ref=json.load(open("ref.json"))
def fam(p):
    n=os.path.basename(p).lower(); n=re.sub(r'^\d+ - |^james hype - |\.mp3','',n); return re.split(r' \(| \[',n)[0].strip()
R={r['i']:r for r in ref}; ev={}
for p in glob.glob('c.[0-9]*.json'):
    for k,t,d,*x in json.load(open(p)): ev.setdefault(k,[]).append((t,d,x))
D=[0,.16,.36,.7,1.2]; X=[];Y=[];G=[];T=[];I=[];need=0;miss=0
for r in ref:
    soft=[q[0] for q in r['drops'] if q[0]<34 and q[1]>q[0]-2]; hard=[q[0] for q in r['drops'] if q[0] not in soft]; need+=len(hard); c=[];cur=None
    for t,d,x in sorted(ev.get(r['i'],[])):
        if d==0: cur=[t,[x]]; c.append(cur)
        else: cur[1].append(x)
    miss+=sum(not any(-1.5<t-x<2 for t,_ in c) for x in hard)
    for t,x in c:
        if len(x)<5 or any(-1.5<t-q<2 for q in soft): continue
        X.append(x);Y.append(any(-1.5<t-q<2 for q in hard));G.append(fam(r['path']));T.append(t);I.append(r['i'])
X=np.array(X);Y=np.array(Y,float); print('cands',len(Y),int(Y.sum()),'missed',miss,'of',need)
def fit(X,Y,l2=.03,it=4000):
    m,s=X.mean(0),X.std(0)+.05; Z=np.c_[(X-m)/s,np.ones(len(X))]; w=np.zeros(Z.shape[1]); L=np.linalg.norm(Z,2)**2/4/len(Z)+l2
    for _ in range(it): p=1/(1+np.exp(-Z@w)); w-=(Z.T@(p-Y)/len(Z)+l2*np.r_[w[:-1],0])/L
    return m,s,w
pr=lambda M,X:1/(1+np.exp(-np.c_[(X-M[0])/M[1],np.ones(len(X))]@M[2]))
def policy(P,Y,th=(.97,.85,.8,.65,.5)):
    a=np.zeros(len(Y),bool)
    for d in range(5): a|=P[d]>th[d]
    tp=(a&(Y>0)).sum(); return 100*tp/need,100*tp/max(1,a.sum()),a
res=[]
for seed in range(4):
    fams=np.unique(G); np.random.default_rng(seed).shuffle(fams); fold={f:i%6 for i,f in enumerate(fams)}; F=np.array([fold[g] for g in G]); P=np.zeros((5,len(Y)))
    for d in range(5):
        for f in range(6): P[d,F==f]=pr(fit(X[F!=f,d],Y[F!=f]),X[F==f,d])
    r=policy(P,Y); res.append(r[:2])
print('unseen songs, 4 splits: recall/precision',np.round(res,0).tolist())
M=[fit(X[:,d],Y) for d in range(5)]
fmt=lambda a:'['+', '.join(('%.4f'%v).rstrip('0').rstrip('.') for v in np.ravel(a))+']'
open(sys.argv[2],'w').write('// written by scripts/autoshow/drops-fit.py\n'+''.join(f'export const {n}: readonly number[] = {fmt([m[k] for m in M])};\n' for k,n in enumerate(['DROP_MEAN','DROP_STD','DROP_W'])))
