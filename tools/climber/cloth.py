from parts import *
x,y,z=P.T;ax=np.abs(x)
# ---- racerback top. field > 0 inside, in metres to the hem
torso=wt('spine1','spine2','chest','upper','pelvis','clavL','clavR','neck')
# smooth outlines as width limits per height, front and back blended by facing
fr=ss(-.045,.035,z)       # 0 back .. 1 front
def poly(pts,v): a=np.array(pts);return np.interp(v,a[:,0],a[:,1])
armF=poly([(.95,.40),(1.20,.40),(1.235,.215),(1.30,.150),(1.38,.122),(1.46,.118),(1.56,.120)],y)
armB=poly([(.95,.40),(1.17,.40),(1.205,.190),(1.26,.108),(1.32,.066),(1.38,.062),(1.43,.088),(1.48,.116),(1.56,.120)],y)
neckF=poly([(.0,1.345),(.03,1.352),(.055,1.39),(.070,1.45),(.076,1.60),(.4,1.62)],ax)
neckB=poly([(.0,1.375),(.02,1.385),(.045,1.415),(.064,1.46),(.074,1.60),(.4,1.62)],ax)
arm=armF*fr+armB*(1-fr);neck=neckF*fr+neckB*(1-fr)
TOP=np.minimum.reduce([(arm-ax)*.9,(neck-y)*.8,y-.985]);TOP=np.where(torso<.35,-.03,TOP)
TOP=smooth(TOP[:,None],E,2,.4)[:,0]
# ---- shorts: waistband to just above the knee
def legt(s):
    H,Kn=R('upperleg01.'+s),R('lowerleg01.'+s);t,*_=seg(H,Kn);return t
tl=np.where(x>0,legt('L'),legt('R'));legw=wt('thigh1L','thigh1R','thigh2L','thigh2R','pelvis','spine1','shin1L','shin1R')
SHORT=np.minimum((.845-tl)*.43,1.035-y);SHORT=np.where(legw<.4,-.03,SHORT)
SHORT=np.where(wt('uarm1L','uarm1R','uarm2L','uarm2R','farm1L','farm1R','farm2L','farm2R','handL','handR')>.02,-.05,SHORT)
def shell(field,mat,offset,it,flexk):
    keep=(field[F]>-.022).any(1)&(field[F]>-.06).all(1);f=F[keep];used=np.unique(f);re=-np.ones(len(P),int);re[used]=np.arange(len(used));f=re[f]
    e=neighbours(f,len(used));X=P[used].copy();n0=N[used]
    # open edges and their neighbours stay put, or a narrow strap would shrink sideways
    he=np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,3]],f[:,[3,0]]]),1);ue,ct=np.unique(he,axis=0,return_counts=True);rim=np.zeros(len(used),bool);rim[ue[ct==1].ravel()]=True
    if mat==1:
        r2=rim.copy();r2[e[rim[e[:,0]],1]]=True;inner=~r2
    else: inner=np.ones(len(used),bool)
    X=smooth(X,e,it,.5,inner)
    # keep the cloth outside the body: push out along the normal to at least `offset`
    off=offset[used] if hasattr(offset,'__len__') else np.full(len(used),offset)
    for _ in range(3):
        d=((X-P[used])*n0).sum(1);X+=n0*np.maximum(off-d,0)[:,None];X=smooth(X,e,1,.35,inner)
    d=((X-P[used])*n0).sum(1);X+=n0*np.maximum(off-d,0)[:,None]
    w=smooth(PW[used],e,3,.5);w/=w.sum(1,keepdims=True)
    return dict(P=X,F=f,FU=FU[keep],W=w,D=(D[used] if mat==1 else smooth(D[used],e,3,.5))*flexk,g=field[used],mat=mat,ids=top2[used],iw=tw[used])
