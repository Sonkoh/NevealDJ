"""python drops-score.py <work folder> <tag>: how many drops the whole engine finds, and how many are false."""
import json,glob,sys
import os
here=sys.argv[1]; tag=sys.argv[2]; verb=len(sys.argv)>3
ref=json.load(open(here+'/ref.json')); R={r['i']:r for r in ref}
rows=[o for p in glob.glob(f'{here}/{tag}.[0-9]*.json') for o in json.load(open(p))]; rows.sort(key=lambda o:o['i'])
tot=dict(need=0,hit=0,sec=0,falseHit=0,falseSec=0,fill=0,late=[],secT=0,offT=0,minutes=0)
for o in rows:
    r=R[o['i']]; soft=[q[0] for q in r['drops'] if q[0]<34 and q[1]>q[0]-2]; hard=[q[0] for q in r['drops'] if q[0] not in soft]
    H=[t for t,k in o['ev'] if k=='HIT']; D=[t for t,k in o['ev'] if k=='drop']
    ok=lambda t,L:any(-1.5<t-x<3.5 for x in L)
    tot['need']+=len(hard); tot['minutes']+=r['d']/60
    miss=[x for x in hard if not any(-1.5<t-x<3.5 for t in H)]
    tot['hit']+=len(hard)-len(miss); tot['sec']+=sum(any(-1.5<t-x<3.5 for t in H+D) for x in hard)
    fh=[t for t in H if not ok(t,hard+soft)]; fs=[t for t in D if not ok(t,hard+soft)]
    tot['falseHit']+=len(fh); tot['falseSec']+=len(fs)
    tot['fill']+=sum(ok(t,[q[0] for q in r['weak']]) for t in fh)
    tot['late']+=[min((t-x for t in H if -1.5<t-x<3.5),key=abs) for x in hard if x not in miss]
    # time "in a drop" while there is no bass
    ev=[e for e in o['ev'] if e[1]!='HIT']+[[r['d'],'end']]
    for (a,k),(b,_) in zip(ev,ev[1:]):
        if k=='drop':
            tot['secT']+=b-a; tot['offT']+=sum(0.2 for q in range(int(a*5)+5,int(b*5)) if q<len(r['L']) and r['L'][q]<0.4)
    if verb: print(o['i'],r['path'].split('/')[-1][:34],o['bpm'],'ref',[int(x) for x in hard],'hits',[int(x) for x in H],'FALSE',[int(x) for x in fh],'miss',[int(x) for x in miss],'falseSec',[int(x) for x in fs])
l=sorted(map(abs,tot.pop('late'))); m=tot.pop('minutes')
print(tag,len(rows),'songs',round(m),'min',{k:round(v,1) for k,v in tot.items()},'| recall %.0f%% precision %.0f%% sectionRecall %.0f%% | false per hour %.1f | delay p50 %.2f p90 %.2f'%(100*tot['hit']/tot['need'],100*tot['hit']/max(1,tot['hit']+tot['falseHit']),100*tot['sec']/tot['need'],tot['falseHit']/m*60,l[len(l)//2],l[int(len(l)*.9)]))
# how well the sections follow the song: with bass -> groove/drop, without -> break/build/calm
g=b=gt=bt=bu=but=0
for o in rows:
    r=R[o['i']]; ev=[e for e in o['ev'] if e[1]!='HIT']; k=0; hard=[q[0] for q in r['drops'] if q[1]>5.5 and q[0]>20]
    for n,v in enumerate(r['L']):
        t=n*.2
        while k+1<len(ev) and ev[k+1][0]<=t: k+=1
        sec=ev[k][1] if ev and ev[0][0]<=t else 'silence'
        w=r['L'][max(0,n-20):n+20]
        if min(w)>.6: gt+=1; g+=sec in('groove','drop')
        elif max(w)<.4: bt+=1; b+=sec in('break','build','calm')
        if any(1<x-t<7 for x in hard): but+=1; bu+=sec=='build'
print('   full parts read as full %.0f%%, empty parts as empty %.0f%%, last 6 s before a drop as build-up %.0f%%, changes per minute %.1f'%(100*g/gt,100*b/bt,100*bu/but,sum(len([e for e in o['ev'] if e[1]!='HIT']) for o in rows)/m))
