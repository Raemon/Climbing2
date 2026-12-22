from atlas import *
from noise import *
s='R'
import mh;D_=mh.D
# ---- rasterise rest position, normal and source uv into the atlas (right side only; the left is folded onto it)
PX=np.zeros((SZ,SZ,3),np.float32);NX=np.zeros((SZ,SZ,3),np.float32);SX=np.zeros((SZ,SZ,2),np.float32);TX=np.zeros((SZ,SZ,3),np.float32);BX=np.zeros((SZ,SZ,3),np.float32);CH=np.full((SZ,SZ),-1,np.int8)
P2=P+D*.25
for fi in np.where(use&~left)[0]:
    f=F[fi];uv=AUV[fi]*SZ
    for tri in((0,1,2),(0,2,3)):
        a,b,c=(uv[k] for k in tri);det=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
        if abs(det)<1e-6: continue
        lo=np.floor(np.minimum(np.minimum(a,b),c)-1.5).astype(int);hi=np.ceil(np.maximum(np.maximum(a,b),c)+1.5).astype(int);lo=np.maximum(lo,0);hi=np.minimum(hi,SZ-1)
        xs,ys=np.meshgrid(np.arange(lo[0],hi[0]+1)+.5,np.arange(lo[1],hi[1]+1)+.5)
        w1=((xs-a[0])*(c[1]-a[1])-(c[0]-a[0])*(ys-a[1]))/det;w2=((b[0]-a[0])*(ys-a[1])-(xs-a[0])*(b[1]-a[1]))/det;w0=1-w1-w2
        e=1.6/np.sqrt(abs(det));k=(w0>-e)&(w1>-e)&(w2>-e);iy=(ys-.5).astype(int)[k];ix=(xs-.5).astype(int)[k]
        inside=(w0[k]>=-1e-6)&(w1[k]>=-1e-6)&(w2[k]>=-1e-6);ok=inside|(CH[iy,ix]<0);iy,ix=iy[ok],ix[ok];W3=np.stack([w0[k][ok],w1[k][ok],w2[k][ok]],1)
        vs=f[list(tri)];PX[iy,ix]=W3@P2[vs];NX[iy,ix]=W3@N[vs];SX[iy,ix]=W3@q[fi][list(tri)]
        e1,e2=P2[vs[1]]-P2[vs[0]],P2[vs[2]]-P2[vs[0]];du1,du2=b-a,c-a;T=(e1*du2[1]-e2*du1[1])/det;B=(e2*du1[0]-e1*du2[0])/det
        TX[iy,ix]=T;BX[iy,ix]=B;CH[iy,ix]=chart[fi]
mask=CH>=0;print('coverage',mask.mean())
X=PX[mask].astype(float);NN=nrm(NX[mask].astype(float));C=CH[mask]
# ---- height field in metres: what the mesh is too coarse to hold
S_,El,Wr=R('upperarm01.R'),R('lowerarm01.R'),R('wrist.R');palmN,thumb=PALM['R'];MCP=[R(f'finger{i}-1.R') for i in range(1,6)]
JF=[[R(f'finger{i}-{j}.R') for j in(1,2,3)]+[J[f'finger{i}-3.R____tail']] for i in range(1,6)]
handc,armc=C==0,C==1;dors=-(NN@palmN)
vein=np.zeros(len(X));H_=np.zeros(len(X));red=np.zeros(len(X));nail=np.zeros(len(X));cre=np.zeros(len(X))
wob=(np.stack([noise(X*55,k) for k in(1,2,3)],1)-.5)*.010+(np.stack([noise(X*150,k) for k in(4,5,6)],1)-.5)*.003
Xw=X+wob
def curve(pts,rad,sel,side=None,amp=1.,soft=False):
    """distance to a polyline in space, ignoring depth along the surface normal"""
    pts=[np.asarray(p_,float) for p_ in pts];d=np.full(len(X),9.)
    # refine with catmull-rom
    q_=[pts[0]]+pts+[pts[-1]];fine=[]
    for i in range(1,len(q_)-2):
        for t in np.linspace(0,1,7)[:-1]:
            a,b,c,e=q_[i-1],q_[i],q_[i+1],q_[i+2];fine.append(.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-e)*t*t+(-a+3*b-3*c+e)*t**3))
    fine.append(pts[-1]);ii=np.where(sel)[0];XQ=X if soft else Xw
    dd=np.full(len(ii),9.)
    for a,b in zip(fine[:-1],fine[1:]):
        u=b-a;L=u@u+1e-12;t=np.clip((XQ[ii]-a)@u/L,0,1);r_=XQ[ii]-a-t[:,None]*u;r_-=NN[ii]*((r_*NN[ii]).sum(1))[:,None]*.85;dd=np.minimum(dd,np.linalg.norm(r_,axis=1))
    out=np.zeros(len(X));out[ii]=np.exp(-(dd/rad)**2)*amp;return out