topoff=.0058+.004*ss(1.10,1.0,y)+.0038*ss(1.38,1.46,y)
shortoff=.004+.017*ss(.12,.85,tl)+.003*ss(1.03,.95,y)
SH_TOP=shell(TOP,1,topoff,4,1.04);SH_SHORT=shell(SHORT,2,shortoff,14,.35)
# body faces safely under cloth, feet inside shoes, and the inside of the mouth are never seen
hid=((TOP[F]>.0045).all(1))|((SHORT[F]>.008).all(1))
isl_mouth=(U[FU][:,:,0].min(1)>.755)&(U[FU][:,:,1].max(1)<.145);isl_eye=(U[FU][:,:,0].max(1)<.155)&(U[FU][:,:,1].min(1)>.54)&(U[FU][:,:,1].max(1)<.64)
feet=(wt('footL','footR','toeL','toeR')[F]>.5).all(1)&(P[F][:,:,1].max(1)<.062)
BODYF=~(hid|isl_mouth|isl_eye|feet)
# ---- climbing shoe: snug sections around the foot, squared to a sole, pinched to the big toe and turned down
def shoe(s):
    An=R('foot.'+s);sg=1 if s=='L' else -1;w=wt('foot'+s,'toe'+s,'shin2'+s);V_=P[(w>.6)&(P[:,1]<.13)]
    big=R('toe1-1.'+s);mid=R('toe3-1.'+s);heel=V_[V_[:,2].argmin()];ax_=nrm(np.array([(big[0]*.6+mid[0]*.4)-heel[0],0,(big[2]+mid[2])/2-heel[2]]));lat=np.array([ax_[2],0,-ax_[0]])
    o=np.array([heel[0],0,heel[2]]);q=V_-o;S_=q@ax_;X_=q@lat;Y_=q[:,1];L=S_.max()-.010
    ns,nt=30,28;rows=[];uv=[];sp=np.concatenate([[.0],np.linspace(0,1,ns-2)**.96,[1.]])
    th=np.linspace(0,2*np.pi,nt,endpoint=False)                     # 0 = lateral side, pi/2 = up
    prof=np.zeros((ns,nt,2));cen=np.zeros((ns,2))
    for i,u in enumerate(sp):
        s0=-.004+u*(L+.004);k=abs(S_-s0)<.013;pts=np.c_[X_[k],Y_[k]] if k.sum()>8 else np.c_[X_[abs(S_-s0)<.03],Y_[abs(S_-s0)<.03]]
        top=np.interp(s0,[0,.03,.075,.10,.13,.17,L],[.082,.084,.086,.082,.074,.056,.034]);pts=pts[pts[:,1]<top] if (pts[:,1]<top).sum()>6 else pts
        cx=(pts[:,0].min()+pts[:,0].max())/2;cy=min(top,pts[:,1].max())*.5;cen[i]=cx,cy
        for j,t in enumerate(th):
            d=np.array([np.cos(t),np.sin(t)]);prof[i,j]=[((pts-[cx,cy])@d).max(),0]   # support function: hull, so toes vanish
    r=prof[:,:,0]
    for _ in range(3):
        r=(r+np.roll(r,1,1)+np.roll(r,-1,1))/3*.6+r*.4;r[1:-1]=(r[:-2]+r[2:]+2*r[1:-1])/4*.7+r[1:-1]*.3
    cen[1:-1]=(cen[:-2]+cen[2:]+2*cen[1:-1])/4
    out=[]
    for i,u in enumerate(sp):
        s0=-.006+u*(L+.010);end=min(u/.10,1);end=(1-(1-end)**2)**.5;e2=min((1-u)/.20,1);e2=(1-(1-e2)**2.2)**.5;k=max(.05,min(end,e2)) if i not in(0,ns-1) else .02
        for j,t in enumerate(th):
            # point on the hull from the support function and its derivative
            dr=(r[i,(j+1)%nt]-r[i,j-1])/(4*np.pi/nt);c,sn=np.cos(t),np.sin(t);X=(r[i,j]+.003)*c-dr*sn;Y=(r[i,j]+.003)*sn+dr*c
            X*=k;Y*=(k*.75+.25)
            yy=cen[i,1]+Y;yy=max(yy,.0015+.004*u*u*0);pinch=.020*ss(.72,1.,u);xx=cen[i,0]+X-0*pinch
            bigside=-1 if True else 1
            xl=xx*(-sg*-1);  # lateral positive
            down=-.010*ss(.62,1.,u)*1+.006*g(u,.45,.16)*(1 if yy<.02 else .3)
            out.append(o+ax_*s0+lat*(xx+(-sg)*0)+np.array([0,yy+down,0]));uv.append((u,j/nt))
    X=np.array(out);f=[];fu=[];uv=np.array(uv)
    uv2=np.concatenate([uv,np.c_[sp,np.ones(ns)]])                  # seam column
    for i in range(ns-1):
        for j in range(nt):
            a,b=i*nt+j,i*nt+(j+1)%nt;c,d=a+nt,b+nt;ua=[i*nt+j,(i*nt+j+1) if j<nt-1 else ns*nt+i];uc=[a+nt,(a+nt+1) if j<nt-1 else ns*nt+i+1]
            f.append([a,c,d,b]);fu.append([ua[0],uc[0],uc[1],ua[1]])
    f=np.array(f);fu=np.array(fu)
    n=normals(X,f)
    if ((X-X.mean(0))*n).sum(1).mean()<0: f=f[:,::-1];fu=fu[:,::-1]
    w=np.zeros((len(X),len(BONES)));t=ss(.62,.80,uv[:,0]);w[:,BI['toe'+s]]=t;w[:,BI['foot'+s]]=1-t
    lo=ss(.055,.095,X[:,1])*ss(.55,.3,uv[:,0])*.35;w*=1-lo[:,None];w[:,BI['shin2'+s]]+=lo
    return dict(P=X,F=f,FU=fu,uv=uv2,W=w,D=np.zeros_like(X),g=np.full(len(X),.05),mat=3,ids=np.zeros((len(X),2),int),iw=np.zeros((len(X),2)))
