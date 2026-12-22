from build1 import *
m,p=pack('proxies/body_male_muscle_13290.pack')
F=p['faceVerts'].reshape(-1,4).astype(int);FU=p['faceUVs'].reshape(-1,4).astype(int);U=p['uvs'].reshape(-1,2).astype(float)
ARMS=dict(muscle=.50,lean=1.,extra=.30)      # long, light and wiry rather than bulky
Vb=climber(**ARMS)
sh=Shape(Vb)
for S in'lr': sh.add(f'armslegs/{S}-lowerarm-muscle-incr',.10).add(f'armslegs/{S}-hand-scale-incr',.02).add(f'armslegs/{S}-hand-fingers-length-incr',.25)
for S in'lr': sh.add(f'armslegs/{S}-upperleg-scale-vert-incr',.22).add(f'armslegs/{S}-lowerleg-scale-vert-incr',.22)
sh.add('torso/torso-scale-horiz-decr',.34).add('torso/torso-scale-depth-decr',.22).add('torso/torso-vshape-incr',.18).add('neck/neck-scale-horiz-decr',.30).add('neck/neck-scale-depth-decr',.22).add('hip/hip-scale-horiz-decr',.28).add('buttocks/buttocks-volume-decr',.25)
Vb=sh.v
P0=fit(m,p,Vb)
K=1.78/(P0[:,1].max()-P0[:,1].min());Y0=P0[:,1].min()
def M(v): r=np.array(v,float)*K; r[...,1]-=Y0*K; return r
P=M(P0)
J={k:M(Vb[i].mean(0)) for k,i in META['joints'].items()}
BN=[b['name'] for b in META['bones']]
# merge to the game skeleton
BONES=['pelvis','spine1','spine2','chest','upper','neck','head']
def mapb(n):
    b,s=(n[:-2],n[-1]) if n[-2:] in('.L','.R') else (n,'')
    if b in('root','pelvis'):return'pelvis'
    if b in('spine05',):return'spine1'
    if b in('spine04','spine03'):return'spine2'
    if b in('spine02',):return'chest'
    if b in('spine01','breast'):return'upper'
    if b in('neck01','neck02','neck03'):return'neck'
    if b in('clavicle','shoulder01'):return'clav'+s
    if b in('upperarm01','upperarm02'):return'uarm1'+s
    if b in('lowerarm01','lowerarm02'):return'farm1'+s
    if b=='wrist'or b.startswith('metacarpal'):return'hand'+s
    if b.startswith('finger'):return'f'+b[6]+b[8]+s
    if b=='upperleg01':return'thigh1'+s
    if b=='upperleg02':return'thigh2'+s
    if b in('lowerleg01',):return'shin1'+s
    if b in('lowerleg02',):return'shin2'+s
    if b=='foot':return'foot'+s
    if b.startswith('toe'):return'toe'+s
    return'head'
for s in'LR': BONES+=[x+s for x in['clav','uarm1','uarm2','uarm3','farm1','farm2','farm3','farm4','hand']+[f'f{i}{j}' for i in range(1,6) for j in range(1,4)]+['thigh1','thigh2','shin1','shin2','foot','toe']]
BI={b:i for i,b in enumerate(BONES)}
W=np.zeros((19158,len(BONES)))
o=BASE['wOff'];col=np.array([BI[mapb(n)] for n in BN])
for i in range(19158):
    for k in range(o[i],o[i+1]): W[i,col[BASE['wBone'][k]]]+=BASE['wVal'][k]
r=p['refs'].reshape(-1,3);w=p['weights'].reshape(-1,3)
PW=np.clip((W[r]*w[...,None]).sum(1),0,None);PW/=PW.sum(1,keepdims=True)
TW={'uarm':(.10,.50,.90),'farm':(.06,.35,.64,.93)}      # where each twist joint sits along its bone
for s in'LR':
    ends={'uarm':(J['upperarm01.'+s+'____head'],J['lowerarm01.'+s+'____head']),'farm':(J['lowerarm01.'+s+'____head'],J['wrist.'+s+'____head'])}
    for n,(a,b) in ends.items():
        c=TW[n];t=np.clip(((P-a)@(b-a))/((b-a)@(b-a)),c[0],c[-1]);tot_=PW[:,BI[n+'1'+s]].copy()
        for k,ck in enumerate(c):
            lo=c[k-1] if k else None;hi=c[k+1] if k<len(c)-1 else None;h=np.ones(len(P))
            if lo is not None:h=np.minimum(h,(t-lo)/(ck-lo))
            if hi is not None:h=np.minimum(h,(hi-t)/(hi-ck))
            PW[:,BI[f'{n}{k+1}{s}']]=tot_*np.clip(h,0,1)