# a point on the arm's skin: t down the segment, angle from the thumb side towards the back of the hand
fd=nrm(Wr-El);ud=nrm(El-S_);back=-palmN
def fa(t,a,r_=.040): c_,s_=np.cos(np.radians(a)),np.sin(np.radians(a));th_=nrm(thumb-fd*(thumb@fd));bk=nrm(np.cross(fd,th_));bk*=np.sign(bk@back);return El+(Wr-El)*t+(th_*c_+bk*s_)*(r_*(1-.38*t))
frontu=nrm(fd-ud*(fd@ud));latu=np.cross(ud,frontu);latu*=np.sign(latu@np.array([-1,0,0]))
def ua(t,a,r_=.048): c_,s_=np.cos(np.radians(a)),np.sin(np.radians(a));return S_+(El-S_)*t+(frontu*c_+latu*s_)*r_
arm=armc|handc
def V_(pts,rad=.0021,amp=1.,sel=None):
    global vein;vein=np.maximum(vein,curve(pts,rad,arm if sel is None else sel,amp=amp))
# cephalic: snuffbox, up the thumb side of the forearm, past the elbow, along the outer biceps to the delt-pec groove
V_([fa(1.02,28,.030),fa(.85,18),fa(.62,-2),fa(.40,-22),fa(.18,-38),fa(.0,-45,.045),ua(.90,42),ua(.68,38),ua(.45,40),ua(.22,42,.055),ua(.0,30,.06)],.0023,1.)
# basilic: little-finger side to the inner elbow and up the inside of the arm
V_([fa(1.0,150,.028),fa(.78,176),fa(.52,200),fa(.28,214),fa(.05,228,.046),ua(.88,-48),ua(.62,-62),ua(.35,-70)],.0021,.85)
V_([fa(.20,-37),fa(.11,-70),fa(.02,-105,.045),ua(.93,-32)],.0022,.95)                          # median cubital
V_([fa(.97,-92,.030),fa(.72,-98),fa(.48,-82),fa(.28,-88),fa(.12,-72)],.0017,.75)                 # median antebrachial
V_([fa(.62,0),fa(.50,32),fa(.33,48),fa(.20,40)],.0016,.7);V_([fa(.78,175),fa(.66,140),fa(.50,118),fa(.36,95)],.0016,.65);V_([fa(.50,33),fa(.46,70),fa(.52,117)],.0014,.55);V_([fa(.72,-98),fa(.66,-130),fa(.55,-165)],.0014,.55)
V_([ua(.68,38),ua(.56,8),ua(.42,-4),ua(.30,8)],.0016,.6)
# back of the hand: arch and the branches between the knuckles
mc=lambda i,j,k,t:(MCP[i]*(1-k)+MCP[j]*k)*t+Wr*(1-t)-palmN*.014
V_([mc(1,2,.5,.92),mc(1,2,.55,.62),mc(1,2,.7,.36),fa(1.02,40,.030)],.0019,.9,handc|armc);V_([mc(2,3,.5,.94),mc(2,3,.55,.66),mc(2,3,.35,.44),mc(1,2,.7,.36)],.0018,.85,handc);V_([mc(3,4,.5,.95),mc(3,4,.55,.66),mc(3,4,.5,.34),fa(1.0,150,.028)],.0018,.85,handc|armc);V_([mc(2,3,.55,.66),mc(3,4,.4,.50)],.0015,.7,handc)
vein*=np.where(handc,ss(.05,.45,dors),1.)
# extensor tendons fan from the wrist to the knuckles
ten=np.zeros(len(X))
for i in range(1,5): ten=np.maximum(ten,curve([Wr*.8+MCP[i]*.2-palmN*.013,(Wr+MCP[i])/2-palmN*.015,MCP[i]-palmN*.013],.0028,handc))
ten=np.maximum(ten,curve([fa(1.0,20,.026),MCP[0]*.4+JF[0][1]*.6-palmN*.006,JF[0][1]-palmN*.006],.0028,handc)*.9)
H_+=.0006*ten*ss(.1,.5,dors)
# wrist flexor tendons
for a in(-78,-96): H_+=.0009*curve([fa(1.02,a,.028),fa(.86,a,.030),fa(.70,a,.036)],.0026,arm)*(1-0*X[:,0])
# knuckle creases, joint wrinkles and nails
for i in range(5):
    for j in(1,2) if i else(1,2):
        c_=JF[i][j];ax_=nrm(JF[i][min(j+1,3)]-JF[i][j-1]);d=X-c_;t=d@ax_;near=np.exp(-(np.linalg.norm(d-np.outer(t,ax_),axis=1)/.016)**4)*handc;w_=noise(X*600,9)-.5
        H_-=.00042*near*ss(-.1,.4,dors)*np.exp(-(t/.0062)**2)*(.5+.5*np.cos((t+w_*.0011)*2*np.pi/.0027))
        H_-=.0007*near*ss(-.1,.4,-dors)*np.exp(-((t+w_*.0006)/.0010)**2);cre+=near*ss(-.1,.4,-dors)*np.exp(-(t/.0010)**2)
        red+=.8*near*ss(-.1,.4,dors)*np.exp(-(t/.008)**2)
    c_=MCP[i];red+=.55*np.exp(-(np.linalg.norm(X-c_,axis=1)/.017)**2)*ss(0,.5,dors)*handc*(i>0)
    red+=.7*np.exp(-(np.linalg.norm(X-JF[i][3],axis=1)/.013)**2)*handc
