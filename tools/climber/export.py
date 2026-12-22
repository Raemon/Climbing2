from atlas import *
# ---- one cage: body, top, shorts, shoes, bag, eyes
fld=np.maximum(TOP,SHORT)
palm=np.zeros(len(P));armt=np.zeros(len(P))
for s in'LR':
    pn,_=PALM[s];w=wt('hand'+s,*[f'f{i}{j}{s}' for i in range(1,6) for j in range(1,4)]);fg=wt(*[f'f{i}{j}{s}' for i in range(1,6) for j in range(1,4)])
    palm+=np.clip(w*ss(-.35,.45,N@pn)*.9+fg*.45,0,1)
    t,*_=seg(R('lowerarm01.'+s),R('wrist.'+s));armt=np.where(wt(*FA(s),'hand'+s,'uarm3'+s)>.3,np.clip(t,0,1.25),armt)
for s in'LR': armt=np.where(wt('hand'+s,*[f'f{i}{j}{s}' for i in range(1,6) for j in range(1,4)])>.62,np.maximum(armt,1.0),armt)
armt=np.where(wt('head')>.55,-1,armt)
parts=[dict(P=P,F=F[BODYF],AUV=AUV[BODYF],W=PW,D=D,g=fld,mat=0,ids=top2,iw=tw*np.clip(tot,0,1)[:,None],k=palm,a=armt)]
EB=(EYE[0]/SZ,EYE[1]/SZ,280/2048)
for q_ in(SH_TOP,SH_SHORT,*SHOES,BAG,EYES):
    if 'uv' in q_: au=q_['uv'][q_['FU']].copy()
    else: au=np.stack([q_['P'][q_['F']][...,0]*1.0,q_['P'][q_['F']][...,1]],-1)
    if q_['mat']==5: au=au*EB[2]+np.array(EB[:2])*[1,1];au[...,1]=EB[1]+EB[2]-(au[...,1]-EB[1])
    parts.append(dict(q_,AUV=au,k=np.zeros(len(q_['P'])),a=np.where(q_['mat']==5,-1.,0.)*np.ones(len(q_['P']))))
Ps,Fs,Us,FUs,Ws,Ds,gs,ms,ids_,iws,ks,as_=[],[],[],[],[],[],[],[],[],[],[],[];vo=uo=0
for q_ in parts:
    used=np.unique(q_['F']);re=-np.ones(len(q_['P']),int);re[used]=np.arange(len(used));f=re[q_['F']]
    # weld uvs per vertex
    n=len(f);key=np.c_[f.ravel(),np.round(q_['AUV'].reshape(-1,2)*16384).astype(int)];uq,inv=np.unique(key,axis=0,return_inverse=True)
    Us.append(uq);FUs.append(inv.reshape(-1,4)+uo);uo+=len(uq)
    Ps.append(q_['P'][used]);Fs.append(f+vo);Ws.append(q_['W'][used]);Ds.append(q_['D'][used]);gs.append(q_['g'][used]);ms+= [q_['mat']]*n;ids_.append(q_['ids'][used]);iws.append(q_['iw'][used]);ks.append(q_['k'][used]);as_.append(q_['a'][used]);vo+=len(used)
c=np.concatenate;Pa,Fa,FUa,Wa,Da,ga,ia,iwa,ka,aa=c(Ps),c(Fs),c(FUs),c(Ws),c(Ds),c(gs),c(ids_),c(iws),c(ks),c(as_);Ua=c(Us)[:,1:]
print('verts',len(Pa),'faces',len(Fa),'uvs',len(Ua),'bones',len(BONES));assert len(Ua)<65536
o4=np.argsort(-Wa,1)[:,:4];w4=np.take_along_axis(Wa,o4,1);w4/=w4.sum(1,keepdims=True)
lo,hi=Pa.min(0),Pa.max(0);dm=np.abs(Da).max()
arr=dict(pos=np.round((Pa-lo)/(hi-lo)*65535).astype('<u2'),face=Fa.astype('<u2'),faceUV=FUa.astype('<u2'),uv=np.clip(Ua,-32768,32767).astype('<i2'),bone=o4.astype('u1'),weight=np.round(w4*255).astype('u1'),flex=np.round(Da/dm*127).astype('i1'),mus=ia.astype('u1'),musW=np.round(np.clip(iwa,0,1)*255).astype('u1'),field=np.round(np.clip(ga,-.0635,.0635)*2000).astype('i1'),chalk=np.round(ka*255).astype('u1'),arm=np.round(np.clip(aa,-1,1.27)*100).astype('i1'),mat=np.array(ms,'u1'))
# ---- hair and eyebrows: alpha-tested cards that ride on the head
hm,ha=pack('proxies/hair_short04.pack');HP=M(fit(hm,ha,Vb));HF=ha['faceVerts'].reshape(-1,4).astype(int);HU=ha['uvs'].reshape(-1,2)[ha['faceUVs'].reshape(-1,4).astype(int)]
bones=[];src={'pelvis':'root','spine1':'spine05','spine2':'spine04','chest':'spine02','upper':'spine01','neck':'neck01','head':'head'}
def srcname(b):
    if b in src: return src[b]
    s=b[-1];n=b[:-1]
    return {'clav':'clavicle','hand':'wrist','thigh1':'upperleg01','thigh2':'upperleg02','shin1':'lowerleg01','shin2':'lowerleg02','foot':'foot','toe':'toe1-1'}.get(n,f'finger{n[1]}-{n[2]}')+'.'+s
def pivot(b):
    if b[:4] in TW:
        a,e=(('upperarm01.','lowerarm01.') if b[:4]=='uarm' else ('lowerarm01.','wrist.'));A0,E0=R(a+b[-1]),R(e+b[-1]);return A0+(E0-A0)*(0 if b[4]=='1' else TW[b[:4]][int(b[4])-1])
    if b[:3]=='toe': return (R('toe1-1.'+b[-1])+R('toe3-1.'+b[-1]))/2
    return R(srcname(b))
rnd=lambda v:[round(float(x),5) for x in v]
head_=dict(verts=len(Pa),faces=len(Fa),uvs=len(Ua),lo=rnd(lo),hi=rnd(hi),flexScale=float(dm),uvScale=1/16384,bones=[[b,rnd(pivot(b))] for b in BONES],twist=TW,groups=GROUPS,
 joints={**{f'tip{i}{s}':rnd(J[f'finger{i}-3.{s}____tail']) for i in range(1,6) for s in'LR'},**{f'shoulder{s}':rnd(R('upperarm01.'+s)) for s in'LR'},**{f'eye{s}':rnd(R('eye.'+s)) for s in'LR'}},palm={s:rnd(PALM[s][0]) for s in'LR'},thumb={s:rnd(PALM[s][1]) for s in'LR'})
off=0;blob=b'';head_['arrays']={}
for k,v in arr.items():
    b=v.tobytes();b+=b'\0'*((4-len(b)%4)%4);head_['arrays'][k]=[v.dtype.str[1:],off,int(v.size)];off+=len(b);blob+=b
h=json.dumps(head_,separators=(',',':')).encode();h+=b' '*((4-len(h)%4)%4)
out=struct.pack('<I',len(h))+h+blob
import base64;A_=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../assets/climber.json');json.dump({'about':'Climber mesh, rig and muscle data derived from MakeHuman assets (CC0 1.0)','data':base64.b64encode(out).decode()},open(A_,'w'),separators=(',',':'))
print('bytes',len(out),'gz',len(gzip.compress(out)))
