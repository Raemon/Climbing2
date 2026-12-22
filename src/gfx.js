// Rendering: sky, atmosphere, rock shader, sea of clouds, post-processing.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { mix } from './maths.js';
import { hash } from './noise.js';

export const SUN = new THREE.Vector3(0.8, 0.36, 0.48).normalize();
export const time = { value: 0 };

// Tileable texture. R: soft fbm, G: ridged cracks, B: fine grain.
function noiseTexture() {
  const N = 512,
    data = new Uint8Array(N * N * 4);
  const layer = (x, y, f, s) => {
    const X = (x / N) * f,
      Y = (y / N) * f,
      xi = Math.floor(X),
      yi = Math.floor(Y);
    let u = X - xi,
      v = Y - yi;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const x1 = (xi + 1) % f,
      y1 = (yi + 1) % f;
    return mix(mix(hash(xi, yi, s), hash(x1, yi, s), u), mix(hash(xi, y1, s), hash(x1, y1, s), u), v);
  };
  for (let y = 0, i = 0; y < N; y++)
    for (let x = 0; x < N; x++, i += 4) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0.5;
      for (let o = 0; o < 6; o++) {
        r += a * layer(x, y, 4 << o, o);
        a *= 0.5;
      }
      a = 0.55;
      for (let o = 0; o < 4; o++) {
        g += a * (1 - Math.abs(layer(x, y, 5 << o, 20 + o) * 2 - 1));
        a *= 0.45;
      }
      b = layer(x, y, 128, 40) * 0.6 + layer(x, y, 256, 41) * 0.4;
      data[i] = Math.min(255, Math.max(0, (r - 0.5) * 1.7 + 0.5) * 255);
      data[i + 1] = Math.min(255, g * 255);
      data[i + 2] = b * 255;
      data[i + 3] = 255;
    }
  // Height gradient, so rock normals come from filtered texture reads instead of screen-space derivatives.
  const grad = new Uint8Array(N * N * 4),
    H = (x, y) => {
      const i = ((y & (N - 1)) * N + (x & (N - 1))) * 4;
      return data[i] * 0.9 - Math.max(0, data[i + 1] - 150) * 0.55 + data[i + 2] * 0.13;
    };
  for (let y = 0, i = 0; y < N; y++)
    for (let x = 0; x < N; x++, i += 4) {
      grad[i] = Math.max(0, Math.min(255, 128 + (H(x + 1, y) - H(x - 1, y)) * 3));
      grad[i + 1] = Math.max(0, Math.min(255, 128 + (H(x, y + 1) - H(x, y - 1)) * 3));
      grad[i + 3] = 255;
    }
  return [finish(new THREE.DataTexture(data, N, N)), finish(new THREE.DataTexture(grad, N, N))];
}
function finish(t) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
const [noiseMap, gradMap] = noiseTexture();
export const noiseTex = { value: noiseMap },
  gradTex = { value: gradMap };

// ---------- atmosphere, shared by sky, fog and clouds ----------
const f3 = v => `vec3(${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)})`;
const ATMOS = /* glsl */ `
#ifndef ATMOS
#define ATMOS
const vec3 SUN=${f3(SUN)};
vec3 skyBase(vec3 d){
  float y=max(d.y,0.), s=max(dot(d,SUN),0.);
  vec3 c=mix(vec3(.33,.55,.68),vec3(.045,.16,.33),pow(y,.55));
  vec3 hor=mix(vec3(.62,.50,.56),vec3(1.45,.80,.44),pow(s,2.));
  c=mix(c,hor,exp(-y*5.5));
  return c+vec3(1.3,.62,.26)*pow(s,10.)*.55+vec3(1.4,.9,.5)*pow(s,90.)*.8;
}
#endif
`;
// Exponential height fog, tinted by the sky behind it.
THREE.ShaderChunk.fog_pars_vertex = 'varying vec3 vFW;';
THREE.ShaderChunk.fog_vertex = `{vec4 fw=vec4(transformed,1.);
#ifdef USE_INSTANCING
fw=instanceMatrix*fw;
#endif
vFW=(modelMatrix*fw).xyz;}`;
THREE.ShaderChunk.fog_pars_fragment = `varying vec3 vFW;${ATMOS}
vec3 applyFog(vec3 c,vec3 wp){
  vec3 v=wp-cameraPosition; float d=length(v); vec3 r=v/d;
  float k=.045, dy=v.y*k; float path=abs(dy)>1e-3?(1.-exp(-dy))/dy:1.;
  float f=1.-exp(-d*(.0011+.0034*exp(-max(cameraPosition.y+14.,0.)*k)*path));
  return mix(c,skyBase(normalize(vec3(r.x,abs(r.y)*.3+.03,r.z)))*.94,clamp(f,0.,1.));
}`;
THREE.ShaderChunk.fog_fragment = 'gl_FragColor.rgb=applyFog(gl_FragColor.rgb,vFW);';

