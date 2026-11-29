import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import {
  ExternalLink,
  Sparkles,
  RotateCcw,
  BookOpen,
  X,
  Volume2,
  VolumeX,
  Ticket,
  Flame,
  AlertTriangle,
  Eye,
} from "lucide-react";
import type { CharacterCard, NovelInfo } from "../data/types";
import { explorerTx, getNovelArchiveUrl } from "../config";
import { HoloCard } from "./HoloCard";
import { LimbusWebGLStage, type ExtractionTier } from "./LimbusWebGLStage";
import { getHeroRevealQuote } from "../data/quotes";

export interface ExtractionItem {
  card: CharacterCard | null; // null = Miss / Empty Mirror Shard!
  rarity: ExtractionTier;
  isDuplicate: boolean;
}

export interface PullResultPayload {
  items: ExtractionItem[];
  novel: NovelInfo;
  totalShardsEarned: number;
  pityAfter: number;
  missStreakAfter: number;
  freeTicketsAfter: number;
  signature?: string;
  isPreview?: boolean;
}

interface GachaRevealModalProps {
  result: PullResultPayload | null;
  onClose: () => void;
  onOpenDossier: (card: CharacterCard) => void;
  onPullAgain?: () => void;
  pullPriceSol: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
}

type Phase = "lever" | "cinema" | "revealed";

/** Soft metallic ratchet click as the player pulls the Mephistopheles lever down. */
function playLeverRatchetClick(step: number) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(520 + step * 180, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.045);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
    window.setTimeout(() => {
      try {
        ctx.close();
      } catch {
        // ignore
      }
    }, 150);
  } catch {
    // ignore
  }
}

const LIMBUS_TIERS: Record<
  ExtractionTier,
  {
    code: string;
    label: string;
    glow: string;
    accent: string;
  }
> = {
  MISS: {
    code: "0",
    label: "0 · ПУСТОЙ ОСКОЛОК ЗЕРКАЛА",
    glow: "rgba(100, 116, 139, 0.45)",
    accent: "#94a3b8",
  },
  R: {
    code: "00",
    label: "00 · ИДЕНТИЧНОСТЬ [R]",
    glow: "rgba(20, 241, 217, 0.65)",
    accent: "#14f1d9",
  },
  SR: {
    code: "000",
    label: "000 · РЕЗОНАНС [SR]",
    glow: "rgba(255, 30, 86, 0.78)",
    accent: "#ff1e56",
  },
  SSR: {
    code: "E.G.O",
    label: "E.G.O · ЗОЛОТОЙ РАЗЛОМ [SSR]",
    glow: "rgba(255, 184, 0, 0.92)",
    accent: "#ffb800",
  },
};

function bestRarity(items: ExtractionItem[]): ExtractionTier {
  const rank: Record<ExtractionTier, number> = { MISS: 0, R: 1, SR: 2, SSR: 3 };
  let top: ExtractionTier = "MISS";
  for (const it of items) {
    if (rank[it.rarity] > rank[top]) top = it.rarity;
  }
  return top;
}

/**
 * Creates a lush 2.2s stereo Cathedral / Mirror Hall reverb impulse response
 * so every chime, clock tick, and chord sounds rich and cinematic (never dry 8-bit).
 */
function createMirrorHallImpulse(ctx: AudioContext, duration = 2.2): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * duration);
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const decay = Math.pow(1 - i / length, 2.8);
      // Warm one-pole lowpass on noise so the reverb tail is velvety, not hissy
      const white = Math.random() * 2 - 1;
      lp = lp * 0.72 + white * 0.28;
      data[i] = lp * decay;
    }
  }
  return impulse;
}

