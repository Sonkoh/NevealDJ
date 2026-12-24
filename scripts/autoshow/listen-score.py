"""python listen-score.py <work folder> <tag>: does the show see the drops coming in songs it has never heard?"""
import json,glob,re,sys,numpy as np
here,tag=sys.argv[1:3]; inv=json.load(open(here+'/inv.json')); ref={r['i']:r for r in json.load(open(here+'/ref.json'))}
rows=[o for p in glob.glob(f'{here}/{tag}.[0-9]*.json') for o in json.load(open(p))]
for club in (True,False):
    A={q:[] for q in(16,8,4,2)}; late=[]; need=0; false=0; fa=0; hrs=0; clubs=[]; build=[]; flash=[]
    for o in rows:
        if 'exam' in sys.argv and not inv[o['i']]['exam']: continue
        pa=inv[o['i']]['path']
        if ('/Music/' in pa and not re.search(r'acoustic|Sellados|Llamado Final|Puertas Abiertas|Arrebatamiento',pa,re.I))!=club: continue
        x=np.array(o['rows'],float); t,b,din,p=x[:,0],x[:,1],x[:,2],x[:,3]; hrs+=t[-1]/3600; clubs.append((x[len(x)//4:,7]>.5).mean()); flash.append(x[:,9].mean())
        r=ref.get(o['i']); dr=list(zip(r['drops'],r['exact'])) if club else []; soft=[e for q,e in dr if q[0]<34 and q[1]>q[0]-2]; hard=[e for q,e in dr if e not in soft and e<t[-1]-2]
        for T in hard:
            B=np.interp(T,t,b); need+=1
            for q in A:
                i=min(len(b)-1,np.searchsorted(b,B-q)); A[q].append(din[i]>0 and p[i]>=.4 and abs(din[i]-(B-b[i]))<1.1)
            h=[z-T for z in o['hits'] if -1.5<z-T<3.5]; late+=[min(h,key=abs)] if h else []
            i=np.searchsorted(t,T); build.append((x[max(0,i-30):i,5]==3).mean())
        false+=sum(not any(-1.5<z-T<3.5 for T in hard+soft) for z in o['hits'])
        soon=(din>0)&(din<4.5)&(p>=.5); i=0
        while i<len(soon):
            if soon[i]:
                j=i
                while j<len(soon) and soon[j:j+15].any(): j+=1
                if not any(t[i]-2<T<t[min(j,len(t)-1)]+3 for T in hard+soft): fa+=1
                i=j
            i+=1
    print(tag,'CLUB ' if club else 'SONGS',len(clubs),'songs',f'{hrs:.1f} h',('| foreseen '+' '.join(f'{q}b:{100*np.mean(a):.0f}%' for q,a in A.items())+f' | hit {100*len(late)/need:.0f}% of {need}, within 0.1 s {100*np.mean(np.abs(late)<.1):.0f}%, 0.35 s {100*np.mean(np.abs(late)<.35):.0f}% | last 6 s played as build-up {100*np.mean(build):.0f}%') if club else '',f'| false per hour: announced {fa/hrs:.1f}, hits {false/hrs:.1f} | club {100*np.mean(clubs):.0f}% | strobe {np.mean(flash):.2f}')
