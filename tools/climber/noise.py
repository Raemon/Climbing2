import numpy as np
def h3(i,j,k,s=0):
    h=(i*374761393+j*668265263+k*2147483647+s*1274126177)&0xffffffff;h=((h^(h>>13))*1274126177)&0xffffffff;return ((h^(h>>16))&0xffff)/65535.
def noise(p,s=0):
    f=np.floor(p).astype(np.int64);t=p-f;t=t*t*(3-2*t);r=0
    for a in(0,1):
        for b in(0,1):
            for c in(0,1): r=r+h3(f[...,0]+a,f[...,1]+b,f[...,2]+c,s)*np.where(a,t[...,0],1-t[...,0])*np.where(b,t[...,1],1-t[...,1])*np.where(c,t[...,2],1-t[...,2])
    return r
def fbm(p,o=4,s=0): return sum(noise(p*2**i,s+i)*.5**(i+1) for i in range(o))