/** Plays a soft crystalline bell/celesta note (sine fundamental + gentle harmonic shimmer). */
function triggerBellNote(
  ctx: AudioContext,
  dest: AudioNode,
  freq: number,
  startTime: number,
  duration: number,
  peakGain: number
) {
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const g1 = ctx.createGain();
  const g2 = ctx.createGain();

  osc1.type = "sine";
  osc1.frequency.setValueAtTime(freq, startTime);

  // Subtle octave/crystalline overtone that decays faster than fundamental
  osc2.type = "triangle";
  osc2.frequency.setValueAtTime(freq * 2.0, startTime);

  g1.gain.setValueAtTime(0.0001, startTime);
  g1.gain.linearRampToValueAtTime(peakGain, startTime + 0.018);
  g1.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  g2.gain.setValueAtTime(0.0001, startTime);
  g2.gain.linearRampToValueAtTime(peakGain * 0.16, startTime + 0.01);
  g2.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * 0.42);

  osc1.connect(g1);
  osc2.connect(g2);
  g1.connect(dest);
  g2.connect(dest);

  osc1.start(startTime);
  osc2.start(startTime);
  osc1.stop(startTime + duration + 0.05);
  osc2.stop(startTime + duration * 0.48 + 0.05);
}

/** Soft pleasant chime when flipping individual x5 Mirror Slabs. */
function playCardFlipChime(tier: ExtractionTier) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes =
      tier === "SSR"
        ? [587.33, 880, 1174.66]
        : tier === "SR"
        ? [440, 659.25]
        : tier === "R"
        ? [523.25]
        : [293.66];
    notes.forEach((f, idx) => {
      triggerBellNote(ctx, ctx.destination, f, now + idx * 0.045, tier === "SSR" ? 0.9 : 0.45, 0.05);
    });
    window.setTimeout(() => {
      try {
        ctx.close();
      } catch {
        // ignore
      }
    }, 1200);
  } catch {
    // ignore
  }
}

/**
 * Limbus Company-inspired gothic audio design:
 * Cathedral reverb + warm Mephistopheles sub-hum + antique Dante pocket-watch ticks +
 * shimmering glass chimes + velvety SSR E.G.O cathedral chord (zero harsh buzz!).
 */
