import os,struct,json,gzip,zipfile,io,numpy as np
D=os.environ.get('CLIMBER_SRC','./climber-src').rstrip('/')+'/';A=D+'ara/package/assets/'
T={'Uint32Array':'<u4','Float32Array':'<f4','Uint8Array':'u1','Uint16Array':'<u2','Int32Array':'<i4','Int16Array':'<i2'}
def pack(f):
    b=gzip.open(A+f,'rb').read();n=struct.unpack_from('<I',b,4)[0];h=json.loads(b[8:8+n]);base=8+n
    base=(base+3)//4*4 if not all((base+a['offset'])%4==0 for a in h['arrays'][:1]) else base
    return h['meta'],{a['name']:np.frombuffer(b,T[a['type']],a['length'],base+a['offset']).copy() for a in h['arrays']}
Z=zipfile.ZipFile(D+'mh/makehuman/data/targets.npz')
def target(n):
    g=lambda k:np.load(io.BytesIO(Z.read(f'targets/{n}.{k}.npy')))
    return g('index'),g('vector').astype(np.float64)
META,BASE=pack('base.pack')
def verts():
    k=[x for x in BASE if 'os' in x.lower() or 'vert' in x.lower()];return BASE
class Shape:
    def __init__(s,V): s.v=V.copy()
    def add(s,n,w):
        i,d=target(n)
        s.v[i]+=d*1e-3*w;return s
def fit(meta,arr,V):
    r=arr['refs'].reshape(-1,3);w=arr['weights'].reshape(-1,3);o=arr['offsets'].reshape(-1,3)
    s=[abs(V[a][k]-V[b][k])/d for k,(a,b,d) in enumerate(meta['scale'])]
    return (V[r]*w[...,None]).sum(1)+o*np.array(s)
