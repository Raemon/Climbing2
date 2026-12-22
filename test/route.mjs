// Climbs the whole course through the public inputs only (move, look, jump, grip), with no rendering.
// node test/route.mjs        every section
// node test/route.mjs 3      one section
import './three-hook.mjs';
import { spawnSync } from 'node:child_process';
if (process.argv[2] === undefined) {
  let bad = 0; for (let i = 0; i < 7; i++) { const r = spawnSync(process.execPath, ['--no-warnings', new URL(import.meta.url).pathname, String(i)], { encoding: 'utf8' }); process.stdout.write(r.stdout + (r.status ? r.stderr : '')); if (r.status) bad++; }
  console.log(bad ? `${bad} section(s) failed` : 'The bell can be rung.'); process.exit(bad ? 1 : 0);
}
const {Player}=await import('../src/player.js');const {holds,checkpoints,walls}=await import('../src/level.js');
const seg=+process.argv[2]||0;let falls=0,fin=false,log=[],reason='';
const P=new Player((e,d)=>{if(e==='fall'){falls++;log.push('FALL @'+P.pos.toArray().map(v=>v.toFixed(1))+' last '+reason);P.respawn();dead=true}if(e==='finish')fin=true;if(e==='checkpoint')log.push('cp'+d.i+' t='+P.clock.toFixed(1));if(e==='release'&&d.why==='slip')log.push('slip y='+P.pos.y.toFixed(1))});
let dead=false;P.cp=seg;P.respawn();
const I={mx:0,mz:0,jump:false,jumpHeld:false,sprint:true,slide:false,grip:[false,false]};
let tk=0,pk=0;const step=n=>{for(let i=0;i<(n||1);i++){P.step(1/120,I);I.jump=false;if(PO&&(pk^=1))poseTick();if(process.env.TR&&tk++%12===0)console.log(P.clock.toFixed(1),P.pos.toArray().map(v=>v.toFixed(2)).join(),P.vel.toArray().map(v=>v.toFixed(1)).join(),P.ground?'G':'',P.wall?'W':'',P.mantle?'M':'',P.climbing?'C':'')}};
const face=(x,z,y)=>{const e=P.eye();P.yaw=Math.atan2(-(x-e.x),-(z-e.z));P.pitch=y===undefined?0:Math.atan2(y-e.y,Math.hypot(x-e.x,z-e.z))};
const run=(x,z,stop=.35,max=900)=>{I.mz=1;while(max--&&Math.hypot(P.pos.x-x,P.pos.z-z)>stop&&!dead){face(x,z);step()}I.mz=0};
const jumpTo=(ex,ez,x,z)=>{reason='jump to '+x+','+z;run(ex,ez,.25);face(x,z);I.mz=1;I.jump=true;I.jumpHeld=true;step(3);let k=400;while(k--&&!dead&&(!P.ground||P.mantle)){face(x,z);step()}I.jumpHeld=false;I.mz=0};
const idx=(u,y)=>holds.find(h=>h.key&&h.key[0]===u&&h.key[1]===y);
const {makePose}=await import('./pose-stub.mjs');const PO=await makePose(),M={hand:[],foot:[],twist:[],jerk:[],fj:[]};let lastPos=[null,null],lastF=[null,null];
const poseTick=()=>{PO.update(1/60,P,P.pos,{});P.hands.forEach((h,i)=>{const A=PO.hand[i];if(h.hold&&A.w>=1){if(A.over>.05&&!M.dbg){M.dbg=1;log.push('GAP '+A.over.toFixed(2)+' '+h.hold.type+' arr '+h.arrive.toFixed(2)+' d '+P.shoulder(i).distanceTo(h.point).toFixed(2)+' m '+!!P.mantle+' y '+(h.point.y-P.mid().y).toFixed(2)+' n '+P.onWall)}M.hand.push(Math.max(0,A.over));M.twist.push(Math.abs(A.twist*57.3));if(process.env.TW&&Math.abs(A.twist)>2)console.log('twist',(A.twist*57.3).toFixed(0),h.hold.label,'side',i,'rel',P.shoulder(i).sub(h.point).toArray().map(x=>x.toFixed(2)).join(),'w',A.w.toFixed(2),'sw',(A.sw||0).toFixed(2),'t',P.clock.toFixed(2))}if(lastPos[i]){const sp=A.pos.distanceTo(lastPos[i])*60;M.jerk.push(sp);if(sp>16&&P.onWall)(M.pop??=[]).push(A.key.slice(0,9)+' '+sp.toFixed(0)+' w'+A.w.toFixed(2)+' '+(h.reach?'R':'')+(h.hold?'H':''))}lastPos[i]=A.pos.clone();const L=PO.foot[i],F=P.feet[i];if(P.onWall&&F.on&&L.w>=1)M.foot.push(L.over>.9995?1:0);if(lastF[i])M.fj.push(L.pos.distanceTo(lastF[i])*60);lastF[i]=L.pos.clone()})};
if(process.env.GT)globalThis.GT=[];let nh=0;const stats={maxArm:0,feetOn:0,n:0,moves:0,tMove:0};
const watch=()=>{if(!P.onWall)return;for(const h of P.hands)if(h.hold&&h.arrive<=0){const d=P.shoulder(h.side).distanceTo(h.point);if(d>stats.maxArm)stats.maxArm=d}stats.n++;stats.feetOn+=P.feet.filter(f=>f.on||f.step).length/2};
const tick=()=>{step();watch()};
const tryHand=(i,h,secs)=>{const t0=P.clock;I.grip[i]=false;tick();tick();let t=secs*120;
  while(t-->0&&!dead){const w=Math.max(-h.hw+.07,Math.min(h.hw-.07,P.shoulder(i).sub(h.p).dot(h.t)));const a=h.p.clone().addScaledVector(h.t,h.hw>.1?w:0);face(a.x,a.z,a.y);
   if(P.hands[i].reach||P.hands[i].hold===h){tick();if(P.hands[i].hold===h&&P.hands[i].arrive<=0){stats.moves++;stats.tMove+=P.clock-t0;return true}continue}
   I.grip[i]=P.hands[i].target===h;tick()}
  I.grip[i]=false;return false};