// Light 0 is the sun. Light 1 carries no energy, only a close-up shadow map; inside it, the sun uses that map instead of its own.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \][^;]*;/,
  m => `
  #if NUM_DIR_LIGHT_SHADOWS > 1 && UNROLLED_LOOP_INDEX == 0
    if ( receiveShadow ) {
      vec3 nc = vDirectionalShadowCoord[ 1 ].xyz / vDirectionalShadowCoord[ 1 ].w; vec2 ne = abs( nc.xy - .5 ); float nw = ( 1. - smoothstep( .44, .495, max( ne.x, ne.y ) ) ) * step( nc.z, 1. );
      float s0 = nw < 1. ? getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, 1., directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.;
      float s1 = nw > 0. ? getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, 1., directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] ) : 1.;
      directLight.color *= mix( s0, s1, nw );
    }
  #elif NUM_DIR_LIGHT_SHADOWS > 1
    directLight.visible = false;
  #else
    ${m}
  #endif`,
);
export function makeSky() {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      uniforms: { t: time, n: noiseTex, sunOn: { value: 1 } },
      vertexShader:
        'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
      fragmentShader: `varying vec3 d;uniform float t,sunOn;uniform sampler2D n;${ATMOS}
    void main(){vec3 r=normalize(d);vec3 c=skyBase(r);float s=max(dot(r,SUN),0.);
      if(r.y>.0){vec2 u=r.xz/(r.y+.16);
        float a=texture2D(n,u*.10+t*.0006).r, b=texture2D(n,vec2(u.x*.42+u.y*.2,u.y*.13)-t*.001).r;
        float cl=smoothstep(.50,.95,a*.62+b*.55)*smoothstep(.02,.22,r.y);
        c=mix(c,mix(vec3(.80,.66,.68),vec3(2.1,1.35,.85),pow(s,3.)),cl*.62);}
      else c=mix(c,vec3(.62,.52,.58),smoothstep(0.,-.25,r.y));
      c+=sunOn*vec3(26.,17.,9.)*smoothstep(.99935,.9997,s);
      gl_FragColor=vec4(c,1.);}`,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

// ---------- sea of clouds: one solid displaced sheet with soft shells above it ----------
export const CLOUD_Y = -25;
export function makeClouds() {
  const g = new THREE.BufferGeometry(),
    R = 84,
    S = 120,
    pos = [],
    idx = [];
  for (let i = 0; i <= R; i++)
    for (let j = 0; j < S; j++) {
      const r = 6 + 2300 * Math.pow(i / R, 2.6),
        a = (j / S) * Math.PI * 2;
      pos.push(i ? Math.cos(a) * r : 0, 0, i ? Math.sin(a) * r : 0);
      if (i < R) {
        const p = i * S + j,
          q = i * S + ((j + 1) % S);
        idx.push(p, q, p + S, q, q + S, p + S);
      }
    }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const group = new THREE.Group(),
    LAYERS = 4;
  for (let l = 0; l < LAYERS; l++) {
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: l > 0,
        depthWrite: l === 0,
        side: THREE.DoubleSide,
        uniforms: { t: time, n: noiseTex, k: { value: l / LAYERS } },
        vertexShader: `uniform float t,k;uniform sampler2D n;varying vec3 w;
        float H(vec2 p){return textureLod(n,p*.0019+t*.00022,1.).r*.68+textureLod(n,p*.0083-t*.0004,1.).r*.32;}
        void main(){vec4 p=modelMatrix*vec4(position,1.);p.y+=(H(p.xz)-.5)*34.+k*9.;w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`,
        fragmentShader: `uniform float t,k;uniform sampler2D n;varying vec3 w;
        ${THREE.ShaderChunk.fog_pars_fragment.replace('varying vec3 vFW;', '')}
        float H(vec2 p){return texture2D(n,p*.0019+t*.00022).r*.60+texture2D(n,p*.0083-t*.0004).r*.27+texture2D(n,p*.034+t*.0011).r*.13;}
        void main(){float h=H(w.xz),e=2.5;
          vec3 N=normalize(vec3(h-H(w.xz+vec2(e,0.)),e/42.,h-H(w.xz+vec2(0.,e))));
          vec3 v=normalize(w-cameraPosition);
          float li=clamp(dot(N,SUN)*.75+.32,0.,1.), back=pow(max(dot(v,SUN),0.),4.);
          vec3 c=mix(vec3(.30,.31,.46),vec3(1.55,1.10,.86),li*smoothstep(.22,.72,h));
          c+=vec3(1.1,.55,.25)*back*(.25+h*.6);
          float a=1.;
          if(k>0.){a=smoothstep(k*.45+.30,k*.45+.62,h)*(1.-k*.55)*.6*smoothstep(2.,16.,length(w-cameraPosition));}
          gl_FragColor=vec4(applyFog(c,w),a);}`,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = l;
    group.add(m);
  }
  group.position.y = CLOUD_Y;
  return group;
}

// ---------- rock and masonry ----------
// `brick`: flat masonry with courses hanging from `top`, breaking into rock below `base`.
// `wall`: the modelled bricks of brickwall.js, coloured by per-vertex tone and shade.
// `plaster`: lime plaster over `brick`, with a painted band [from, to]. It has come away where the vertex attribute aWear says so.
// `tiles`: roof tiles, aTile is [across, down the slope] in metres. `paint`: vertex colours, weathered.
export function rockMaterial({
  blocks = false,
  brick = false,
  wall = false,
  plaster = null,
  tiles = false,
  paint = false,
  top = 0,
  base = 0,
  moss = 1,
  tint = 0xffffff,
} = {}) {
  const m = new THREE.MeshStandardMaterial({
    roughness: tiles || paint ? 0.72 : 0.93,
    metalness: 0,
    color: tint,
    vertexColors: paint,
  });
  m.onBeforeCompile = s => {
    s.uniforms.nTex = noiseTex;
    s.uniforms.gTex = gradTex;
    s.uniforms.uMoss = { value: moss };
    s.uniforms.uCourse = { value: new THREE.Vector2(top, base) };
    s.uniforms.uBand = { value: new THREE.Vector2(...(plaster ?? [0, 0])) };
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute float aChalk;varying float vChalk;varying vec3 vWN;${wall ? 'attribute vec2 aBrick;varying vec2 vBrick;' : ''}${plaster ? 'attribute float aWear;varying float vWear;' : ''}${tiles ? 'attribute vec2 aTile;varying vec2 vTile;' : ''}`,
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        vChalk=aChalk;${wall ? 'vBrick=aBrick;' : ''}${plaster ? 'vWear=aWear;' : ''}${tiles ? 'vTile=aTile;' : ''}{vec3 q=normal;
        #ifdef USE_INSTANCING
        {mat3 im=mat3(instanceMatrix);q=im*(q/vec3(dot(im[0],im[0]),dot(im[1],im[1]),dot(im[2],im[2])));}
        #endif
        vWN=mat3(modelMatrix)*q;}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D nTex,gTex;uniform float uMoss;varying float vChalk;varying vec3 vWN;float gH;vec3 gG;uniform vec2 uCourse,uBand;${wall ? 'varying vec2 vBrick;' : ''}${plaster ? 'varying float vWear;' : ''}${tiles ? 'varying vec2 vTile;' : ''}
        vec3 brickCol(float t,float n){vec3 c=mix(vec3(.43,.185,.115),vec3(.70,.40,.25),smoothstep(0.,.75,t));c=mix(c,vec3(.80,.62,.44),smoothstep(.80,1.,t)*.8);return c*(.70+.55*n);}
        vec4 tri(vec3 p,vec3 w){return texture2D(nTex,p.zy)*w.x+texture2D(nTex,p.xz)*w.y+texture2D(nTex,p.xy)*w.z;}
        vec3 triG(vec3 p,vec3 w){vec2 x=texture2D(gTex,p.zy).rg-.502,y=texture2D(gTex,p.xz).rg-.502,z=texture2D(gTex,p.xy).rg-.502;return vec3(0.,x.y,x.x)*w.x+vec3(y.x,0.,y.y)*w.y+vec3(z.x,z.y,0.)*w.z;}`,
      )
      .replace(
        '#include <map_fragment>',
        `
        vec3 wn=normalize(vWN),tw=pow(abs(wn),vec3(5.));tw/=tw.x+tw.y+tw.z;
        ${wall ? 'vec3 bp=vFW+floor(vBrick.x*97.)*vec3(1.7,.9,2.3);' : 'vec3 bp=vFW;'}
        vec4 big=tri(vFW*.028,tw),md=tri(bp*.13,tw),fi=tri(bp*.62,tw);
        {float away=smoothstep(40.,130.,length(vViewPosition));fi=mix(fi,vec4(.5),away);md=mix(md,vec4(.5),away*.65);}      // far off, fine grain would only show how often it repeats
        float crack=smoothstep(.60,.92,md.g); gG=triG(bp*.13,tw)*${wall ? '.7' : '1.5'}+triG(bp*.62,tw)*1.25+triG(bp*2.3+.3,tw)*.7;vec4 g4=tri(bp*2.3+.3,tw);float gr=g4.r*.6+g4.b*.4;
        ${
          blocks
            ? `
        vec2 bu=tw.x>.5?vFW.zy:(tw.y>.5?vFW.xz:vFW.xy); vec2 bs=vec2(1.15,.52);
        bu+=(md.r-.5)*.05+step(.5,tw.y)*(big.rg-.5)*vec2(1.5,1.1); bu/=bs; float rw=floor(bu.y); bu.x+=fract(rw*.37)*1.; vec2 id=vec2(floor(bu.x),rw),fr=abs(fract(bu)-.5)*2.;
        float joint=max(smoothstep(.955,.995,fr.x),smoothstep(.90,.985,fr.y));
        vec2 jg=sign(fract(bu)-.5)*vec2(smoothstep(.93,.99,fr.x),smoothstep(.86,.98,fr.y));
        gG+=(tw.x>.5?vec3(0.,jg.y,jg.x):(tw.y>.5?vec3(jg.x,0.,jg.y):vec3(jg,0.)))*-.75;
        float bh=fract(sin(dot(id,vec2(12.98,78.2)))*43758.5);
        vec3 rc=mix(vec3(.60,.50,.41),vec3(.80,.72,.61),bh*.6+md.r*.4);
        rc*=(.80+.32*fi.r)*(.84+.32*gr); rc=mix(rc,vec3(.40,.31,.26),smoothstep(.45,.85,big.r)*.4);
        gH=md.r*.30+fi.r*.26+fi.b*.06-joint*.42+bh*.10-crack*.10;
        rc*=1.-joint*.55;`
            : `
        float st=texture2D(nTex,vec2(vFW.y*.055+big.r*.10+(md.r-.5)*.03,.37)).r;
        float fs=texture2D(nTex,vec2(vFW.y*.31+big.r*.35+(md.r-.5)*.08,.71)).r;
        gG.y+=(texture2D(nTex,vec2(vFW.y*.31+.012+big.r*.35+(md.r-.5)*.08,.71)).r-fs)*2.6;
        vec3 rc=mix(vec3(.45,.215,.145),vec3(.74,.43,.27),smoothstep(.28,.72,st));
        rc=mix(rc,vec3(.86,.66,.48),smoothstep(.62,.84,fs)*.55);
        rc=mix(rc,vec3(.33,.17,.15),smoothstep(.60,.90,big.g)*.40);
        rc*=(.72+.46*fi.r)*(.80+.40*gr); rc*=1.-crack*.38;
        gH=md.r*.85+fi.r*.34+fs*.55+fi.b*.07-crack*.35;`
        }
        ${
          brick
            ? `{vec2 q=vec2(tw.x>.5?vFW.z:vFW.x,vFW.y-uCourse.x);q.x+=(fi.r-.5)*.012;q.y+=(fi.g-.5)*.012+(big.r-.5)*.22+(md.r-.5)*.05;q/=vec2(.6,.3);float rw=floor(q.y);q.x+=mod(rw,2.)*.5+fract(rw*.618)*.4;{float c0=floor(q.x),h0=fract(sin(c0*17.3+rw*7.7)*917.3),h1=fract(sin((c0+1.)*17.3+rw*7.7)*917.3),l=c0+(h0-.5)*.5,r=c0+1.+(h1-.5)*.5;if(q.x<l){r=l;l=c0-1.+(fract(sin((c0-1.)*17.3+rw*7.7)*917.3)-.5)*.5;}else if(q.x>r){l=r;r=c0+2.+(fract(sin((c0+2.)*17.3+rw*7.7)*917.3)-.5)*.5;}q.x=floor(l+.5)+(q.x-l)/(r-l);}
          vec2 fr=abs(fract(q)-.5)*2.,j=vec2(smoothstep(.955,.985,fr.x),smoothstep(.91,.965,fr.y));float jt=max(j.x,j.y)*(1.-step(.5,tw.y)),bt=fract(sin(dot(vec2(floor(q.x),rw),vec2(12.98,78.2)))*43758.5);
          vec3 bc=mix(brickCol(bt,fi.r*.7+gr*.3),vec3(.56,.48,.40)*(.7+.4*gr),jt);
          float mk=smoothstep(-.5,.5,vFW.y-uCourse.y+(big.r-.5)*5.+(md.r-.5)*2.);rc=mix(rc,bc,mk);vec2 jg=sign(fract(q)-.5)*j;
          gG=mix(gG,triG(vFW*.62,tw)*1.2+triG(vFW*2.3+.3,tw)*.7+(tw.x>.5?vec3(0.,jg.y,jg.x):vec3(jg.x,jg.y,0.))*-.7,mk);gH=mix(gH,.75-jt*.4,mk);}`
            : ''
        }
        ${
          wall
            ? `if(vBrick.x<-.5)rc=vec3(.56,.48,.40)*(.62+.5*gr);
          else{rc=brickCol(min(vBrick.x,1.),fi.r*.65+gr*.35);rc*=1.-smoothstep(.70,.95,fi.g)*.28;
            if(vBrick.x>1.5){float ck=smoothstep(.62,.74,fi.g);rc=mix(vec3(.40,.085,.055)*(.65+.6*fi.r),vec3(.05,.02,.02),ck*.9);}}
          rc=mix(rc,rc*vec3(.62,.60,.62),smoothstep(.5,.85,big.r)*.45);rc*=vBrick.y;gH=.75*vBrick.y;`
            : ''
        }
        ${
          plaster
            ? `{float al=tw.x>.5?vFW.z:vFW.x,e=(big.r-.5)*1.7+(md.r-.5)*.95+(fi.r-.5)*.26+.40-vWear,on=smoothstep(0.,.03,e);
          float sk=texture2D(nTex,vec2(al*.045+(md.r-.5)*.03,vFW.y*.012)).r,sk2=texture2D(nTex,vec2(al*.31+(fi.r-.5)*.06,vFW.y*.05)).r;
          vec3 pc=mix(vec3(.60,.44,.31),vec3(.84,.71,.55),smoothstep(.25,.72,md.r*.55+big.b*.45));pc*=(.84+.24*fi.r)*(.93+.14*gr);
          pc=mix(pc,pc*vec3(.60,.52,.47),smoothstep(.46,.74,sk*.50+sk2*.18+md.r*.32)*smoothstep(.30,.60,big.r)*.8);
          float bd=smoothstep(0.,.02,vFW.y-uBand.x+(fi.r-.5)*.03)*smoothstep(0.,.02,uBand.y-vFW.y+(fi.r-.5)*.03);
          pc=mix(pc,vec3(.42,.075,.045)*(.72+.5*fi.r)*(.8+.4*gr),bd*smoothstep(.30,.42,fi.r+gr*.35));
          float ln=smoothstep(.045,.03,abs(vFW.y-uBand.x+.09))*step(.5,uBand.y);pc=mix(pc,vec3(.40,.09,.05),ln*.8);
          rc=mix(rc*mix(1.,.50,smoothstep(-.13,-.005,e)),pc*mix(1.12,1.,smoothstep(.03,.12,e)),on);
          gG=mix(gG,triG(vFW*.13,tw)*.45+triG(vFW*2.3+.3,tw)*.4,on)+(triG(vFW*.028,tw)*1.2+triG(vFW*.13,tw)*3.)*(smoothstep(-.02,.02,e)-smoothstep(.02,.08,e))*1.6;gH=mix(gH*mix(1.,.6,smoothstep(-.12,0.,e)),.72,on);}`
            : ''
        }
        ${
          tiles
            ? `{vec2 tq=vTile/vec2(.27,.36);tq.y+=(md.r-.5)*.12;vec2 id=vec2(floor(tq.x),floor(tq.y));float th=fract(sin(dot(id,vec2(12.98,78.2)))*43758.5),f=fract(tq.y+th*.10),y=min(1.,wn.y);
          rc=mix(vec3(.34,.055,.030),vec3(.60,.135,.055),th*.65+fi.r*.35);rc=mix(rc,vec3(.74,.30,.14),smoothstep(.82,1.,th)*.55);rc=mix(rc,vec3(.17,.075,.06),smoothstep(.86,.97,fract(th*7.3))*.6);
          rc*=(.72+.5*fi.r)*(.86+.28*gr);rc*=mix(.34,1.,smoothstep(0.,.20,f))*(1.+.25*smoothstep(.80,.96,f));
          rc=mix(rc,vec3(.30,.27,.12)*(.6+.8*fi.r),smoothstep(.56,.80,big.r+(fi.r-.5)*.4)*.55);gG=triG(vFW*2.3+.3,tw)*.6+triG(vFW*.62,tw)*.5;gH=mix(.2,.8,smoothstep(0.,.2,f));}`
            : ''
        }
        ${paint ? `rc=vec3((.66+.52*fi.r)*(.80+.40*gr));rc=mix(rc,rc*vec3(.50,.42,.38),smoothstep(.48,.84,big.r*.6+md.r*.4)*.7);gG=triG(vFW*2.3+.3,tw)*.55+triG(vFW*.62,tw)*.5;gH=.62;` : ''}
        float ms=smoothstep(.62,.92,wn.y+(md.r-.5)*.32)*uMoss;
        rc=mix(rc,mix(vec3(.17,.17,.075),vec3(.37,.32,.14),fi.r*.7+big.r*.35),ms);
        float ch=clamp(vChalk*1.35-(1.-fi.r)*.55,0.,1.);
        rc=mix(rc,vec3(.93,.92,.90),ch*.92);
        diffuseColor.rgb*=rc;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
        {float fade=1./(1.+length(vViewPosition)*.012);vec3 g=gG-wn*dot(gG,wn);
        normal=normalize(normal-mat3(viewMatrix)*g*${blocks ? '.8' : '1.15'}*fade);}`,
      )
      .replace(
        '#include <aomap_fragment>',
        'reflectedLight.indirectDiffuse*=mix(.55,1.,smoothstep(.1,.8,gH));',
      );
  };
  m.customProgramCacheKey = () => `rock${blocks}${brick}${wall}${!!plaster}${tiles}${paint}`;
  return m;
}

