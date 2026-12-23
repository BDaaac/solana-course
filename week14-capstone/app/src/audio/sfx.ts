import type { ExtractionTier } from "../data/types";

/** Звуки извлечения. Один AudioContext на всю сессию, всё синтезируется на лету. */
let ctx: AudioContext | null = null;
let bus: GainNode;
let sink: GainNode;
let enabled = true;

function ready(): AudioContext | null {
  if (!enabled) return null;
  if (!ctx) {
    ctx = new AudioContext();
    sink = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    sink.connect(comp);
    comp.connect(ctx.destination);
    bus = ctx.createGain();
    bus.gain.value = 0.9;
    bus.connect(sink);
    const len = Math.floor(ctx.sampleRate * 2.8);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.4;
    bus.connect(conv);
    conv.connect(wet);
    wet.connect(sink);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

export function setSfxEnabled(on: boolean) {
  enabled = on;
  if (ctx) sink.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.03);
}

function tone(c: AudioContext, type: OscillatorType, f: number, t: number, dur: number, vol: number, to = f, attack = 0.005) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (to !== f) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(bus);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(c: AudioContext, t: number, dur: number, vol: number, from: number, to: number, attack = 0.01) {
  const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 0.8;
  bp.frequency.setValueAtTime(from, t);
  bp.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp);
  bp.connect(g);
  g.connect(bus);
  src.start(t);
}

const bell = (c: AudioContext, f: number, t: number, dur: number, vol: number) => {
  tone(c, "sine", f, t, dur, vol);
  tone(c, "sine", f * 2.76, t, dur * 0.4, vol * 0.25);
};

/** Нарастающий гул, пока держат печать. Возвращает управление высотой и остановку. */
export function startCharge() {
  const c = ready();
  if (!c) return { set: (_: number) => {}, stop: () => {} };
  const g = c.createGain();
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 200;
  g.gain.value = 0;
  lp.connect(g);
  g.connect(bus);
  const oscs = [55, 82.4, 110.6].map((f) => {
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = f;
    o.connect(lp);
    o.start();
    return { o, f };
  });
  return {
    set(v: number) {
      const t = c.currentTime;
      g.gain.setTargetAtTime(v * 0.13, t, 0.04);
      lp.frequency.setTargetAtTime(200 + v * v * 2200, t, 0.04);
      for (const { o, f } of oscs) o.frequency.setTargetAtTime(f * (1 + v), t, 0.05);
    },
    stop() {
      const t = c.currentTime;
      g.gain.setTargetAtTime(0, t, 0.08);
      for (const { o } of oscs) o.stop(t + 0.6);
    },
  };
}

/** Раскрытие тома: marks — моменты повышения света, burst — вспышка (секунды от старта). */
export function playOpening(marks: number[], burst: number, tier: ExtractionTier) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  noise(c, t, 0.9, 0.16, 300, 1600, 0.3);
  tone(c, "sine", 70, t, burst, 0.14, 150, burst * 0.6);
  noise(c, t + 0.4, burst - 0.4, 0.13, 500, 5200, burst - 0.5);
  marks.forEach((m, i) => {
    tone(c, "sine", 150, t + m, 0.9, 0.42, 36);
    noise(c, t + m, 0.5, 0.2, 5000, 700);
    [0, 4, 7, 12].forEach((s, k) => bell(c, 392 * 2 ** ((s + i * 5) / 12), t + m + k * 0.05, 1.4, 0.055));
  });
  tone(c, "sine", tier === "MISS" ? 90 : 130, t + burst, 1.4, tier === "MISS" ? 0.2 : 0.5, 32);
  noise(c, t + burst, 1.1, tier === "MISS" ? 0.08 : 0.24, 6500, 400);
}

const CHORDS: Record<ExtractionTier, number[]> = {
  MISS: [57, 56, 52],
  R: [60, 64, 67, 72],
  SR: [55, 62, 67, 71, 74, 78],
  SSR: [50, 57, 62, 66, 69, 73, 76, 81, 86],
};

/** Аккорд появления героя. */
export function playArrival(tier: ExtractionTier) {
  const c = ready();
  if (!c) return;
  const t = c.currentTime;
  const big = tier === "SSR";
  CHORDS[tier].forEach((m, i) => bell(c, 440 * 2 ** ((m - 69) / 12), t + i * (big ? 0.055 : 0.07), big ? 3.2 : 1.8, 0.075));
  if (tier === "MISS") return;
  tone(c, "sine", big ? 110 : 140, t, 1, big ? 0.45 : 0.22, 38);
  noise(c, t, 0.35, 0.16, 900, 7500);
}

export function playStar(i: number) {
  const c = ready();
  if (c) bell(c, 880 * 2 ** ([0, 2, 4, 7, 12][i % 5] / 12), c.currentTime, 0.7, 0.05);
}

export function playFlip(tier: ExtractionTier) {
  const c = ready();
  if (!c) return;
  noise(c, c.currentTime, 0.18, 0.18, 900, 3800);
  if (tier !== "MISS") bell(c, tier === "SSR" ? 1174 : tier === "SR" ? 880 : 659, c.currentTime + 0.12, 0.9, 0.06);
}
