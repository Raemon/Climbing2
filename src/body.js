// The climber: loads the baked anatomical cage, subdivides it to a smooth body, and shades skin, cloth and rubber in one draw.
// Mesh, skin and rig derive from MakeHuman assets, released as CC0 1.0 (makehumancommunity.org).
import * as THREE from 'three';
import { time } from './gfx.js';
import { V } from './maths.js';

const TYPES = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, i2: Int16Array };

export function parseClimber(buffer) {
  const n = new DataView(buffer).getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n))),
    a = {};
  for (const [k, [t, off, len]] of Object.entries(head.arrays)) a[k] = new TYPES[t](buffer, 4 + n + off, len);
  return { head, a };
}

// ---- Catmull-Clark on the quad cage. Positions follow the smooth-surface rule, everything else is averaged along with them.
function subdivide(M) {
  const { nv, nf, face, faceUV, uv, mat, attr, stride } = M,
    S = stride,
    P = 6; // the first 6 channels are smoothed: position and flex offset
  const edges = new Map(),
    uvEdges = new Map(),
    eV = [],
    eF = [],
    uE = [];
  const key = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a);
  const faceEdge = new Int32Array(nf * 4),
    faceUvEdge = new Int32Array(nf * 4);
  for (let f = 0; f < nf; f++)
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k,
        j = f * 4 + ((k + 1) % 4);
      let q = key(face[i], face[j]),
        e = edges.get(q);
      if (e === undefined) {
        e = eV.length / 2;
        edges.set(q, e);
        eV.push(face[i], face[j]);
        eF.push(f, -1);
      } else eF[e * 2 + 1] = f;
      faceEdge[i] = e;
      q = key(faceUV[i], faceUV[j]);
      e = uvEdges.get(q);
      if (e === undefined) {
        e = uE.length / 3;
        uvEdges.set(q, e);
        uE.push(faceUV[i], faceUV[j], faceEdge[i]);
      }
      faceUvEdge[i] = e;
    }
  const ne = eV.length / 2,
    nuE = uE.length / 3,
    nu = uv.length / 2,
    NV = nv + ne + nf,
    out = new Float32Array(NV * S);
  const fo = (nv + ne) * S;
  for (let f = 0; f < nf; f++)
    for (let c = 0; c < S; c++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += attr[face[f * 4 + k] * S + c];
      out[fo + f * S + c] = s / 4;
    }
  const cnt = new Uint8Array(nv),
    border = new Uint8Array(nv),
    Q = new Float32Array(nv * P),
    Rr = new Float32Array(nv * P),
    Bd = new Float32Array(nv * P);
  for (let f = 0; f < nf; f++)
    for (let k = 0; k < 4; k++) {
      const v = face[f * 4 + k];
      cnt[v]++;
      for (let c = 0; c < P; c++) Q[v * P + c] += out[fo + f * S + c];
    }
  const ec = new Uint8Array(nv);
  for (let e = 0; e < ne; e++) {
    const a = eV[e * 2],
      b = eV[e * 2 + 1],
      f1 = eF[e * 2],
      f2 = eF[e * 2 + 1],
      o = (nv + e) * S,
      inner = f2 >= 0;
    ec[a]++;
    ec[b]++;
    if (!inner) {
      border[a]++;
      border[b]++;
    }
    for (let c = 0; c < S; c++) {
      const m = (attr[a * S + c] + attr[b * S + c]) / 2;
      out[o + c] = m;
      if (c < P) {
        if (inner) out[o + c] = m / 2 + (out[fo + f1 * S + c] + out[fo + f2 * S + c]) / 4;
        else {
          Bd[a * P + c] += attr[b * S + c];
          Bd[b * P + c] += attr[a * S + c];
        }
        Rr[a * P + c] += m;
        Rr[b * P + c] += m;
      }
    }
  }
  for (let v = 0; v < nv; v++)
    for (let c = 0; c < S; c++) {
      const s = attr[v * S + c];
      let r = s;
      if (c < P) {
        const n = cnt[v];
        if (border[v] >= 2) r = s * 0.75 + Bd[v * P + c] / (4 * border[v]);
        else if (n > 2) r = (Q[v * P + c] / n + (2 * Rr[v * P + c]) / ec[v] + (n - 3) * s) / n;
      }
      out[v * S + c] = r;
    }
  const NU = nu + nuE + nf,
    UV = new Float32Array(NU * 2),
    uvV = new Uint32Array(NU);
  UV.set(uv);
  uvV.set(M.uvV);
  for (let e = 0; e < nuE; e++) {
    const a = uE[e * 3],
      b = uE[e * 3 + 1],
      o = nu + e;
    UV[o * 2] = (uv[a * 2] + uv[b * 2]) / 2;
    UV[o * 2 + 1] = (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2;
    uvV[o] = nv + uE[e * 3 + 2];
  }
  const F2 = new Uint32Array(nf * 16),
    FU = new Uint32Array(nf * 16),
    M2 = new Uint8Array(nf * 4);
  for (let f = 0; f < nf; f++) {
    const o = nu + nuE + f;
    let a = 0,
      b = 0;
    for (let k = 0; k < 4; k++) {
      a += uv[faceUV[f * 4 + k] * 2];
      b += uv[faceUV[f * 4 + k] * 2 + 1];
    }
    UV[o * 2] = a / 4;
    UV[o * 2 + 1] = b / 4;
    uvV[o] = nv + ne + f;
    for (let k = 0; k < 4; k++) {
      const p = (k + 3) % 4,
        w = (f * 4 + k) * 4;
      M2[f * 4 + k] = mat[f];
      F2[w] = face[f * 4 + k];
      F2[w + 1] = nv + faceEdge[f * 4 + k];
      F2[w + 2] = nv + ne + f;
      F2[w + 3] = nv + faceEdge[f * 4 + p];
      FU[w] = faceUV[f * 4 + k];
      FU[w + 1] = nu + faceUvEdge[f * 4 + k];
      FU[w + 2] = o;
      FU[w + 3] = nu + faceUvEdge[f * 4 + p];
    }
  }
  return { nv: NV, nf: nf * 4, face: F2, faceUV: FU, uv: UV, uvV, mat: M2, attr: out, stride: S };
}

