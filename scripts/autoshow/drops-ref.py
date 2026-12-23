"""python drops-ref.py <folder with music> <work folder>: finds the drops of real songs with the whole song in sight and writes ref.json.
An automatic reference, not made by ear. The songs are only read. Needs ffmpeg."""
import numpy as np,subprocess,json,sys,glob
from concurrent.futures import ProcessPoolExecutor
def med(x,k):
    p=np.pad(x,k,mode='edge'); return np.median(np.lib.stride_tricks.sliding_window_view(p,2*k+1),axis=1)
def one(a):
    i,(p,d)=a
    x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',p,'-ac','1','-ar','11025','-f','f32le','-'],capture_output=True).stdout,np.float32)
    H=1024; hop=1102; n=(len(x)-H)//hop; w=np.hanning(H)
    F=np.abs(np.fft.rfft(np.lib.stride_tricks.sliding_window_view(x,H)[::hop][:n]*w,axis=1))**2
    f=np.fft.rfftfreq(H,1/11025); low=np.sqrt(F[:,(f>30)&(f<130)].sum(1)); mid=np.sqrt(F[:,(f>=130)].sum(1)); al=np.sqrt(F.sum(1))
    # peak over 1 s = kick and bass present, whatever the pattern
    pk=lambda v:np.array([v[max(0,k-5):k+6].max() for k in range(n)])
    L=pk(low); L/=np.percentile(L,92); A=pk(al); A/=np.percentile(A,92)
    Lm=med(L,8)
    on=Lm>0.55
    drops=[];weak=[]
    for k in range(20,n-60):
        if not(on[k] and not on[k-1]): continue
        # the exact place: steepest rise of the bass around
        z=range(max(1,k-15),min(n-10,k+15)); k2=max(z,key=lambda q:L[q:q+8].mean()-L[max(0,q-12):max(1,q-2)].mean())
        t=k2/10
        after=on[k2+5:k2+125]; bef=on[max(0,k2-80):k2-3]
        hold=after.mean(); gone=1-bef.mean() if len(bef) else 0
        off=0; q=k2-6
        while q>0 and (not on[q] or on[max(0,q-20):q+1].mean()<0.5): off+=1; q-=1
        off/=10
        loud=np.median(A[k2+5:k2+125]); lowlvl=np.median(L[k2+5:k2+125]); prev=np.median(A[max(0,k2-80):max(1,k2-3)])
        r=[round(t,1),round(off,1),round(float(hold),2),round(float(loud),2),round(float(lowlvl),2),round(float(prev),2)]
        if hold>0.75 and off>=5.5 and t>12 and loud>0.8 and lowlvl>0.7: drops.append(r)
        else: weak.append(r)
    ded=[]
    for r in drops:
        if not ded or r[0]-ded[-1][0]>8: ded.append(r)
    # activity curve for the sections: 5 Hz
    return dict(i=i,path=p,d=round(len(x)/11025),drops=ded,weak=weak,L=[round(float(v),2) for v in Lm[::2]],A=[round(float(v),2) for v in med(A,8)[::2]])
if __name__=='__main__':
    l=[(p.replace('\\','/'),0) for p in sorted(glob.glob(sys.argv[1]+'/**/*.mp3',recursive=True))]
    with ProcessPoolExecutor(6) as ex: r=list(ex.map(one,enumerate(l)))
    json.dump(r,open(sys.argv[2]+'/ref.json','w'))
    print(len(r),'songs, drops',sum(len(o['drops']) for o in r))
