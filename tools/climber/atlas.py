from cloth import *
from PIL import Image,ImageFilter
import os;SZ=int(os.environ.get('SZ',2048))
# ---- fold the left side onto the right in uv space, then cut the body into charts by limb
uvf=U[FU].copy();cx=P[F][:,:,0].mean(1);left=cx>0
um=uvf[:,:,0].mean(1);vm=uvf[:,:,1].mean(1)
hand=(um>.355)&(um<.765)&(vm<.2)&(wt('handL','handR',*[f'f{i}{j}{s}' for i in range(1,6) for j in range(1,4) for s in 'LR'])[F].mean(1)>.3);head=(um>.63)&(vm>.14)&(P[F][:,:,1].mean(1)>1.5)&~hand
foot=(vm<.18)&(um<.38)&~hand;inner=isl_eye|isl_mouth;body=~hand&~head&~foot&~inner
q=uvf.copy();
def lim(mask,ax): e=uvf[mask][:,:,ax];return e.min()+e.max()
for mk,ax in((body,0),(hand,0),(head,1),(foot,0)): a=left&mk;q[a,:,ax]=lim(mk,ax)-q[a,:,ax]
# check the fold by matching mirrored vertices
from collections import defaultdict
def key(p): return tuple(np.round(p*500).astype(int))
rv=defaultdict(list)
for fi in np.where(~left)[0]:
    for k in range(4): rv[key(P[F[fi,k]]*[-1,1,1])].append(q[fi,k])
err=defaultdict(list)
for fi in np.where(left)[0]:
    nm='hand'if hand[fi]else'head'if head[fi]else'foot'if foot[fi]else'body'
    for k in range(4):
        c=rv.get(key(P[F[fi,k]]))
        if c: err[nm].append(min(np.abs(np.array(c)-q[fi,k]).max(1)))
print({k:(len(v),np.median(v),np.percentile(v,95)) for k,v in err.items()})
armw=wt('uarm1L','uarm2L','farm1L','farm2L','uarm1R','uarm2R','farm1R','farm2R')[F].mean(1);legw_=wt('thigh1L','thigh2L','shin1L','shin2L','thigh1R','thigh2R','shin1R','shin2R')[F].mean(1)
chart=np.where(hand,0,np.where(head,4,np.where(foot,3,np.where(armw>.5,1,np.where(legw_>.5,3,2)))));chart[foot]=5
use=BODYF
def density(c):
    s=use&(chart==c);A3=np.linalg.norm(np.cross(P[F[s][:,2]]-P[F[s][:,0]],P[F[s][:,3]]-P[F[s][:,1]]),axis=1).sum()
    w_=q[s];d1=w_[:,2]-w_[:,0];d2=w_[:,3]-w_[:,1];A2=abs(d1[:,0]*d2[:,1]-d1[:,1]*d2[:,0]).sum();return np.sqrt(A2/A3)*SZ
want={0:3250,1:1720,2:900,3:780,4:1600,5:300}
boxes=[]
for c in range(6):
    s=use&(chart==c)&(~left if c!=4 else ~left);
    lo=q[use&(chart==c)].reshape(-1,2).min(0);hi=q[use&(chart==c)].reshape(-1,2).max(0);k=want[c]*SZ/2048/density(c);sz=(hi-lo)*SZ*k;boxes.append([c,lo,k,sz]);print(c,'density',round(density(c)),'scale',round(k,2),'px',sz.round())

def packit(b,PAD=10):
    order=sorted(b,key=lambda t:-t[3][1]);pos={};free=[(0,0,SZ,SZ)]
    for c,lo,k,sz in order:
        w,h=int(np.ceil(sz[0]))+2*PAD,int(np.ceil(sz[1]))+2*PAD;best=None
        for r_ in free:
            if w<=r_[2] and h<=r_[3]:
                sc=min(r_[2]-w,r_[3]-h)
                if best is None or sc<best[0]: best=(sc,r_)
        if best is None: raise SystemExit(f'chart {c} {w}x{h} does not fit {free}')
        x0,y0=best[1][:2];pos[c]=(x0+PAD,y0+PAD);nf=[]
        for (fx,fy,fw,fh) in free:
            if x0>=fx+fw or x0+w<=fx or y0>=fy+fh or y0+h<=fy: nf.append((fx,fy,fw,fh));continue
            if x0>fx: nf.append((fx,fy,x0-fx,fh))
            if x0+w<fx+fw: nf.append((x0+w,fy,fx+fw-x0-w,fh))
            if y0>fy: nf.append((fx,fy,fw,y0-fy))
            if y0+h<fy+fh: nf.append((fx,y0+h,fw,fy+fh-y0-h))
        free=[a for i,a in enumerate(nf) if not any(j!=i and a[0]>=b_[0] and a[1]>=b_[1] and a[0]+a[2]<=b_[0]+b_[2] and a[1]+a[3]<=b_[1]+b_[3] and (a!=b_ or j<i) for j,b_ in enumerate(nf))]
    return pos
EYE_PX=280*SZ/2048;POS=packit(boxes+[[99,None,1,np.array([EYE_PX,EYE_PX])]]);EYE=POS.pop(99);print(POS,'eye',EYE)
AUV=np.zeros_like(q)
for c,lo,k,sz in boxes:
    s_=chart==c;AUV[s_]=((q[s_]-lo)*SZ*k+np.array(POS[c]))/SZ