export function buildGeometry({ head, a }, smooth = true) {
  const NB = head.bones.length,
    NG = head.groups.length,
    S = 9 + NB + NG,
    nv = head.verts,
    attr = new Float32Array(nv * S),
    G = 9 + NB;
  for (let v = 0; v < nv; v++) {
    const o = v * S;
    for (let c = 0; c < 3; c++) {
      attr[o + c] = head.lo[c] + (a.pos[v * 3 + c] / 65535) * (head.hi[c] - head.lo[c]);
      attr[o + 3 + c] = (a.flex[v * 3 + c] / 127) * head.flexScale;
    }
    attr[o + 6] = a.field[v] / 2000;
    attr[o + 7] = a.chalk[v] / 255;
    attr[o + 8] = a.arm[v] / 100;
    for (let k = 0; k < 4; k++) attr[o + 9 + a.bone[v * 4 + k]] += a.weight[v * 4 + k] / 255;
    for (let k = 0; k < 2; k++) attr[o + G + a.mus[v * 2 + k]] += a.musW[v * 2 + k] / 255;
  }
  const uvV = new Uint32Array(head.uvs);
  for (let i = 0; i < a.face.length; i++) uvV[a.faceUV[i]] = a.face[i];
  let M = {
    nv,
    nf: head.faces,
    face: a.face,
    faceUV: a.faceUV,
    uv: Float32Array.from(a.uv, x => x * head.uvScale),
    uvV,
    mat: a.mat,
    attr,
    stride: S,
  };
  if (smooth) M = subdivide(M);
  // smooth normals, relaxed and contracted
  const normals = k => {
    const n = new Float32Array(M.nv * 3),
      p = (v, c) => M.attr[v * S + c] + k * M.attr[v * S + 3 + c];
    for (let f = 0; f < M.nf; f++) {
      const [A, B, C, D] = [0, 1, 2, 3].map(i => M.face[f * 4 + i]),
        x1 = p(C, 0) - p(A, 0),
        y1 = p(C, 1) - p(A, 1),
        z1 = p(C, 2) - p(A, 2),
        x2 = p(D, 0) - p(B, 0),
        y2 = p(D, 1) - p(B, 1),
        z2 = p(D, 2) - p(B, 2);
      const nx = y1 * z2 - z1 * y2,
        ny = z1 * x2 - x1 * z2,
        nz = x1 * y2 - y1 * x2;
      for (const v of [A, B, C, D]) {
        n[v * 3] += nx;
        n[v * 3 + 1] += ny;
        n[v * 3 + 2] += nz;
      }
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l;
      n[i + 1] /= l;
      n[i + 2] /= l;
    }
    return n;
  };
  const n0 = normals(0),
    n1 = normals(1),
    N = M.uvV.length;
  // curvature of the lightly contracted surface: grooves between muscle bellies come out negative, ridges positive
  let cav = new Float32Array(M.nv);
  {
    const c = new Float32Array(M.nv),
      P = (v, k) => M.attr[v * S + k] + 0.7 * M.attr[v * S + 3 + k];
    for (let f = 0; f < M.nf; f++)
      for (let k = 0; k < 4; k++) {
        const a = M.face[f * 4 + k],
          b = M.face[f * 4 + ((k + 1) % 4)],
          dx = P(b, 0) - P(a, 0),
          dy = P(b, 1) - P(a, 1),
          dz = P(b, 2) - P(a, 2),
          l2 = dx * dx + dy * dy + dz * dz + 1e-9;
        cav[a] -= (dx * n1[a * 3] + dy * n1[a * 3 + 1] + dz * n1[a * 3 + 2]) / l2;
        cav[b] += (dx * n1[b * 3] + dy * n1[b * 3 + 1] + dz * n1[b * 3 + 2]) / l2;
        c[a]++;
        c[b]++;
      }
    for (let v = 0; v < M.nv; v++) cav[v] /= c[v] || 1;
    for (let it = 0; it < 3; it++) {
      const s = new Float32Array(M.nv),
        n = new Uint8Array(M.nv);
      for (let f = 0; f < M.nf; f++)
        for (let k = 0; k < 4; k++) {
          const a = M.face[f * 4 + k],
            b = M.face[f * 4 + ((k + 1) % 4)];
          s[a] += cav[b];
          s[b] += cav[a];
          n[a]++;
          n[b]++;
        }
      cav = cav.map((x, v) => (n[v] ? x * 0.4 + (0.6 * s[v]) / n[v] : x));
    }
  }
  const F = (k, z) => (g[k] = new Float32Array(N * z)),
    g = {};
  const pos = F('position', 3),
    nor = F('normal', 3),
    uv = F('uv', 2),
    fx = F('aFlex', 3),
    fn = F('aFlexN', 3),
    mu = F('aMus', 4),
    cv = F('aCav', 1),
    info = F('aInfo', 4),
    si = new Uint8Array(N * 4),
    sw = F('w', 4);
  const mat = new Uint8Array(N);
  for (let f = 0; f < M.nf; f++) for (let k = 0; k < 4; k++) mat[M.faceUV[f * 4 + k]] = M.mat[f];
  const top = (o, n, k, I, W, at) => {
    let sum = 0;
    const used = [];
    for (let j = 0; j < k; j++) {
      let b = 0,
        bv = 0;
      for (let i = 0; i < n; i++) {
        const w = M.attr[o + i];
        if (w > bv && !used.includes(i)) {
          bv = w;
          b = i;
        }
      }
      used.push(b);
      I[at + j] = b;
      W[at + j] = bv;
      sum += bv;
    }
    return sum;
  };
  const mi = [0, 0],
    mw = [0, 0];
  for (let i = 0; i < N; i++) {
    const v = M.uvV[i],
      o = v * S;
    for (let c = 0; c < 3; c++) {
      pos[i * 3 + c] = M.attr[o + c];
      fx[i * 3 + c] = M.attr[o + 3 + c];
      nor[i * 3 + c] = n0[v * 3 + c];
      fn[i * 3 + c] = n1[v * 3 + c] - n0[v * 3 + c];
    }
    cv[i] = Math.max(-1, Math.min(1, cav[v] / 26));
    uv[i * 2] = M.uv[i * 2];
    uv[i * 2 + 1] = M.uv[i * 2 + 1];
    info.set([M.attr[o + 6], mat[i], M.attr[o + 7], M.attr[o + 8]], i * 4);
    const s = top(o + 9, NB, 4, si, sw, i * 4) || 1;
    for (let k = 0; k < 4; k++) sw[i * 4 + k] /= s;
    top(o + G, NG, 2, mi, mw, 0);
    mu.set([mi[0], mw[0], mi[1], mw[1]], i * 4);
  }
  const ix = new Uint32Array(M.nf * 6);
  for (let f = 0; f < M.nf; f++) {
    const q = f * 4,
      u = M.faceUV;
    ix.set([u[q], u[q + 1], u[q + 2], u[q], u[q + 2], u[q + 3]], f * 6);
  }
  const geo = new THREE.BufferGeometry();
  for (const [k, z] of [
    ['position', 3],
    ['normal', 3],
    ['uv', 2],
    ['aFlex', 3],
    ['aFlexN', 3],
    ['aMus', 4],
    ['aInfo', 4],
    ['aCav', 1],
  ])
    geo.setAttribute(k, new THREE.BufferAttribute(g[k], z));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  geo.setIndex(new THREE.BufferAttribute(ix, 1));
  return geo;
}