red+=.5*np.exp(-(np.linalg.norm(X-(El-fd*.02),axis=1)/.035)**2)*armc
# grooves that separate the muscle bellies
def G_(pts,rad,dep,sel): 
    global H_;H_-=dep*.85*curve(pts,rad*2.1,sel,soft=True)
G_([ua(.22,74,.05),ua(.45,82),ua(.70,78),ua(.92,62)],.0075,.0016,armc);G_([ua(.35,-82),ua(.60,-86),ua(.86,-74)],.0075,.0015,armc);G_([ua(.02,40,.06),ua(.24,52,.055),ua(.42,72,.05)],.006,.0013,armc)
G_([fa(.02,-30,.045),fa(.22,-40),fa(.45,-32),fa(.66,-18)],.0065,.0013,armc);G_([fa(.05,70,.045),fa(.30,78),fa(.60,66)],.0060,.0011,armc);G_([fa(.05,120,.045),fa(.35,128),fa(.65,120)],.0055,.0008,armc)
G_([ua(.30,176,.05),ua(.55,180,.05),ua(.80,178,.045)],.0065,.0012,armc)                          # between the triceps heads
# ---- the back, shoulders and calves: borders between muscles as grooves, bellies as swells
bodyc=(C==2)|(C==1);cavi=np.zeros(len(X));Bk=P[(N[:,2]<-.05)&(P[:,0]<.02)&(P[:,1]>.95)&(P[:,1]<1.6)];Fr=P[(N[:,2]>.05)&(P[:,0]<.02)&(P[:,1]>.95)&(P[:,1]<1.6)&(wt('head')<.1)]
def on(x_,y_,S=Bk):
    d=(S[:,0]-x_)**2+(S[:,1]-y_)**2;i=np.argsort(d)[:4];w_=1/(d[i]+1e-6);return np.array([x_,y_,(S[i,2]*w_).sum()/w_.sum()])
def gr(pts,rad,dep,S=Bk,sel=None):
    global H_,cavi;c_=curve([on(*q_,S) for q_ in pts] if S is not None else pts,rad*2.3,bodyc if sel is None else sel,soft=True);H_-=dep*.80*c_;cavi=cavi+(1-cavi)*c_*min(1,dep/.0032)*.6
def sw(x_,y_,r_,h_,S=Bk):
    global H_;d=np.linalg.norm(X-on(x_,y_,S),axis=1);H_+=.6*h_*np.exp(-(d/r_)**2)*bodyc
