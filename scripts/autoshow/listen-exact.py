"""python listen-exact.py <work folder>: ref.json tells about where each drop is; here the exact instant in which the bass comes back (adds `exact`)."""
import numpy as np,subprocess,json,sys
from concurrent.futures import ThreadPoolExecutor
W=sys.argv[1]; ref=json.load(open(W+'/ref.json'))
def one(r):
    if not r['drops']: r['exact']=[]; return r
    x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',r['path'],'-af','lowpass=f=120,lowpass=f=120','-ac','1','-ar','2000','-f','f32le','-'],capture_output=True).stdout,np.float32)
    e=np.sqrt(np.convolve(x*x,np.ones(40)/40,'same'))[::20]; out=[]   # 10 ms
    for q in r['drops']:
        k=int(q[0]*100); top=np.percentile(e[k+50:k+400],85); z=e[max(0,k-60):k+150]
        # the first strong bass that is followed by more bass, and not a lonely hit before the drop
        c=[i for i in range(1,len(z)) if z[i]>.5*top and z[i-1]<=.5*top and np.mean(e[max(0,k-60)+i:max(0,k-60)+i+100]>.35*top)>.3]
        # the greatest change between the second before and the second after
        a=max(0,k-60); best=max(c,key=lambda i:np.minimum(e[a+i:a+i+100],top).mean()-np.minimum(e[max(0,a+i-100):a+i],top).mean()) if c else None
        out.append(round(q[0]+.3 if best is None else (a+best)/100,2))
    r['exact']=out; return r
with ThreadPoolExecutor(5) as ex: ref=list(ex.map(one,ref))
json.dump(ref,open(W+'/ref.json','w')); d=np.concatenate([np.array(r['exact'])-np.array([q[0] for q in r['drops']]) for r in ref if r['drops']]); print('correction',np.percentile(d,[5,25,50,75,95]).round(2))
