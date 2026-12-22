// All sound is synthesised: wind, footsteps, grips, bells and a slow generative score.
let ac, master, wind, windF, music, noise, muted = 0.8, nextNote = 0;
export function startAudio() {
  if (ac) { ac.resume(); return; }
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  master = ac.createGain(); master.gain.value = muted; const lim = ac.createDynamicsCompressor(); master.connect(lim).connect(ac.destination);
  noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const n = ac.createBufferSource(); n.buffer = noise; n.loop = true; windF = ac.createBiquadFilter(); windF.type = 'bandpass'; windF.Q.value = 0.7; windF.frequency.value = 300; wind = ac.createGain(); wind.gain.value = 0.05; n.connect(windF).connect(wind).connect(master); n.start();
  // long reverb for the score and bells
  const ir = ac.createBuffer(2, ac.sampleRate * 4, ac.sampleRate); for (let c = 0; c < 2; c++) { const q = ir.getChannelData(c); for (let i = 0; i < q.length; i++) q[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / q.length, 3); }
  const rev = ac.createConvolver(); rev.buffer = ir; const wet = ac.createGain(); wet.gain.value = 0.35; music = ac.createGain(); music.gain.value = 0.5; music.connect(master); music.connect(rev).connect(wet).connect(master);
}
export const setVolume = v => { muted = v; if (master) master.gain.setTargetAtTime(v, ac.currentTime, 0.05); };
function hit(freq, dur, gain, type = 'lowpass', q = 1) {
  if (!ac) return; const s = ac.createBufferSource(); s.buffer = noise; const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = ac.createGain(), t = ac.currentTime;
  g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur); s.connect(f).connect(g).connect(master); s.start(t, Math.random() * 1.5, dur + 0.05);
}
function tone(freq, dur, gain, type = 'sine', at = 0, attack = 0.005, out = music) {
  if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at; o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0003, t + dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
}
const bell = (f, g, d) => [[1, 1], [2.0, .6], [2.4, .45], [3, .3], [4.5, .2], [5.4, .12]].forEach(([k, a], i) => tone(f * k, d / (1 + i * .5), g * a, 'sine'));
export const sfx = {
  step: () => { hit(420 + Math.random() * 300, .09, .16); hit(2600, .04, .025, 'highpass'); },
  grab: small => { hit(small ? 1500 : 700, .11, .34); hit(3800, .16, .07, 'bandpass'); }, release: () => hit(2400, .07, .05, 'bandpass'),
  jump: () => hit(520, .16, .14, 'bandpass'), land: v => hit(170, .28, Math.min(.8, v * .05)), mantle: () => { hit(600, .22, .2, 'bandpass'); hit(260, .3, .22); },
  slide: () => hit(1200, .7, .16, 'bandpass', .5), crumble: () => { hit(260, .6, .7); hit(1400, .4, .2); }, coin: () => [880, 1320, 1760].forEach((f, i) => tone(f, .9, .07, 'sine', i * .07)),
  checkpoint: () => bell(392, .09, 3), finish: () => { bell(98, .4, 9); bell(196, .2, 7); }, fall: () => hit(300, .7, .3, 'bandpass'),
};
const CH = [[146.8, 220, 293.7, 349.2], [116.5, 174.6, 293.7, 349.2], [174.6, 220, 261.6, 392], [130.8, 196, 293.7, 329.6]], P = [293.7, 349.2, 392, 440, 523.3, 587.3]; let bar = 0;
export function audioFrame(speed, height) {
  if (!ac) return; const t = ac.currentTime;
  wind.gain.setTargetAtTime(.035 + Math.min(.3, speed * speed * .0011) + height * .0008, t, .25); windF.frequency.setTargetAtTime(260 + speed * 46 + Math.sin(t * .6) * 70, t, .3);
  if (t > nextNote) { nextNote = t + 7; CH[bar++ % 4].forEach((f, i) => { tone(f, 9, .045, 'triangle', i * .12, 2.5); tone(f * 1.003, 9, .02, 'sawtooth', i * .12, 3); }); for (let i = 0; i < 4; i++) if (Math.random() < .55) tone(P[Math.random() * 6 | 0] * 2, 2.8, .028, 'sine', 1 + i * 1.4, .02); }
}