gr([(0,1.03),(0,1.15),(0,1.28),(0,1.40),(0,1.50)],.0085,.0040)
gr([(0,1.165),(-.030,1.24),(-.058,1.31),(-.078,1.365)],.0075,.0030)
gr([(-.070,1.368),(-.115,1.392),(-.160,1.418),(-.205,1.440)],.0080,.0034)
gr([(-.072,1.285),(-.080,1.33),(-.078,1.40)],.0070,.0026)
gr([(-.090,1.318),(-.135,1.335),(-.185,1.352)],.0068,.0026)
gr([(-.092,1.272),(-.140,1.288),(-.192,1.318)],.0078,.0032)
gr([(-.150,1.408),(-.188,1.384),(-.222,1.348),(-.245,1.320)],.0080,.0036)
gr([(-.052,1.02),(-.056,1.10),(-.050,1.19)],.0085,.0030)
for x_,y_,r_,h_ in((-.128,1.366,.034,.0030),(-.150,1.312,.026,.0034),(-.040,1.40,.032,.0026),(-.032,1.275,.026,.0022),(-.028,1.10,.024,.0028),(-.125,1.23,.045,.0030),(-.10,1.445,.03,.0022)): sw(x_,y_,r_,h_)
# deltoid heads run down to one insertion on the outside of the arm
ins=ua(.50,86,.05)
for a_ in(20,62,112,150): gr([S_+np.array([0,.012,0])+((ua(.10,a_,.058)-S_)),ua(.28,a_*.75+20,.056),ins],.0055,.0013,None,armc|(C==2))
gr([(-.030,1.440),(-.080,1.448),(-.140,1.448),(-.185,1.440)],.0070,.0026,Fr);gr([(-.190,1.425),(-.183,1.385),(-.190,1.345)],.0075,.0032,Fr)
# neck: sternomastoid
gr([(-.014,1.455),(-.036,1.50),(-.058,1.555)],.0050,.0020,Fr);sw(-.028,1.49,.012,.0018,Fr)
# calves: two heads of gastrocnemius, the soleus edge, the shin
Kn,An=R('lowerleg01.R'),R('foot.R');ld=nrm(An-Kn)
def ca(t,a,r_=.050): c_,s__=np.cos(np.radians(a)),np.sin(np.radians(a));return Kn+(An-Kn)*t+(np.array([-1,0,0])*c_+np.array([0,0,-1])*s__)*(r_*(1-.35*t))
legc=C==3
gr([ca(.06,92),ca(.20,90),ca(.38,90)],.0065,.0030,None,legc);gr([ca(.42,28),ca(.47,60),ca(.42,90),ca(.52,120),ca(.45,152)],.0075,.0032,None,legc);gr([ca(.10,8),ca(.28,14),ca(.42,28)],.0070,.0022,None,legc);gr([ca(.10,-62),ca(.40,-66),ca(.70,-72)],.0060,.0020,None,legc)
# skin grain: pores, fine creases, and the sheet-like stretch lines along the forearm
grain=noise(X*1500,11)*.5+noise(X*3000,12)*.5;cell=np.abs(noise(X*np.array([900,1500,900]),13)-.5)*2
H_+=(grain-.5)*np.where(handc,.00016,.00020)-np.exp(-(cell/.16)**2)*np.where(handc,.00014,.00012)
H_+=(fbm(X*120,3,20)-.45)*.0010
tape=np.zeros(len(X))
for i,j,a_,b_ in((2,0,.42,.86),(3,0,.40,.84),(2,1,.30,.74)):
    A0,B0=JF[i][j],JF[i][j+1];ax_=B0-A0;L_=np.linalg.norm(ax_);ax_=ax_/L_;d=X-A0;t=(d@ax_)/L_+(noise(X*260,40+i)-.5)*.03;r_=np.linalg.norm(d-np.outer(d@ax_,ax_),axis=1);m_=(r_<.0135)*handc
    e_=ss(a_,a_+.025,t)*(1-ss(b_-.025,b_,t))*m_;tape=np.maximum(tape,e_);H_+=e_*.0007+e_*.00012*np.sin(t*L_*2*np.pi/.0042)
# ---- normals from height, in the tangent frame
def put(a,fill=0.): o=np.full((SZ,SZ),fill,np.float32);o[mask]=a;return o
Hi=put(H_);gx=np.zeros_like(Hi);gy=np.zeros_like(Hi);gx[:,1:-1]=(Hi[:,2:]-Hi[:,:-2])/2;gy[1:-1]=(Hi[2:]-Hi[:-2])/2
ok=mask.copy();ok[:,1:-1]&=mask[:,2:]&mask[:,:-2];ok[1:-1]&=mask[2:]&mask[:-2]
lt=np.linalg.norm(TX,axis=2)+1e-9;lb=np.linalg.norm(BX,axis=2)+1e-9;nx=np.where(ok,-gx/lt,0);ny=np.where(ok,-gy/lb,0);nx=np.clip(nx*1.0,-1.2,1.2);ny=np.clip(ny,-1.2,1.2)
# ---- colour: blend two skins to a warm mid tone, resampled to the new atlas
def src(f):
    im=Image.open(D_+'ara/package/assets/textures/'+f).convert('RGB');a=np.asarray(im,np.float32)/255;u=SX[mask][:,0]*2048-.5;v=(1-SX[mask][:,1])*2048-.5;x0=np.floor(u).astype(int);y0=np.floor(v).astype(int);fx=(u-x0)[:,None];fy=(v-y0)[:,None];c=lambda a_:np.clip(a_,0,2047)
    return (a[c(y0),c(x0)]*(1-fx)+a[c(y0),c(x0+1)]*fx)*(1-fy)+(a[c(y0+1),c(x0)]*(1-fx)+a[c(y0+1),c(x0+1)]*fx)*fy
