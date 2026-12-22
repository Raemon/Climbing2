from mh import *
V=BASE['positions'].reshape(-1,3).astype(float)
def climber(muscle=.6,lean=.5,extra=1):
    s=Shape(V)
    for r in('african','asian','caucasian'): s.add(f'macrodetails/{r}-male-young',1/3)
    for m,wm in(('averagemuscle',1-muscle),('maxmuscle',muscle)):
        for w,ww in(('averageweight',1-lean),('minweight',lean)):
            s.add(f'macrodetails/universal-male-young-{m}-{w}',wm*ww)
            try:s.add(f'macrodetails/proportions/male-young-{m}-{w}-idealproportions',wm*ww*.7)
            except KeyError:print('no',m,w)
    if extra:
        for S in'lr':
            s.add(f'armslegs/{S}-lowerarm-muscle-incr',.55*extra).add(f'armslegs/{S}-upperarm-shoulder-muscle-incr',.35*extra).add(f'armslegs/{S}-upperarm-muscle-incr',.25*extra)
            s.add(f'armslegs/{S}-hand-fingers-diameter-incr',.35)
            s.add(f'armslegs/{S}-upperleg-muscle-incr',.15*extra).add(f'armslegs/{S}-lowerleg-muscle-incr',.3*extra)
        s.add('torso/torso-vshape-incr',.3*extra).add('torso/torso-muscle-dorsi-incr',.45*extra).add('stomach/stomach-tone-incr',.6*extra).add('torso/torso-muscle-pectoral-incr',.1*extra)
    return s.v
if __name__=='__main__':
    m,p=pack('proxies/body_male_muscle_13290.pack')
    bf=BASE['faceVerts'].reshape(-1,4);bf=bf[(bf<13380).all(1)]
    out=[]
    for name,a in(('a',(.3,.3,0)),('b',(.8,.6,0)),('c',(.75,.6,1)),('d',(1,.8,1))):
        v=climber(*a);v0=v[:13380]
        h=v0[:,1].max()-v0[:,1].min();print(name,'height dm',h)
        out.append((name+'_base',v[:],bf));out.append((name+'_musc',fit(m,p,v),p['faceVerts'].reshape(-1,4)))
    json.dump([dict(name=n,v=np.round(v*.1,5).ravel().tolist(),f=f.ravel().tolist()) for n,v,f in out],open('clay.json','w'))