SHOES=[shoe('L'),shoe('R')]
# ---- chalk bag on the back of the belt
def lathe(prof,nt,o,mat,bone,tilt=0):
    prof=np.array(prof);ns=len(prof);th=np.linspace(0,2*np.pi,nt,endpoint=False);X=[];uv=[]
    for i,(r_,h) in enumerate(prof):
        for j,t in enumerate(th): X.append([r_*np.cos(t),h,r_*np.sin(t)*.82]);uv.append((i/(ns-1),j/nt))
    X=np.array(X);c,s_=np.cos(tilt),np.sin(tilt);X=np.c_[X[:,0],X[:,1]*c-X[:,2]*s_,X[:,1]*s_+X[:,2]*c]+o;uv=np.array(uv);uv2=np.concatenate([uv,np.c_[np.linspace(0,1,ns),np.ones(ns)]]);f=[];fu=[]
    for i in range(ns-1):
        for j in range(nt):
            a,b=i*nt+j,i*nt+(j+1)%nt;f.append([a,a+nt,b+nt,b]);fu.append([a,a+nt,(a+nt+1) if j<nt-1 else ns*nt+i+1,(a+1) if j<nt-1 else ns*nt+i])
    w=np.zeros((len(X),len(BONES)));w[:,BI[bone]]=1
    return dict(P=X,F=np.array(f),FU=np.array(fu),uv=uv2,W=w,D=np.zeros_like(X),g=np.full(len(X),.05),mat=mat,ids=np.zeros((len(X),2),int),iw=np.zeros((len(X),2)))
bk=P[(abs(P[:,0])<.03)&(abs(P[:,1]-1.0)<.02)][:,2].min()
BAG=lathe([(.004,-.120),(.030,-.119),(.046,-.108),(.053,-.080),(.054,-.045),(.050,-.016),(.050,-.004),(.055,.003),(.057,.010),(.052,.016),(.044,.011),(.040,-.02),(.034,-.06),(.004,-.065)],20,np.array([0,.962,bk-.056]),4,'pelvis',-.10)
# ---- eyes
em,ea=pack('proxies/eyes_high-poly.pack');EP=M(fit(em,ea,Vb));EF=ea['faceVerts'].reshape(-1,4).astype(int);EFU=ea['faceUVs'].reshape(-1,4).astype(int);EU=ea['uvs'].reshape(-1,2).astype(float)
ew=np.zeros((len(EP),len(BONES)));ew[:,BI['head']]=1
EYES=dict(P=EP,F=EF,FU=EFU,uv=EU,W=ew,D=np.zeros_like(EP),g=np.full(len(EP),.05),mat=5,ids=np.zeros((len(EP),2),int),iw=np.zeros((len(EP),2)))
if __name__=='__main__':
    print('body faces',BODYF.sum(),'top',len(SH_TOP['F']),'shorts',len(SH_SHORT['F']),'shoe',len(SHOES[0]['F']),'eye',len(EF),'maxflex',np.linalg.norm(D,axis=1).max())
    out=[]
    for nm,k,col in(('rest',0,0),('flex',1,0)):
        vs=[P+D*k*(np.take_along_axis(A,top2,1).max(1)[:,None]>0)];fs=[F[BODYF]];o=len(P);cs=[np.tile([.79,.62,.52],(len(P),1))]
        for q,c in((SH_TOP,(.13,.2,.27)),(SH_SHORT,(.2,.19,.18)),(SHOES[0],(.75,.28,.13)),(SHOES[1],(.75,.28,.13)),(BAG,(.85,.6,.2)),(EYES,(.9,.9,.9))):
            f=q['F'];f=f[(q['g'][f]>-.002).all(1)] ;vs.append(q['P']+q['D']*k);fs.append(f+o);o+=len(q['P']);cs.append(np.tile(c,(len(q['P']),1)))
        out.append(dict(name=nm,v=np.round(np.concatenate(vs),5).ravel().tolist(),f=np.concatenate(fs).ravel().tolist(),c=np.round(np.concatenate(cs),3).ravel().tolist()))
    json.dump(out,open('dressed.json','w'))