// ---- material
function climberMaterial(tex, detail, groups) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide, map: tex });
  const u = (m.userData.u = {
    uAct: { value: new Float32Array(groups) },
    uHide: { value: 0 },
    uPump: { value: new THREE.Vector2() },
    uChalk: { value: new THREE.Vector2(0.35, 0.35) },
    uSweat: { value: 0 },
    dTex: { value: detail },
    uT: time,
    uCr: { value: new THREE.Vector2() },
  });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
      attribute vec3 aFlex,aFlexN;attribute vec4 aMus,aInfo;attribute float aCav;varying float vCav;uniform float uAct[${groups}];varying vec4 vI;varying vec3 vR;varying float vFl,vSide;float fl(){return uAct[int(aMus.x+.5)]*aMus.y+uAct[int(aMus.z+.5)]*aMus.w;}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        'float flx=fl();vec3 objectNormal=normalize(normal+aFlexN*flx);',
      )
      .replace(
        '#include <begin_vertex>',
        'vec3 transformed=position+aFlex*flx;vI=aInfo;vCav=aCav;vR=position;vFl=flx;vSide=position.x>0.?0.:1.;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
      varying vec4 vI;varying vec3 vR;varying float vFl,vSide,vCav;uniform float uHide,uSweat,uT;uniform vec2 uPump,uChalk,uCr;uniform sampler2D dTex;
      float skinW,sheen;vec3 mN;
      float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
      float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}`,
      )
      .replace(
        '#include <map_fragment>',
        `
      int mt=int(vI.y+.5); float g=vI.x; if(uHide>.5&&vI.w<-.45)discard;
      skinW=0.;sheen=0.;mN=vec3(0.);float rgh=.8;vec3 c;
      float pump=mix(uPump.x,uPump.y,vSide),chk=mix(uChalk.x,uChalk.y,vSide);
      if(mt==0){
        c=texture2D(map,vMapUv).rgb;c=c*c*(c*.305306011+.682171111)+c*.012522878;skinW=1.;
        vec2 px=vec2(1./2048.);vec3 d=texture2D(dTex,vMapUv).rgb;float vx=texture2D(dTex,vMapUv+vec2(px.x*1.5,0.)).b-d.b,vy=texture2D(dTex,vMapUv+vec2(0.,px.y*1.5)).b-d.b;
        float vein=(.06+pump*.42)*(1.-.35*step(1.0,vI.w));
        mN.xy=(d.rg*2.-1.004)*1.2*(.85+.30*min(vFl,1.4))-vec2(vx,vy)*vein*3.4;
        c*=vec3(1.10,1.13,1.15);c*=1.+vec3(.06,-.03,-.035)*pump*smoothstep(.0,.3,vI.w); c*=mix(vec3(1.),vec3(.93,.98,1.03),d.b*d.b*(.12+pump*.5));
        {float cn=clamp(vCav,-1.,1.),ha=step(vI.w,1.)*step(-.5,vI.w);c*=1.+(min(cn,0.)*.55+max(cn-.15,0.)*.10)*ha*(.55+.45*min(vFl,1.));}   // shade gathers between muscle bellies as they harden
        rgh=mix(.56,.36,uSweat*(.6+.4*n3(vR*40.)));
        // sweatbands: cyan on the left wrist, coral on the right
        float bn=smoothstep(.80,.806,vI.w)*(1.-smoothstep(.985,.991,vI.w));
        if(bn>0.){float rib=sin(vI.w*520.),ed=smoothstep(.80,.825,vI.w)*(1.-smoothstep(.966,.991,vI.w));vec3 bc=mix(vec3(.030,.33,.42),vec3(.80,.13,.035),vSide);bc*=(.72+.28*rib)*(.85+.3*n3(vR*900.))*mix(.55,1.,ed);c=mix(c,bc,bn);skinW*=1.-bn;rgh=mix(rgh,.95,bn);mN.xy=mix(mN.xy,vec2(0.),bn);}
        // dust, thickest on the pads
        float ck=clamp(vI.z*(.55+chk)*1.25-.42+(n3(vR*170.)-.5)*.50+(n3(vR*900.)-.5)*.30,0.,1.)*smoothstep(0.,.15,chk);
        c=mix(c,vec3(.82,.80,.77),ck*.72);rgh=mix(rgh,.97,ck);skinW*=1.-ck*.6;
        c*=mix(1.,.42,smoothstep(-.016,.002,g));                                        // tucked shade beside a hem
      } else if(mt==1||mt==2){
        if(g<0.)discard;
        float w1=n3(vR*vec3(26.,9.,26.)),w2=n3(vR*vec3(60.,20.,60.)+7.);bool top=mt==1;
        vec3 q=vR*(top?1500.:950.);float we=sin(q.x+q.z)*sin(q.y)*(1.-smoothstep(.25,1.1,length(fwidth(q))));
        c=top?vec3(.030,.058,.088):vec3(.135,.118,.098);c*=.80+.28*w1+.16*we;
        if(!top){float gus=smoothstep(.012,.0,abs(abs(vR.x)-.045))*step(vR.y,.92);c*=1.-gus*.12;}
        float he=smoothstep(.013,.011,g),st=smoothstep(.0012,.0,abs(g-.0095))*step(.45,fract(vR.x*150.+vR.y*150.+vR.z*150.));c*=1.-he*.16;c=mix(c,c*2.2+.02,st*.6);c*=mix(.62,1.,smoothstep(0.,.0035,g));
        float belt=top?0.:smoothstep(.028,.026,g)*step(.98,vR.y);if(belt>0.){c=vec3(.42,.055,.025)*(.85+.15*sin(vR.x*1400.+vR.y*700.)*(1.-smoothstep(.0006,.002,fwidth(vR.x))));}
        rgh=.93;float k=top?.35:1.;vec3 e=vec3(.004,0.,0.);
        #define FO(p) (n3((p)*vec3(26.,9.,26.))*.6+n3((p)*vec3(60.,20.,60.)+7.)*.3)
        float f0=FO(vR);mN=vec3(FO(vR+e)-f0,FO(vR+e.yxy)-f0,FO(vR+e.yyx)-f0)*k*2.1;sheen=.5;
      } else if(mt==3){
        float s=vMapUv.x,t=vMapUv.y,up=sin(t*6.2832);bool sole=up<-.55;float rand_=max(smoothstep(-.02,-.06,up-.10*smoothstep(.7,1.,s)-.75*smoothstep(.80,.9,s)-.55*smoothstep(.16,.08,s)),0.);
        vec3 ru=vec3(.018,.018,.020)*(.8+.5*n3(vR*300.));c=mix(vec3(.55,.075,.022)*(.75+.45*n3(vR*600.)),ru,rand_);rgh=mix(.85,.55,rand_);
        float sb=max(smoothstep(.028,.024,abs(s-.44-.05*cos(t*6.2832))),smoothstep(.026,.022,abs(s-.60-.05*cos(t*6.2832))))*step(-.05,up);c=mix(c,vec3(.025,.026,.030)*(.7+.5*sin(vR.x*2200.)*.5+.3),sb);
        c*=mix(1.,.45,smoothstep(.02,.0,abs(rand_-.5))*.8);c=mix(c,vec3(.6,.58,.55),.25*n3(vR*70.)*rand_*step(s,.9));
      } else if(mt==4){
        float s=vMapUv.x;c=mix(vec3(.16,.030,.018),vec3(.62,.58,.52),step(.50,s));c*=.7+.45*n3(vR*(s>.5?700.:350.));if(s>.36&&s<.41)c=vec3(.42,.30,.10);if(s>.72)c=vec3(.9,.89,.87)*(.6+.4*n3(vR*300.));rgh=.95;sheen=.6;
      } else {c=texture2D(map,vMapUv).rgb;c=c*c;rgh=.06;}
      diffuseColor.rgb=c;`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rgh;')
      .replace(
        '#include <normal_fragment_maps>',
        `
      if(mt==0){ vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition);vec2 ux=dFdx(vMapUv),uy=dFdy(vMapUv);vec3 q1=cross(py,normal),q0=cross(normal,px);vec3 T=q1*ux.x+q0*uy.x,B=q1*ux.y+q0*uy.y;float dt=max(dot(T,T),dot(B,B));float sc=dt==0.?0.:inversesqrt(dt);
        normal=normalize(normal+(T*mN.x+B*mN.y)*sc*skinW*faceDirection); }
      else if(mt==1||mt==2) normal=normalize(normal-(mat3(viewMatrix)*mN)*.9);
      {vec3 vd=normalize(vViewPosition);normal=normalize(normal+vd*max(0.,.06-dot(normal,vd)));}`,
      )
      // never let a grazing highlight turn into a spark for the bloom to spread
      .replace(
        '#include <opaque_fragment>',
        'outgoingLight=clamp(outgoingLight,vec3(0.),vec3(3.2));\n#include <opaque_fragment>',
      )
      // light bleeds a little past the terminator through skin, red furthest
      .replace(
        '#include <lights_physical_pars_fragment>',
        THREE.ShaderChunk.lights_physical_pars_fragment.replace(
          'vec3 irradiance = dotNL * directLight.color;',
          `
        float ndl=dot(geometryNormal,directLight.direction);vec3 wr=vec3(.34,.15,.09)*skinW;vec3 sk=clamp((vec3(ndl)+wr)/((1.+wr)*(1.+wr*.6)),0.,1.);
        vec3 irradiance=mix(vec3(dotNL),sk,skinW)*directLight.color;float rim=pow(1.-saturate(dot(geometryNormal,geometryViewDir)),3.)*sheen;reflectedLight.directDiffuse+=rim*saturate(ndl+.3)*directLight.color*material.diffuseColor*.35;`,
        ),
      );
  };
  m.customProgramCacheKey = () => 'climber';
  return m;
}

export class ClimberBody {
  constructor(data, skin, detail, smooth) {
    this.data = data;
    this.head = data.head;
    const names = data.head.bones.map(b => b[0]);
    this.index = Object.fromEntries(names.map((n, i) => [n, i]));
    this.rest = Object.fromEntries(data.head.bones.map(([n, p]) => [n, V(...p)]));
    this.joint = Object.fromEntries(Object.entries(data.head.joints).map(([n, p]) => [n, V(...p)]));
    for (const t of [skin, detail]) {
      t.flipY = false;
      t.anisotropy = 8;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    }
    skin.colorSpace = THREE.NoColorSpace;
    this.material = climberMaterial(skin, detail, data.head.groups.length);
    this.u = this.material.userData.u;
    this.group = Object.fromEntries(data.head.groups.map((n, i) => [n, i]));
    // bones are flat: the pose solver writes each world matrix directly
    this.bones = names.map(n => {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false;
      b.name = n;
      return b;
    });
    this.mesh = new THREE.SkinnedMesh(buildGeometry(data, smooth), this.material);
    this.mesh.bind(
      new THREE.Skeleton(
        this.bones,
        names.map(n => new THREE.Matrix4().makeTranslation(this.rest[n].clone().negate())),
      ),
      new THREE.Matrix4(),
    );
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.root = new THREE.Group();
    this.root.add(this.mesh, ...this.bones);
    this.one = V(1, 1, 1);
    this.act = this.u.uAct.value;
  }
  set(name, pos, quat) {
    this.bones[this.index[name]].matrixWorld.compose(pos, quat, this.one);
  }
}
export async function loadClimber(base, onProgress = () => {}) {
  const T = new THREE.TextureLoader(),
    [bin, skin, detail] = await Promise.all(
      [
        fetch(base + 'climber.json')
          .then(r => {
            if (!r.ok) throw new Error('climber.json ' + r.status);
            return r.json();
          })
          .then(j => Uint8Array.from(atob(j.data), c => c.charCodeAt(0)).buffer),
        T.loadAsync(base + 'skin.webp'),
        T.loadAsync(base + 'detail.webp'),
      ].map(p => p.then(x => (onProgress(), x))),
    );
  return { data: parseClimber(bin), skin, detail };
}
