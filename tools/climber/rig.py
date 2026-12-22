from build1 import *
m,p=pack('proxies/body_male_muscle_13290.pack')
F=p['faceVerts'].reshape(-1,4).astype(int);FU=p['faceUVs'].reshape(-1,4).astype(int);U=p['uvs'].reshape(-1,2).astype(float)
ARMS=dict(muscle=.92,lean=.62,extra=1)
Vb=climber(**ARMS)
sh=Shape(Vb)
for S in'lr': sh.add(f'armslegs/{S}-lowerarm-muscle-incr',.35).add(f'armslegs/{S}-upperarm-shoulder-muscle-incr',.25).add(f'armslegs/{S}-hand-scale-incr',.12).add(f'armslegs/{S}-lowerleg-muscle-incr',.2)
sh.add('torso/torso-scale-horiz-incr',.22)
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
    if b=='upperarm01':return'uarm1'+s
    if b=='upperarm02':return'uarm2'+s
    if b=='lowerarm01':return'farm1'+s
    if b=='lowerarm02':return'farm2'+s
    if b=='wrist'or b.startswith('metacarpal'):return'hand'+s
    if b.startswith('finger'):return'f'+b[6]+b[8]+s
    if b=='upperleg01':return'thigh1'+s
    if b=='upperleg02':return'thigh2'+s
    if b in('lowerleg01',):return'shin1'+s
    if b in('lowerleg02',):return'shin2'+s
    if b=='foot':return'foot'+s
    if b.startswith('toe'):return'toe'+s
    return'head'
for s in'LR': BONES+=[x+s for x in['clav','uarm1','uarm2','farm1','farm2','hand']+[f'f{i}{j}' for i in range(1,6) for j in range(1,4)]+['thigh1','thigh2','shin1','shin2','foot','toe']]
BI={b:i for i,b in enumerate(BONES)}
W=np.zeros((19158,len(BONES)))
o=BASE['wOff'];col=np.array([BI[mapb(n)] for n in BN])
for i in range(19158):
    for k in range(o[i],o[i+1]): W[i,col[BASE['wBone'][k]]]+=BASE['wVal'][k]
r=p['refs'].reshape(-1,3);w=p['weights'].reshape(-1,3)
PW=np.clip((W[r]*w[...,None]).sum(1),0,None);PW/=PW.sum(1,keepdims=True)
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