function playLimbusCinemaAudio(tier: ExtractionTier): () => void {
  let ctx: AudioContext | null = null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return () => {};
    ctx = new AudioCtx();
    const now = ctx.currentTime;
    const shatterAt = now + (tier === "SSR" ? 1.92 : 1.42);

    // Master bus: gentle DynamicsCompressor -> Dry + Cathedral Convolver Reverb
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-16, now);
    comp.knee.setValueAtTime(18, now);
    comp.ratio.setValueAtTime(4, now);
    comp.connect(ctx.destination);

    const dryBus = ctx.createGain();
    dryBus.gain.setValueAtTime(0.76, now);
    dryBus.connect(comp);

    const convolver = ctx.createConvolver();
    convolver.buffer = createMirrorHallImpulse(ctx, 2.2);
    const wetBus = ctx.createGain();
    wetBus.gain.setValueAtTime(0.42, now);
    convolver.connect(wetBus);
    wetBus.connect(comp);

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.95, now);
    bus.connect(dryBus);
    bus.connect(convolver);

    // 1. Warm Gothic Mephistopheles Sub-Drone (pure sine + filtered fifth, zero harsh sawtooth!)
    const sub1 = ctx.createOscillator();
    const sub2 = ctx.createOscillator();
    const subLp = ctx.createBiquadFilter();
    const subGain = ctx.createGain();
    sub1.type = "sine";
    sub1.frequency.setValueAtTime(55, now); // A1
    sub2.type = "triangle";
    sub2.frequency.setValueAtTime(82.41, now); // E2
    subLp.type = "lowpass";
    subLp.frequency.setValueAtTime(160, now);
    subLp.frequency.exponentialRampToValueAtTime(340, shatterAt);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.085, now + 0.45);
    subGain.gain.exponentialRampToValueAtTime(0.0001, shatterAt + 0.55);
    sub1.connect(subLp);
    sub2.connect(subLp);
    subLp.connect(subGain);
    subGain.connect(bus);
    sub1.start(now);
    sub2.start(now);
    sub1.stop(shatterAt + 0.6);
    sub2.stop(shatterAt + 0.6);

    // 2. Antique Brass Pocket-Watch Ticks (Dante's XII clock — soft mechanical tick-tock!)
    [0.14, 0.44, 0.74, 1.02, 1.26, 1.46].forEach((tOff, idx) => {
      if (!ctx) return;
      const t = now + tOff;
      if (t >= shatterAt - 0.08) return;
      const isTick = idx % 2 === 0;
      // Short filtered wooden-brass click
      const clickOsc = ctx.createOscillator();
      const clickGain = ctx.createGain();
      const bp = ctx.createBiquadFilter();
      clickOsc.type = "triangle";
      clickOsc.frequency.setValueAtTime(isTick ? 1920 : 1480, t);
      clickOsc.frequency.exponentialRampToValueAtTime(isTick ? 620 : 480, t + 0.028);
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(isTick ? 1850 : 1400, t);
      bp.Q.setValueAtTime(2.5, t);
      clickGain.gain.setValueAtTime(0.0001, t);
      clickGain.gain.linearRampToValueAtTime(0.085, t + 0.003);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);
      clickOsc.connect(bp);
      bp.connect(clickGain);
      clickGain.connect(bus);
      clickOsc.start(t);
      clickOsc.stop(t + 0.045);
    });

    // 3. Mysterious Mirror Celesta Arpeggio during charge-up (A-minor gothic motif)
    [220, 261.63, 329.63, 493.88].forEach((freq, i) => {
      if (!ctx) return;
      const t = now + 0.18 + i * 0.24;
      if (t < shatterAt - 0.15) {
        triggerBellNote(ctx, bus, freq, t, 0.95, 0.038);
      }
    });

    // 4. SSR Fake-Out Overload at t = 1.15s (deep cinema sub-boom + golden bell swell!)
    if (tier === "SSR") {
      const ov = now + 1.15;
      const boom = ctx.createOscillator();
      const boomGain = ctx.createGain();
      boom.type = "sine";
      boom.frequency.setValueAtTime(118, ov);
      boom.frequency.exponentialRampToValueAtTime(42, ov + 0.55);
      boomGain.gain.setValueAtTime(0.0001, ov);
      boomGain.gain.linearRampToValueAtTime(0.18, ov + 0.02);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, ov + 0.65);
      boom.connect(boomGain);
      boomGain.connect(bus);
      boom.start(ov);
      boom.stop(ov + 0.7);

      // Golden ascending shimmer bells into shatter
      [440, 554.37, 659.25, 880, 1108.73].forEach((f, idx) => {
        if (!ctx) return;
        triggerBellNote(ctx, bus, f, ov + 0.04 + idx * 0.11, 0.85, 0.045);
      });
    }

    // 5. Delicate Crystalline Glass Shatter (soft shimmer chimes + velvety glass burst)
    const shardFreqs =
      tier === "MISS"
        ? [1320, 1180, 990]
        : [2093, 2637, 3136, 3520, 4186, 2960];
    shardFreqs.forEach((f, idx) => {
      if (!ctx) return;
      triggerBellNote(
        ctx,
        bus,
        f,
        shatterAt + idx * 0.022,
        tier === "MISS" ? 0.35 : 0.68,
        tier === "MISS" ? 0.018 : 0.028
      );
    });

    // Gentle airy crystal crackle (bandpass, low volume — never harsh static)
    const bufSize = Math.floor(ctx.sampleRate * 0.28);
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.055));
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    const bpGlass = ctx.createBiquadFilter();
    bpGlass.type = "bandpass";
    bpGlass.frequency.setValueAtTime(tier === "MISS" ? 1200 : 3400, shatterAt);
    bpGlass.Q.setValueAtTime(1.4, shatterAt);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(tier === "SSR" ? 0.08 : 0.05, shatterAt);
    nGain.gain.exponentialRampToValueAtTime(0.0001, shatterAt + 0.26);
    noiseSrc.connect(bpGlass);
    bpGlass.connect(nGain);
    nGain.connect(bus);
    noiseSrc.start(shatterAt);

    // 6. Velvety Resolution Chord (Cathedral Bell + Warm Pad)
    if (tier === "MISS") {
      // Melancholic soft two-note gothic sigh (A3 -> G#3)
      triggerBellNote(ctx, bus, 220, shatterAt + 0.02, 1.35, 0.055);
      triggerBellNote(ctx, bus, 207.65, shatterAt + 0.22, 1.55, 0.05);
      triggerBellNote(ctx, bus, 164.81, shatterAt + 0.22, 1.6, 0.04);
    } else {
      const chord =
        tier === "SSR"
          ? [146.83, 220, 293.66, 369.99, 440, 554.37, 659.25, 880] // Lush D-maj9 cathedral fanfare
          : tier === "SR"
          ? [196, 293.66, 392, 493.88, 587.33, 739.99] // Rich G-maj7 crimson resonance
          : [261.63, 329.63, 392, 493.88, 523.25]; // Clean C-maj7 crystal chime

      // Soft warm sub-impact on reveal
      const subHit = ctx.createOscillator();
      const subHitGain = ctx.createGain();
      subHit.type = "sine";
      subHit.frequency.setValueAtTime(tier === "SSR" ? 73.42 : 98, shatterAt);
      subHitGain.gain.setValueAtTime(0.0001, shatterAt);
      subHitGain.gain.linearRampToValueAtTime(tier === "SSR" ? 0.14 : 0.09, shatterAt + 0.03);
      subHitGain.gain.exponentialRampToValueAtTime(0.0001, shatterAt + 1.6);
      subHit.connect(subHitGain);
      subHitGain.connect(bus);
      subHit.start(shatterAt);
      subHit.stop(shatterAt + 1.7);

      chord.forEach((freq, i) => {
        if (!ctx) return;
        triggerBellNote(
          ctx,
          bus,
          freq,
          shatterAt + i * 0.038,
          tier === "SSR" ? 2.4 : 1.7,
          tier === "SSR" ? 0.052 : 0.046
        );
      });
    }
  } catch {
    // Web Audio optional
  }
  return () => {
    try {
      ctx?.close();
    } catch {
      // ignore
    }
  };
}

