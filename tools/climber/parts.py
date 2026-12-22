from rig import *
# ---------- helpers ----------
def nrm(v): return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-9)
def normals(P,F):
    n=np.cross(P[F[:,2]]-P[F[:,0]],P[F[:,3]]-P[F[:,1]]);N=np.zeros_like(P)
    for k in range(4): np.add.at(N,F[:,k],n)
    return nrm(N)
def neighbours(F,n):
    e=np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,3]],F[:,[3,0]]]);e=np.concatenate([e,e[:,::-1]]);e=np.unique(e,axis=0);return e
def smooth(X,E,it,lam=.5,mask=None):
    X=X.copy();d=np.bincount(E[:,0],minlength=len(X)).astype(float)
    for _ in range(it):
        S=np.zeros_like(X);np.add.at(S,E[:,0],X[E[:,1]]);Y=X+lam*(S/np.maximum(d,1)[:,None]-X)
        X=np.where(mask[:,None],Y,X) if mask is not None else Y
    return X
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
g=lambda x,c,s:np.exp(-((x-c)/s)**2)
N=normals(P,F);E=neighbours(F,len(P))
R=lambda n:J[n+'____head']
wt=lambda *names:PW[:,[BI[n] for n in names]].sum(1)
def seg(a,b,X=None):
    X=P if X is None else X
    d=b-a;L=np.linalg.norm(d);d=d/L;t=(X-a)@d/L;q=a+np.outer(t*L,d);r=X-q;return t,r,np.linalg.norm(r,axis=1),d
# ---------- muscle groups ----------
GROUPS=['none','bicepsL','bicepsR','tricepsL','tricepsR','flexorL','flexorR','extensorL','extensorR','deltL','deltR','latL','latR','pecL','pecR','trapL','trapR','abs','quadL','quadR','hamL','hamR','calfL','calfR']
GI={n:i for i,n in enumerate(GROUPS)}
D=np.zeros_like(P);A=np.zeros((len(P),len(GROUPS)))
def limb(s):
    S,El,Wr=R('upperarm01.'+s),R('lowerarm01.'+s),R('wrist.'+s)
    t,r,rad,d=seg(S,El);fw=nrm(Wr-El);front=nrm(fw-d*(fw@d))      # biceps faces the way the forearm folds
    c=(nrm(r)@front);w=wt('uarm1'+s,'uarm2'+s)
    bi=w*ss(-.05,.55,c);tr=w*ss(.0,.6,-c)
    D[:]+=N*(.0125*bi*g(t,.60,.24)+.0085*tr*g(t,.45,.26))[:,None]
    # forearm: flexors on the palm side, extensors and brachioradialis on the back and thumb side
    k1,k4=R('finger2-1.'+s),R('finger5-1.'+s);palmN=nrm(np.cross(k1-Wr,k4-Wr))*(-1 if s=='L' else 1)
    t2,r2,rad2,d2=seg(El,Wr);c2=nrm(r2)@palmN;w2=wt('farm1'+s,'farm2'+s,'uarm2'+s)*ss(-.12,.02,t2)*(1-ss(.75,1.,t2))
    thumb=nrm(np.cross(palmN,d2));thumb=thumb*np.sign((k1-k4)@thumb);c3=nrm(r2)@thumb
    fl=w2*ss(-.2,.5,c2);ex=w2*ss(-.35,.45,-c2+.35*np.clip(c3,0,1))
    D[:]+=N*(.0062*fl*g(t2,.25,.24)+.0056*ex*g(t2,.18,.24)+.004*w2*ss(.4,.9,c3)*g(t2,.08,.16))[:,None]
    de=wt('uarm1'+s,'clav'+s,'chest','upper')*g(t,.22,.30)*ss(-.25,.35,nrm(P-S)@nrm(np.array([(1 if s=='L' else -1)*1.,.55,0])))*ss(.13,.07,np.linalg.norm(P-(S*.7+El*.3),axis=1))
    D[:]+=N*(.0065*de)[:,None]
    for n,x in(('biceps',bi*ss(-.15,.1,t)),('triceps',tr*ss(-.15,.1,t)),('flexor',fl),('extensor',ex),('delt',de)): A[:,GI[n+s]]+=x
    return palmN,thumb