ca,cb,cc=src('skin_young_caucasian_male2.jpg'),src('skin_young_african_male.jpg'),src('skin_young_asian_male.jpg')
col=np.exp(.42*np.log(ca+.02)+.30*np.log(cb+.02)+.28*np.log(cc+.02))-.02
lum=lambda a:a@np.array([.3,.59,.11])
fl=np.array([.63,.42,.31]);base=np.where((C==4)[:,None],col*1.0,col)
# even out the baked-in blotches of the source, keep its fine detail
l=lum(col);med={c:np.median(col[C==c],0) for c in range(6) if(C==c).any()};tone=med[2];
med[4]=np.median(col[(C==4)&(X[:,1]<1.60)],0);tone=tone*.88+lum(tone)*.12
for c,mv in med.items(): base[C==c]*=(tone/mv)**(.9 if c in(3,5) else .95)
base=base*(1.0+.05*(fbm(X*28,3,30)-.45)[:,None])
base*=1-np.clip(red,0,1)[:,None]*np.array([.02,.16,.17]);base*=1-(vein**1.5)[:,None]*np.array([.06,.022,.0]);base*=1-np.clip(cre,0,1)[:,None]*np.array([.12,.2,.2])
base*=1-np.exp(-(cell/.16)**2)[:,None]*.05;base*=1-cavi[:,None]*np.array([.04,.06,.065])
tan=ss(-.2,.9,-(NN@palmN))*(handc|armc);base*=1-tan[:,None]*np.array([.03,.055,.07]);pal=ss(.1,.6,NN@palmN)*handc;base=base*(1-pal[:,None]*.35)+pal[:,None]*.35*np.array([.74,.50,.40])*np.clip(l/np.median(l[handc]),.75,1.2)[:,None]
tp_=tape[:,None];base=base*(1-tp_)+tp_*np.array([.86,.84,.79])*(.86+.22*noise(X*900,50)[:,None])
def dil(img,m,it=14):
    img=img.copy();m=m.copy()
    for _ in range(it):
        S=np.zeros_like(img);n_=np.zeros(m.shape,np.float32)
        for dy,dx in((0,1),(0,-1),(1,0),(-1,0),(1,1),(1,-1),(-1,1),(-1,-1)):
            ms=np.roll(m,(dy,dx),(0,1));S+=np.roll(img,(dy,dx),(0,1))*(ms[...,None] if img.ndim==3 else ms);n_+=ms
        new=(~m)&(n_>0);img[new]=(S[new].T/n_[new]).T;m|=new
    return img
alb=np.zeros((SZ,SZ,3),np.float32);alb[mask]=base;alb=dil(alb,mask);alb[alb.sum(2)==0]=tone
det=np.zeros((SZ,SZ,3),np.float32);det[...,0]=nx/1.2*.5+.5;det[...,1]=ny/1.2*.5+.5;det[...,2]=put(np.clip(vein,0,1));mk=ok;det=dil(np.where(mk[...,None],det,0),mk);det[det.sum(2)==0]=[.5,.5,0]
if __name__=='__main__':
    im=Image.fromarray((np.clip(alb,0,1)*255).astype(np.uint8));k=SZ/2048;eye=Image.open(D_+'ara/package/assets/textures/eyes_brown.png').convert('RGB').resize((int(280*k),)*2,Image.LANCZOS);im.paste(eye,tuple(int(v) for v in EYE));im.save('skin.png');Image.fromarray((np.clip(det,0,1)*255+.5).astype(np.uint8)).save('detail.png')
    Image.open('skin.png').save('skin.webp',quality=82,method=6);Image.open('detail.png').save('detail.webp',quality=86,method=6)
    import os;print({f:os.path.getsize(f) for f in('skin.webp','detail.webp')},'tone',tone)