const reachFor=(h,secs=1.4)=>{const i=nh;reason='hold '+h.type+' y'+h.p.y.toFixed(2);if(tryHand(i,h,secs)){nh=1-i;return true}if(dead)return false;
  // the other hand may be better placed, if this one can go back on
  const back=P.hands[1-i].hold;if(!back){log.push('MISS '+reason);return false}log.push('match y'+back.p.y.toFixed(1));if(tryHand(i,back,2)){if(tryHand(1-i,h,secs)){nh=i;return true}}
  // failing that, a brick in between
  {const j=P.hands[1-i],c=holds.filter(q=>q.active&&q.depth>.05&&q!==j.hold&&q.p.distanceTo(h.p)<1.1&&Math.abs(q.n.dot(P.N)-1)<.01&&P.plan(i,q.p,q)).sort((a,b)=>a.p.distanceTo(h.p)+Math.max(0,a.drain)-b.p.distanceTo(h.p)-Math.max(0,b.drain));
   for(const q of c.slice(0,4)){log.push('via '+q.p.y.toFixed(1));if(tryHand(i,q,1.2)&&tryHand(1-i,h,1.6)){nh=i;return true}if(!P.climbing)break}}
  log.push('MISS '+reason+' S.y '+P.mid().y.toFixed(2)+' '+P.hands.map(q=>(q.hold?.p.y.toFixed(2)||'-')+' '+q.strength.toFixed(2)).join(' / '));return false};