PALM={s:limb(s) for s in'LR'}
for s in'LR':
    sg=1 if s=='L' else -1;x=P[:,0]*sg;y=P[:,1];z=P[:,2];body=wt('chest','upper','spine2','spine1','clav'+s,'clav'+('R' if s=='L' else 'L'),'neck','uarm1'+s)
    back=ss(.1,.6,-N[:,2])
    lat=body*ss(1.06,1.16,y)*(1-ss(1.36,1.44,y))*ss(.03,.10,x)*np.maximum(ss(-.35,.25,-N[:,2]),0)*ss(-.02,.0,.09-z)
    D+=N*(.0085*lat*g(y,1.27,.10)*ss(.05,.15,x))[:,None];A[:,GI['lat'+s]]+=lat
    trap=body*back*ss(1.26,1.36,y)*(1-ss(.16,.24,x))*ss(.0,.015,x)+body*ss(1.45,1.5,y)*ss(.02,.05,x)*(1-ss(.15,.2,x))*ss(.2,.7,N[:,1])
    trap=np.clip(trap,0,1);D+=N*(.0060*trap*(.6+.4*g(x,.075,.04)))[:,None];A[:,GI['trap'+s]]+=trap
    pec=body*ss(.1,.6,N[:,2])*ss(1.26,1.31,y)*(1-ss(1.42,1.47,y))*ss(.0,.02,x)*(1-ss(.17,.23,x));D+=N*(.0055*pec)[:,None];A[:,GI['pec'+s]]+=pec
    H,Kn,An=R('upperleg01.'+s),R('lowerleg01.'+s),R('foot.'+s);t,r,rad,d=seg(H,Kn);w=wt('thigh1'+s,'thigh2'+s,'shin1'+s,'pelvis');fz=nrm(r)[:,2]
    q=w*ss(-.1,.5,fz)*ss(.05,.25,t)*(1-ss(.98,1.05,t));h=w*ss(-.1,.5,-fz)*ss(-.25,.1,t)*(1-ss(.95,1.05,t))*(x>0)
    D+=N*(.0065*q*(g(t,.5,.25)+.8*g(t,.84,.10)*ss(-.2,.5,-nrm(r)[:,0]*sg))+.0055*h*(g(t,.5,.25)+.8*g(t,-.05,.16)))[:,None];A[:,GI['quad'+s]]+=q;A[:,GI['ham'+s]]+=h
    t,r,rad,d=seg(Kn,An);w=wt('shin1'+s,'shin2'+s,'thigh2'+s);ca=w*ss(-.35,.35,-nrm(r)[:,2])*ss(-.02,.1,t)*(1-ss(.65,.9,t));D+=N*(.0085*ca*g(t,.27,.17))[:,None];A[:,GI['calf'+s]]+=ca
ab=wt('spine1','spine2','chest','upper','pelvis')*ss(.2,.7,N[:,2])*ss(1.0,1.05,P[:,1])*(1-ss(1.25,1.3,P[:,1]))*(1-ss(.07,.11,abs(P[:,0])));A[:,GI['abs']]=ab
# the sculpted max-muscle shapes add real definition on top of the bulge
def delta(names):
    q=Vb.copy()
    for n,k in names:
        i,d=target(n);q[i]+=d*1e-3*k
    return (fit(m,p,q)-P0)*K
D+=delta([(f'armslegs/{S}-{n}',k) for S in'lr' for n,k in(('lowerarm-muscle-incr',.35),('upperarm-muscle-incr',.45),('upperarm-shoulder-muscle-incr',.35),('upperleg-muscle-incr',.25),('lowerleg-muscle-incr',.35))]+[('torso/torso-muscle-dorsi-incr',.5),('torso/torso-muscle-pectoral-incr',.12),('stomach/stomach-tone-incr',.35)])
tot=A.sum(1);D*=np.clip(tot,0,1)[:,None]
D=smooth(D,E,2,.4)
top2=np.argsort(-A,1)[:,:2];tw=np.take_along_axis(A,top2,1);tw=tw/np.maximum(tw.sum(1,keepdims=True),1e-6)