// Cloth, grass and leaves: a standard material that sways.
export function windMaterial(opts, sway) {
  const m = new THREE.MeshStandardMaterial(opts);
  m.onBeforeCompile = s => {
    s.uniforms.uT = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${sway}`);
  };
  m.customProgramCacheKey = () => sway;
  return m;
}

// ---------- renderer + post ----------
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    sun: { value: new THREE.Vector3() },
    speed: { value: 0 },
    strain: { value: 0 },
    fade: { value: 0 },
    t: time,
    asp: { value: 1 },
  },
  vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `varying vec2 u;uniform sampler2D tDiffuse;uniform vec3 sun;uniform float speed,strain,fade,t,asp;
    float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){vec2 c=u-.5;float r=dot(c,c);vec3 col;
      float j=h(gl_FragCoord.xy+fract(t)*61.);
      if(speed>.02){col=vec3(0.);for(int i=0;i<7;i++){float k=1.-(float(i)+j)/7.*speed*r*.22;col+=texture2D(tDiffuse,.5+c*k).rgb;}col/=7.;}
      else col=texture2D(tDiffuse,u).rgb;
      if(sun.z>0.){vec2 d=(sun.xy-u)/22.*.85;vec2 p=u+d*j;vec3 g=vec3(0.);float w=1.;
        for(int i=0;i<22;i++){vec3 s=texture2D(tDiffuse,clamp(p,0.,1.)).rgb;g+=max(min(s,vec3(5.))-1.05,0.)*w;w*=.955;p+=d;}
        float near=exp(-length((sun.xy-u)*vec2(asp,1.))*1.3);
        col+=g/22.*vec3(1.,.78,.56)*(.35+near)*.75*sun.z;}
      float l=dot(col,vec3(.2126,.7152,.0722));
      col=mix(vec3(l),col,1.10-strain*.55);
      col*=mix(vec3(.90,.97,1.10),vec3(1.04,1.,.96),smoothstep(0.,.55,l));
      col*=1.-r*(.75+strain*1.6);
      col+=(h(gl_FragCoord.xy+t)-.5)*.012*(.3+l);
      col=mix(col,vec3(1.3,1.0,.82),fade);
      gl_FragColor=vec4(max(col,0.),1.);}`,
};
export function makeRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.86;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return renderer;
}
// scene (MSAA + depth) -> half-res ambient occlusion -> composite -> bloom -> grade + tone map to screen
export function makePost(renderer, scene, camera) {
  const half = THREE.HalfFloatType;
  const depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  const sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: half, samples: 4, depthTexture });
  const aoRT = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
  const litRT = new THREE.WebGLRenderTarget(4, 4, { type: half, depthBuffer: false });
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.7, 1.1);
  const vs = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}';
  const DEPTH =
    'uniform sampler2D tD;uniform float nr,fr;float lin(vec2 p){float z=texture2D(tD,p).r*2.-1.;return 2.*nr*fr/(fr+nr-z*(fr-nr));}';
  const quad = (fragmentShader, uniforms, toneMapped = false) =>
    new FullScreenQuad(
      new THREE.ShaderMaterial({
        vertexShader: vs,
        fragmentShader,
        uniforms,
        toneMapped,
        depthTest: false,
        depthWrite: false,
      }),
    );
  const nr = { value: camera.near },
    fr = { value: camera.far },
    tD = { value: depthTexture };
  const ao = quad(
    `varying vec2 u;${DEPTH}uniform vec2 f;uniform vec2 px;
    vec3 P(vec2 p){vec2 z=vec2(textureSize(tD,0));p=(floor(p*z+.01)+.5)/z;float d=lin(p);return vec3((p*2.-1.)*f*d,-d);}      // half-size pixels fall between depth texels: always pick the same side
    void main(){vec3 p=P(u);float occ=0.;if(-p.z<70.){
      vec3 a=P(u+vec2(px.x,0.))-p,a2=p-P(u-vec2(px.x,0.)),b=P(u+vec2(0.,px.y))-p,b2=p-P(u-vec2(0.,px.y));
      vec3 N=normalize(cross(abs(a.z)<abs(a2.z)?a:a2,abs(b.z)<abs(b2.z)?b:b2));
      float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
      float R=.85, sr=min(R/(-p.z*f.y)*.5,.16);
      for(int i=0;i<14;i++){float k=(float(i)+j)/14.,an=(float(i)+j)*2.39996;
        vec2 o=vec2(cos(an)*f.y/f.x,sin(an))*sr*k;vec3 v=P(u+o)-p;float d2=dot(v,v);
        occ+=max(dot(v,N)-.012-.004*-p.z,0.)/(d2+.02)*max(1.-d2/(R*R),0.);}
      occ=occ/14.*1.25*smoothstep(70.,30.,-p.z);}
      gl_FragColor=vec4(vec3(clamp(1.-occ,0.,1.)),1.);}`,
    { tD, nr, fr, f: { value: new THREE.Vector2() }, px: { value: new THREE.Vector2() } },
  );
  const lit = quad(
    `varying vec2 u;${DEPTH}uniform sampler2D tC,tA;uniform vec2 px;uniform float on;
    void main(){vec4 c=texture2D(tC,u);if(on>0.){float d=lin(u),s=0.,w=0.;
      for(int y=-2;y<2;y++)for(int x=-2;x<2;x++){vec2 q=u+(vec2(x,y)+.5)*px;float k=max(1e-3,1.-abs(lin(q)-d)/(d*.04+.02));s+=texture2D(tA,q).r*k;w+=k;}
      float a=s/w;c.rgb*=mix(vec3(a*a*.45+a*.55)*vec3(1.,.96,.94)+vec3(0.,.012,.02)*(1.-a),vec3(1.),0.);}
      gl_FragColor=vec4(min(c.rgb,vec3(40.)),1.);}`,
    {
      tC: { value: sceneRT.texture },
      tA: { value: aoRT.texture },
      tD,
      nr,
      fr,
      px: { value: new THREE.Vector2() },
      on: { value: 1 },
    },
  );
  const u = GradeShader.uniforms;
  u.tDiffuse.value = litRT.texture;
  const grade = quad(
    GradeShader.fragmentShader.replace(
      /}$/,
      '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    ),
    u,
    true,
  );
  const post = {
    u,
    useAO: true,
    useBloom: true,
    sceneRT,
    setSamples(n) {
      if (sceneRT.samples !== n) {
        sceneRT.samples = n;
        sceneRT.dispose();
      }
    },
    setSize(w, h) {
      sceneRT.setSize(w, h);
      litRT.setSize(w, h);
      bloom.setSize(w, h);
      const hw = Math.ceil(w / 2),
        hh = Math.ceil(h / 2);
      aoRT.setSize(hw, hh);
      ao.material.uniforms.px.value.set(1 / hw, 1 / hh);
      lit.material.uniforms.px.value.set(1 / hw, 1 / hh);
      u.asp.value = w / h;
    },
    render() {
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      renderer.setRenderTarget(sceneRT);
      renderer.clear();
      renderer.render(scene, camera);
      if (post.useAO) {
        ao.material.uniforms.f.value.set(tan * camera.aspect, tan);
        renderer.setRenderTarget(aoRT);
        ao.render(renderer);
      }
      lit.material.uniforms.on.value = post.useAO ? 1 : 0;
      renderer.setRenderTarget(litRT);
      lit.render(renderer);
      if (post.useBloom) bloom.render(renderer, null, litRT, 0, false);
      renderer.setRenderTarget(null);
      grade.render(renderer);
    },
  };
  return post;
}
export function bakeEnvironment(renderer) {
  const s = new THREE.Scene(),
    sky = makeSky();
  sky.material.uniforms.sunOn.value = 0;
  s.add(sky);
  const p = new THREE.PMREMGenerator(renderer),
    t = p.fromScene(s, 0, 0.1, 10).texture;
  p.dispose();
  return t;
}