/**
 * Inner session component — freshly mounted for every pull / replay so `phase` ALWAYS starts
 * cleanly at "cinema" (card is 100% hidden until the mirror shatters!) and WebGL initializes ONCE.
 */
const GachaRevealSession: React.FC<{
  result: PullResultPayload;
  onClose: () => void;
  onOpenDossier: (card: CharacterCard) => void;
  onPullAgain?: () => void;
  onReplay: () => void;
  pullPriceSol: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
}> = ({
  result,
  onClose,
  onOpenDossier,
  onPullAgain,
  onReplay,
  pullPriceSol,
  soundEnabled,
  onToggleSound,
}) => {
  const [phase, setPhase] = useState<Phase>("lever");
  const [launched, setLaunched] = useState(false);
  const [leverUi, setLeverUi] = useState(0); // 0..1 visual position of draggable lever
  const [draggingLever, setDraggingLever] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [statusStamp, setStatusStamp] = useState("МЕФИСТОФЕЛЬ // ПОТЯНИТЕ РЫЧАГ ВНИЗ ДЛЯ РАЗЛОМА");
  const [isOverload, setIsOverload] = useState(false);
  const [flashState, setFlashState] = useState({ opacity: 0, color: "#fef08a" });
  const [shaking, setShaking] = useState(false);
  const [flippedSlots, setFlippedSlots] = useState<boolean[]>(() => result.items.map(() => false));
  const [typedQuote, setTypedQuote] = useState("");

  const leverProgressRef = useRef(0);
  const leverTrackRef = useRef<HTMLDivElement>(null);
  const lastRatchetStepRef = useRef(0);
  const singleStageRef = useRef<HTMLDivElement>(null);
  const multiGridRef = useRef<HTMLDivElement>(null);
  const flashTimerRef = useRef<number | null>(null);

  const topTier: ExtractionTier = bestRarity(result.items);
  const tierMeta = LIMBUS_TIERS[topTier];
  const isMulti = result.items.length > 1;
  const single = result.items[0];
  const allFlipped = flippedSlots.length > 0 && flippedSlots.every(Boolean);

  // Pick the spotlight hero for canonical Limbus typewriter quote!
  const spotlightCard: CharacterCard | null = (() => {
    if (!isMulti) return single?.card ?? null;
    const rank = { MISS: 0, R: 1, SR: 2, SSR: 3 };
    let best: ExtractionItem | null = null;
    for (const it of result.items) {
      if (it.card && (!best || rank[it.rarity] > rank[best.rarity])) best = it;
    }
    return best?.card ?? null;
  })();
  const fullQuote = spotlightCard ? getHeroRevealQuote(spotlightCard, result.novel) : "";

  const triggerLeverLaunch = useCallback(() => {
    if (launched) return;
    leverProgressRef.current = 1;
    setLeverUi(1);
    setDraggingLever(false);
    setLaunched(true);
    setPhase("cinema");
  }, [launched]);

  const updateLeverFromClientY = useCallback(
    (clientY: number) => {
      const track = leverTrackRef.current;
      if (!track || launched) return;
      const rect = track.getBoundingClientRect();
      const raw = (clientY - rect.top) / Math.max(1, rect.height - 56);
      const clamped = Math.max(0, Math.min(1, raw));
      leverProgressRef.current = clamped;
      setLeverUi(clamped);

      // Tactile ratchet clicks at 25%, 50%, 75%
      const step = Math.floor(clamped * 4);
      if (step > lastRatchetStepRef.current && step <= 3) {
        lastRatchetStepRef.current = step;
        if (soundEnabled) playLeverRatchetClick(step);
      }

      if (clamped >= 0.86) {
        if (soundEnabled) playLeverRatchetClick(4);
        triggerLeverLaunch();
      }
    },
    [launched, soundEnabled, triggerLeverLaunch]
  );

  // Start Limbus cinema audio only once the player pulls the lever!
  useEffect(() => {
    if (!launched || !soundEnabled) return;
    return playLimbusCinemaAudio(topTier);
  }, [launched, soundEnabled, topTier]);

  // Typewriter reveal for canonical character quote once card appears!
  useEffect(() => {
    if (phase !== "revealed" || !fullQuote) {
      setTypedQuote("");
      return;
    }
    let idx = 0;
    setTypedQuote("");
    const timer = window.setInterval(() => {
      idx += 2;
      if (idx >= fullQuote.length) {
        setTypedQuote(fullQuote);
        window.clearInterval(timer);
      } else {
        setTypedQuote(fullQuote.slice(0, idx));
      }
    }, 22);
    return () => window.clearInterval(timer);
  }, [phase, fullQuote]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const handleStatusChange = useCallback((stamp: string, overload = false) => {
    setStatusStamp(stamp);
    setIsOverload(overload);
  }, []);

  const handleFlash = useCallback((color: string, opacity: number, durationMs = 260) => {
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    setFlashState({ color, opacity });
    flashTimerRef.current = window.setTimeout(() => {
      setFlashState((prev) => ({ ...prev, opacity: 0 }));
    }, durationMs);
  }, []);

  const handleShatter = useCallback(() => {
    setShaking(true);
    window.setTimeout(() => setShaking(false), 500);
  }, []);

  const handleRevealReady = useCallback(() => {
    setPhase("revealed");
  }, []);

  // GSAP Card Reveal Choreography — runs ONLY after mirror explodes!
  useLayoutEffect(() => {
    if (phase !== "revealed") return;

    if (!isMulti && singleStageRef.current) {
      const ctx = gsap.context(() => {
        gsap.fromTo(
          ".gsap-single-card",
          { scale: 0.18, rotationY: -360, y: 50, opacity: 0 },
          {
            scale: 1,
            rotationY: 0,
            y: 0,
            opacity: 1,
            duration: 0.82,
            ease: "back.out(1.45)",
          }
        );
        gsap.fromTo(
          ".gsap-reveal-meta",
          { y: 18, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.48, stagger: 0.08, delay: 0.25, ease: "power3.out" }
        );
      }, singleStageRef);
      return () => ctx.revert();
    }

    if (isMulti && multiGridRef.current) {
      const ctx = gsap.context(() => {
        gsap.fromTo(
          ".limbus-slab-wrap",
          { y: 70, scale: 0.72, rotationX: 28, opacity: 0 },
          {
            y: 0,
            scale: 1,
            rotationX: 0,
            opacity: 1,
            duration: 0.56,
            stagger: 0.08,
            ease: "back.out(1.5)",
          }
        );
      }, multiGridRef);

      const timers: number[] = [];
      result.items.forEach((item, idx) => {
        const delay = 480 + idx * 270;
        const tid = window.setTimeout(() => {
          setFlippedSlots((prev) => {
            if (prev[idx]) return prev;
            const next = [...prev];
            next[idx] = true;
            return next;
          });
          if (soundEnabled) playCardFlipChime(item.rarity);
          if (item.rarity === "SSR") {
            handleFlash("#ffb800", 0.42, 200);
          }
        }, delay);
        timers.push(tid);
      });

      return () => {
        ctx.revert();
        timers.forEach((t) => window.clearTimeout(t));
      };
    }
  }, [phase, result, isMulti, handleFlash]);

  return (
    <div className={`gacha-modal limbus-theme ${shaking ? "is-shaking" : ""}`}>
      {/* Optimized 60fps Single-Pass Three.js 3D Engine */}
      <LimbusWebGLStage
        tier={topTier}
        launched={launched}
        leverProgressRef={leverProgressRef}
        skipped={skipped}
        onStatusChange={handleStatusChange}
        onFlash={handleFlash}
        onShatter={handleShatter}
        onRevealReady={handleRevealReady}
      />

      {/* Cinematic letterbox bars */}
      <div className={`limbus-letterbox top ${phase === "revealed" ? "is-open" : ""}`} />
      <div className={`limbus-letterbox bottom ${phase === "revealed" ? "is-open" : ""}`} />

      {/* Impact Flash */}
      <div
        className="gacha-flash"
        style={{
          opacity: flashState.opacity,
          background: `radial-gradient(circle at center, #ffffff 0%, ${flashState.color} 55%, transparent 100%)`,
        }}
      />

      {/* Top Controls */}
      <div className="gacha-top-controls">
        <button
          type="button"
          className="gacha-ctrl-btn"
          onClick={onToggleSound}
          title={soundEnabled ? "Выключить звук" : "Включить звук"}
        >
          {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        {phase !== "revealed" && (
          <button
            type="button"
            className="gacha-ctrl-btn"
            onClick={() => {
              setSkipped(true);
              setPhase("revealed");
            }}
          >
            Пропустить →
          </button>
        )}
        {phase === "revealed" && (
          <button
            type="button"
            className="gacha-ctrl-btn"
            onClick={onReplay}
            title="Пересмотреть 3D-анимацию"
          >
            <RotateCcw size={14} />
            <span>Повтор</span>
          </button>
        )}
        <button type="button" className="gacha-ctrl-btn" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      {/* Interactive Mephistopheles Lever (drag down to pull chains & shatter!) */}
      {phase === "lever" && (
        <div className="meph-lever-dock">
          <div className="meph-lever-label">
            <span>МЕФИСТОФЕЛЬ</span>
            <small>Тяните рычаг вниз</small>
          </div>

          <div
            ref={leverTrackRef}
            className={`meph-lever-track ${draggingLever ? "is-dragging" : ""}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setDraggingLever(true);
              updateLeverFromClientY(e.clientY);
            }}
            onPointerMove={(e) => {
              if (!draggingLever) return;
              updateLeverFromClientY(e.clientY);
            }}
            onPointerUp={() => {
              if (launched) return;
              setDraggingLever(false);
              if (leverProgressRef.current < 0.86) {
                leverProgressRef.current = 0;
                lastRatchetStepRef.current = 0;
                setLeverUi(0);
              }
            }}
            onPointerCancel={() => {
              if (launched) return;
              setDraggingLever(false);
              leverProgressRef.current = 0;
              lastRatchetStepRef.current = 0;
              setLeverUi(0);
            }}
          >
            <div className="meph-lever-fill" style={{ height: `${Math.round(leverUi * 100)}%` }} />
            <div className="meph-lever-notches">
              <span />
              <span />
              <span />
              <span />
            </div>
            <div
              className="meph-lever-handle"
              style={{ top: `calc(${(leverUi * 100).toFixed(1)}% - ${Math.round(leverUi * 56)}px)` }}
            >
              <span className="meph-lever-grip" />
              <strong>↓</strong>
            </div>
          </div>

          <div className="meph-lever-pct">{Math.round(leverUi * 100)}%</div>

          <button
            type="button"
            className="btn-gold small meph-quick-pull"
            onClick={() => {
              if (soundEnabled) playLeverRatchetClick(4);
              triggerLeverLaunch();
            }}
          >
            Дёрнуть рычаг
          </button>
        </div>
      )}

      {/* Limbus Mephistopheles Status Stamp during Lever / Cinema (BEFORE shatter) */}
      {(phase === "lever" || phase === "cinema") && (
        <div className={`limbus-stamp-bar ${isOverload ? "is-overload" : ""}`}>
          <span className="limbus-stamp-code">{isOverload ? "E.G.O" : phase === "lever" ? "LCB" : tierMeta.code}</span>
          <span>{statusStamp}</span>
        </div>
      )}

      {/* Revealed Card(s) — ONLY mounted AFTER mirror shatters! */}
      {phase === "revealed" && (
        <div ref={singleStageRef} className={`gacha-stage ${isMulti ? "is-multi" : ""}`}>
          <div className="gacha-kicker-row gsap-reveal-meta">
            <span className={`limbus-tier-badge tier-${topTier.toLowerCase()}`}>
              <Sparkles size={13} />
              {isMulti ? `ИЗВЛЕЧЕНИЕ ×5 · ЛУЧШИЙ: ${tierMeta.label}` : tierMeta.label}
            </span>
            {result.isPreview ? (
              <span className="status-tag preview">3D WEBGL · LIMBUS PREVIEW</span>
            ) : (
              <span className="status-tag dup">
                <Flame size={12} style={{ display: "inline", marginRight: 4 }} />
                +{result.totalShardsEarned} SHARD
              </span>
            )}
          </div>

          {!isMulti && single && (
            <div className="gsap-single-card-perspective">
              {single.card === null ? (
                <div className="miss-mirror-card gsap-single-card">
                  <div className="miss-mirror-icon">
                    <AlertTriangle size={44} />
                  </div>
                  <h3>Зеркало осталось пустым</h3>
                  <p>
                    В этот раз из Зеркала «{result.novel.title}» никто не откликнулся (шанс промаха
                    20%).
                  </p>
                  <div className="miss-perks-box">
                    <div>
                      <Flame size={15} /> Компенсация:{" "}
                      <strong>+{result.totalShardsEarned} SHARD</strong>
                    </div>
                    <div>
                      <Sparkles size={15} /> Гарант SSR (Pity):{" "}
                      <strong>{result.pityAfter} / 5</strong>
                    </div>
                    <div>
                      <Ticket size={15} /> До бесплатного билета:{" "}
                      <strong>
                        {result.missStreakAfter === 0 && result.freeTicketsAfter > 0
                          ? `БИЛЕТ ПОЛУЧЕН! (Всего: ${result.freeTicketsAfter})`
                          : `${result.missStreakAfter} / 3 промахов`}
                      </strong>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="single-reveal-wrap gsap-single-card">
                  {!result.isPreview && (
                    <div className="single-dup-pill">
                      {single.isDuplicate
                        ? "ДУБЛИКАТ · +30 SHARD"
                        : "НОВАЯ ИДЕНТИЧНОСТЬ · +10 SHARD"}
                    </div>
                  )}
                  <HoloCard
                    card={single.card}
                    novel={result.novel}
                    unlocked={true}
                    large={true}
                    onOpenDossier={(c) => {
                      onClose();
                      onOpenDossier(c);
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {isMulti && (
            <div ref={multiGridRef} className="multi-reveal-grid">
              {result.items.map((item, idx) => {
                const isFlipped = flippedSlots[idx];
                const slotMeta = LIMBUS_TIERS[item.rarity];
                return (
                  <div
                    key={idx}
                    className={`limbus-slab-wrap tier-${item.rarity.toLowerCase()} ${
                      isFlipped ? "is-flipped" : ""
                    }`}
                    onClick={() => {
                      if (!isFlipped) {
                        setFlippedSlots((prev) => {
                          const next = [...prev];
                          next[idx] = true;
                          return next;
                        });
                        if (soundEnabled) playCardFlipChime(item.rarity);
                        if (item.rarity === "SSR") handleFlash("#ffb800", 0.42, 200);
                      }
                    }}
                  >
                    <div className="limbus-slab-pillar" style={{ background: slotMeta.glow }} />
                    <div className="limbus-slab-inner">
                      <div className="limbus-slab-back">
                        <span className="limbus-slab-code">{slotMeta.code}</span>
                        <small>Нажмите, чтобы разбить</small>
                      </div>
                      <div className="limbus-slab-front">
                        {item.card === null ? (
                          <div className="multi-miss-tile">
                            <span className="multi-miss-code">0</span>
                            <AlertTriangle size={26} />
                            <strong>Пустой осколок</strong>
                            <small>+15 SHARD</small>
                          </div>
                        ) : (
                          <div className="multi-card-slot">
                            <span className={`mini-flag ${item.isDuplicate ? "dup" : "new"}`}>
                              {item.isDuplicate ? "ДУБЛЬ +30" : "НОВЫЙ +10"}
                            </span>
                            <HoloCard
                              card={item.card}
                              novel={result.novel}
                              unlocked={true}
                              onOpenDossier={(c) => {
                                onClose();
                                onOpenDossier(c);
                              }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Canonical Limbus Typewriter Reveal Quote */}
          {spotlightCard && fullQuote && (
            <blockquote className={`limbus-quote-box tier-${spotlightCard.rarity.toLowerCase()} gsap-reveal-meta`}>
              <p>
                {typedQuote}
                {typedQuote.length < fullQuote.length && <span className="quote-cursor">▌</span>}
              </p>
              <footer>
                — <strong>{spotlightCard.name}</strong> · {spotlightCard.title}
              </footer>
            </blockquote>
          )}

          <div className="gacha-actions gsap-reveal-meta">
            {isMulti && !allFlipped && (
              <button
                type="button"
                className="btn-gold"
                onClick={() => setFlippedSlots(result.items.map(() => true))}
              >
                <Eye size={16} />
                <span>Открыть все</span>
              </button>
            )}

            {!isMulti && single?.card && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onClose();
                  onOpenDossier(single.card!);
                }}
              >
                <BookOpen size={16} />
                <span>Открыть полное досье</span>
              </button>
            )}

            {onPullAgain && !result.isPreview && (
              <button
                type="button"
                className="btn-gold"
                onClick={() => {
                  onClose();
                  onPullAgain();
                }}
              >
                <RotateCcw size={16} />
                <span>Ещё извлечение · {pullPriceSol} SOL</span>
              </button>
            )}

            <a
              className="btn-ghost"
              href={getNovelArchiveUrl(result.novel.id)}
              target="_blank"
              rel="noreferrer"
              title={`Открыть страницу «${result.novel.title}» на основном сайте Архива`}
            >
              <BookOpen size={15} />
              <span>В Архив «{result.novel.title}»</span>
              <ExternalLink size={13} />
            </a>

            {result.signature && (
              <a
                className="btn-ghost"
                href={explorerTx(result.signature)}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={15} />
                <span>Explorer</span>
              </a>
            )}
          </div>

          {!result.isPreview && (
            <div className="gacha-pity-note gsap-reveal-meta">
              Pity SSR: <strong>{result.pityAfter} / 5</strong> · Промахи до билета:{" "}
              <strong>{result.missStreakAfter} / 3</strong> · Бесплатных билетов:{" "}
              <strong>{result.freeTicketsAfter}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const GachaRevealModal: React.FC<GachaRevealModalProps> = (props) => {
  const [replayNonce, setReplayNonce] = useState(0);
  const lastResultRef = useRef<PullResultPayload | null>(null);
  const sessionIdRef = useRef(0);

  if (props.result !== lastResultRef.current) {
    lastResultRef.current = props.result;
    if (props.result) {
      sessionIdRef.current += 1;
    }
  }

  if (!props.result) return null;

  return (
    <GachaRevealSession
      key={`${sessionIdRef.current}-${replayNonce}`}
      result={props.result}
      onClose={props.onClose}
      onOpenDossier={props.onOpenDossier}
      onPullAgain={props.onPullAgain}
      onReplay={() => setReplayNonce((n) => n + 1)}
      pullPriceSol={props.pullPriceSol}
      soundEnabled={props.soundEnabled}
      onToggleSound={props.onToggleSound}
    />
  );
};