# ---- slim every limb about its own bone, and give the arms a climber's reach
def slim():
    global P
    P=P.copy();axis_=lambda a,b,X:(lambda d,L:(np.clip((X-a)@d/L,0,1),d))((b-a)/np.linalg.norm(b-a),np.linalg.norm(b-a))
    for s in'LR':
        S_,E_,W_=(J[n+s+'____head'].copy() for n in('upperarm01.','lowerarm01.','wrist.'));H_,K_,A_=(J[n+s+'____head'] for n in('upperleg01.','lowerleg01.','foot.'))
        w=lambda *n:PW[:,[BI[x+s] for x in n]].sum(1)
        for a,b,wt_,k0,k1 in((S_,E_,w('uarm1','uarm2','uarm3'),.10,.19),(E_,W_,w('farm1','farm2','farm3','farm4'),.17,.11),(H_,K_,w('thigh1','thigh2'),.10,.13),(K_,A_,w('shin1','shin2'),.12,.10)):
            t,d=axis_(a,b,P);c=a+np.outer((P-a)@d,d);ease=np.clip(t/.18,0,1) if a is S_ or a is H_ else 1.
            P-=(P-c)*((k0+(k1-k0)*t)*wt_*ease)[:,None]
        hand=w('hand',*[f'f{i}{j}' for i in range(1,6) for j in range(1,4)]);t1,u=axis_(S_,E_,P);t2,v=axis_(E_,W_,P);dE=u*.024;dW=dE+v*.022
        ua,fa=w('uarm1','uarm2','uarm3'),w('farm1','farm2','farm3','farm4')
        P+=np.outer(ua*t1,dE)+fa[:,None]*(dE+np.outer(t2,dW-dE))+np.outer(hand,dW)
        for k in list(J):
            n=k.split('____')[0]
            if not n.endswith('.'+s): continue
            if n.startswith(('wrist','metacarpal','finger')): J[k]=J[k]+dW
            elif n.startswith('lowerarm'): J[k]=J[k]+(dW if k==f'lowerarm02.{s}____tail' else dE+(dW-dE)*(.5 if '02' in n or 'tail' in k else 0))
slim()
UA=lambda s:[f'uarm{k}{s}' for k in(1,2,3)];FA=lambda s:[f'farm{k}{s}' for k in(1,2,3,4)]
# muscle groups: per vertex displacement at full contraction
def tgt(names):
    s=Shape(Vb*0)
    for n,k in names: s.add(n,k)
    q=Shape(Vb);q.v=Vb+s.v
    return (fit(m,p,q.v)-P0)*K
if __name__=='__main__':
    print(len(BONES));
    for k in['neck01.L','clavicle.R','shoulder01.R','upperarm01.R','lowerarm01.R','wrist.R','finger3-1.R','finger3-3.R','upperleg01.R','lowerleg01.R','foot.R','toe1-1.R','root','spine05','spine04','spine03','spine02','spine01','neck01','head','eye.R']:
        h=J.get(k+'____head');t=J.get(k+'____tail');
        if h is not None:print(k,h.round(3),t.round(3))
    S,E,Wr,G=[J[x+'.R____head'] for x in('upperarm01','lowerarm01','wrist','finger3-1')];print('uarm',np.linalg.norm(E-S),'farm',np.linalg.norm(Wr-E),'hand to knuckle',np.linalg.norm(G-Wr),'finger',np.linalg.norm(J['finger3-3.R____tail']-G))
    H,Kn,An=[J[x+'.R____head'] for x in('upperleg01','lowerleg01','foot')];print('thigh',np.linalg.norm(Kn-H),'shin',np.linalg.norm(An-Kn))
    a=(E-S)/np.linalg.norm(E-S);b=(Wr-E)/np.linalg.norm(Wr-E);print('elbow bend deg',np.degrees(np.arccos(a@b)),'axis',np.cross(a,b))
    i=np.argsort(-PW,1)[:,:5];print('5th weight max',np.take_along_axis(PW,i,1)[:,4].max())