const topout=()=>{I.mz=1;let t=360;I.mx=0;while(t--&&!P.mantle&&!P.ground)tick();while(P.mantle)step();I.grip=[false,false];step(10);I.mz=0;log.push('top y='+P.pos.y.toFixed(1)+' t='+P.clock.toFixed(1))};
const ledge=(y,n)=>holds.find(h=>h.type==='ledge'&&Math.abs(h.p.y-y)<.05&&h.n[n]===1&&!h.box);
const climb=l=>{for(const[u,y]of l){const h=idx(u,y);if(!h)throw 'no hold '+u+','+y;if(!reachFor(h))return false}return true};
const R=(w,a,b)=>walls[w].route.slice(a,b).map(q=>q.key);
const dyno=(u,y)=>{const h=idx(u,y);reason='dyno '+y;I.mz=1;I.mx=0;I.grip=[true,true];face(h.p.x,h.p.z,h.p.y);step(110);face(h.p.x,h.p.z,h.p.y);I.jump=true;let k=140;while(k--&&!dead){face(h.p.x,h.p.z,h.p.y);step();if(P.climbing&&P.hands.some(q=>q.hold===h))break}log.push('dyno '+(P.hands.some(q=>q.hold===h)?'ok':'FAILED'));step(60);nh=P.hands[0].hold?1:0;I.grip=P.hands.map(q=>!!q.hold)};
const S=[
()=>{run(5,0);jumpTo(6.8,0,12,0);jumpTo(16.8,0,21.5,0);face(40,0);I.mz=1;step(12);I.slide=true;let k=300;while(k--&&P.pos.x<26.4)step();I.slide=false;step(20);log.push('past beam '+P.pos.x.toFixed(1));jumpTo(27.3,0,32,-1);run(34,-2)},
()=>{run(36,-7.3,.25);if(climb(R(0,0,12))&&reachFor(ledge(10,'z')))topout();run(39.5,-13)},
()=>{run(38,-15.4);reason='wallrun';run(41.7,-15.55,.3);face(60,-15.6);I.mz=1;I.jump=I.jumpHeld=true;step(5);let k=500,w=false;while(k--&&!P.ground&&!dead){if(P.wall)w=true;if(w&&P.pos.x>50.5){I.jump=true}step()}log.push('wallrun '+w+' landed '+P.pos.toArray().map(v=>v.toFixed(1)));I.jumpHeld=false;if(dead)return;
 reason='poles';run(57,-13);run(61.7,-12.9,.3);face(66,-12.9);I.mz=1;I.jump=I.jumpHeld=true;step(4);
 for(const x of [65.6,70,74.4]){I.grip=[true,true];let k=200;while(k--&&!P.hands.some(h=>h.hold&&h.hold.p.x===x)&&!dead){face(x,-12.9,P.eye().y+1);step()}log.push('pole '+x+' '+P.climbing);if(dead)return;k=500;I.jumpHeld=false;P.pitch=.2;P.yaw=-Math.PI/2;while(k--&&!(P.vel.x>3.6&&P.pos.x>x+.35))step();I.jump=true;I.grip=[true,true];step(2);if(x>74)I.grip=[false,false]}
 k=400;face(84,-10);while(k--&&!P.ground&&!dead)step();run(82,-9)},
()=>{run(84,-14.1,.25);if(climb(R(1,0,10))&&reachFor(ledge(17.5,'z')))topout();run(87.6,-15.4,.3)},
()=>{nh=1;run(88,-15.3,.2);if(!climb(R(2,0,14)))return;I.grip=[true,true];const k=R(2,14,15)[0];dyno(k[0],k[1]);if(climb(R(2,15,17))&&reachFor(ledge(26,'z')))topout();run(81,-23.5,.5)},
()=>{jumpTo(78.3,-24,71.8,-24.2);jumpTo(70.3,-24.6,63.8,-25.8);jumpTo(62.3,-25.6,56.3,-24);run(56.6,-24)},
()=>{run(55.7,-24,.25);if(!climb(R(3,0,15)))return;const k=R(3,15,16)[0];dyno(k[0],k[1]);if(climb(R(3,16,25))&&reachFor(ledge(44,'x')))topout();run(49.5,-24,.4);face(48.5,-24,45.6);step(5);I.grip=[true,true];step(60)}];
dead=false;S[seg]();step(10);
const ok=!dead&&(seg===6?fin:P.cp===seg+1);console.log((ok?'PASS':'FAIL'),'zone',seg,'pos',P.pos.toArray().map(v=>v.toFixed(1)).join(),'time',P.clock.toFixed(1),'arm max',stats.maxArm.toFixed(3),'feet on',(100*stats.feetOn/Math.max(1,stats.n)).toFixed(0)+'%','s/move',(stats.tMove/Math.max(1,stats.moves)).toFixed(2),'|',log.join(' ; '));
if(PO&&M.pop)console.log('   pops',M.pop.slice(0,8).join(' | '));if(globalThis.GT){const t=GT.sort((a,b)=>b-a);console.log('   solve ms max',t.slice(0,5).map(x=>x.toFixed(1)).join(),'median',t[t.length>>1].toFixed(2))}if(PO){const q=(a,p)=>{a=[...a].sort((x,y)=>x-y);return a.length?a[Math.min(a.length-1,Math.floor(a.length*p))]:0};console.log('   hand gap mm p95/max',(q(M.hand,.95)*1000).toFixed(0),(q(M.hand,1)*1000).toFixed(0),'| wrist twist p50/p95/max',q(M.twist,.5).toFixed(0),q(M.twist,.95).toFixed(0),q(M.twist,1).toFixed(0),'| feet at full stretch',(100*M.foot.reduce((a,b)=>a+b,0)/Math.max(1,M.foot.length)).toFixed(1)+'%','| hand speed p99/max m/s',q(M.jerk,.99).toFixed(1),q(M.jerk,1).toFixed(1),'| foot speed p99/max',q(M.fj,.99).toFixed(1),q(M.fj,1).toFixed(1))}
// the climber must stay human: arms no longer than they are, hands on their holds
const sorted = [...M.hand].sort((a, b) => a - b), gap = sorted[Math.floor(sorted.length * .95)] ?? 0;
if (stats.maxArm > .76) { console.error('arm stretched to', stats.maxArm); process.exit(1); }
if (gap > .01) { console.error('hands float off their holds by', gap); process.exit(1); }
process.exit(ok ? 0 : 1);
