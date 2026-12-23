/**
 * Саундтрек: у каждой новеллы своя авторская пьеса (tools/compose_ost.py).
 * Файл читается потоком, поэтому музыка почти не занимает ни процессор, ни память.
 */

export interface Theme {
  name: string;
  file: string;
  /** Длина круга в секундах. Дальше в файле только хвост эха: на него ложится новый круг. */
  loop: number;
}

/** Порядок совпадает с id новелл в catalog.json. */
export const THEMES: Theme[] = [
  { name: "Вальс над Серым Туманом", file: "lord-of-mysteries", loop: 76.364 },
  { name: "Насмешка засчитана", file: "passivki", loop: 77.143 },
  { name: "Ночной экспресс, 1931", file: "baccano", loop: 74.286 },
  { name: "Карусель закрытого парка", file: "my-house-of-horrors", loop: 82.5 },
  { name: "Гора Цин Мао", file: "reverend-gu", loop: 70.588 },
  { name: "Номера отеля «Пионер»", file: "escape-hotel", loop: 68.571 },
  { name: "Возвращение в «Славу»", file: "avatar-king", loop: 75 },
  { name: "Лифт Day Dream Inc.", file: "ghost-work", loop: 72.453 },
];

const FADE = 1.8;

/** Один трек. Два аудиоэлемента по очереди: пока у первого звучит хвост, второй начинает круг. */
class Track {
  private gain: GainNode;
  private voices: { el: HTMLAudioElement; node: MediaElementAudioSourceNode }[] = [];
  private live = 0;
  private handoff = 0;
  private closed = false;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    private theme: Theme
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.setValueAtTime(0, ctx.currentTime);
    this.gain.gain.linearRampToValueAtTime(1, ctx.currentTime + FADE);
    this.gain.connect(out);
    this.start(this.voice(0));
  }

  private voice(i: number) {
    if (!this.voices[i]) {
      const el = new Audio(`/audio/ost/${this.theme.file}.mp3`);
      el.preload = "auto";
      const node = this.ctx.createMediaElementSource(el);
      node.connect(this.gain);
      this.voices[i] = { el, node };
    }
    return this.voices[i].el;
  }

  private start(el: HTMLAudioElement) {
    // Отказ возможен, если вкладку скрыли раньше, чем файл загрузился: resume() попробует снова.
    el.play().catch(() => undefined);
  }

  /** Вызывается несколько раз в секунду и следит за концом круга. */
  pump() {
    if (this.closed || this.handoff) return;
    const left = this.theme.loop - this.voices[this.live].el.currentTime;
    if (left < 6) this.voice(1 - this.live);
    if (left > 0.5) return;
    this.handoff = window.setTimeout(() => {
      this.handoff = 0;
      this.live = 1 - this.live;
      const el = this.voice(this.live);
      el.currentTime = 0;
      this.start(el);
    }, Math.max(0, left * 1000));
  }

  pause() {
    window.clearTimeout(this.handoff);
    this.handoff = 0;
    for (const v of this.voices) v?.el.pause();
  }

  resume() {
    if (!this.closed) this.start(this.voices[this.live].el);
  }

  close(seconds: number) {
    if (this.closed) return;
    this.closed = true;
    window.clearTimeout(this.handoff);
    const now = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setTargetAtTime(0, now, seconds / 4);
    window.setTimeout(() => {
      for (const v of this.voices) {
        if (!v) continue;
        v.el.pause();
        v.el.removeAttribute("src");
        v.el.load();
        v.node.disconnect();
      }
      this.gain.disconnect();
    }, seconds * 1000);
  }
}

/** Проигрыватель: громкость, приглушение, смена тем. */
export class AmbientEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private track: Track | null = null;
  private timer = 0;
  private swap = 0;
  private playing = false;
  private hidden = false;
  private themeId = 0;
  private volume = 0.5;
  private ducked = false;

  /** Открывает звуковое устройство. Это занимает до трети секунды, поэтому вызываем заранее. */
  prepare() {
    if (this.ctx) return;
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 12;
    this.master.connect(limiter);
    limiter.connect(this.ctx.destination);
  }

  async play() {
    this.prepare();
    this.playing = true;
    await this.ctx?.resume();
    if (!this.playing || !this.ctx) return;
    if (this.track) this.track.resume();
    else this.spawn();
    this.applyGain(0.3);
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.track?.pump(), 200);
  }

  pause() {
    this.playing = false;
    this.applyGain(0.12);
    window.clearInterval(this.timer);
    window.setTimeout(() => {
      if (this.playing) return;
      this.track?.pause();
      void this.ctx?.suspend();
    }, 500);
  }

  setTheme(id: number) {
    if (id === this.themeId) return;
    this.themeId = id;
    this.track?.close(FADE);
    this.track = null;
    // При быстром перелистывании полки грузим только тот том, на котором остановились.
    window.clearTimeout(this.swap);
    this.swap = window.setTimeout(() => this.playing && this.spawn(), 220);
  }

  setVolume(v: number) {
    this.volume = v;
    this.applyGain(0.05);
  }

  setDucked(d: boolean) {
    this.ducked = d;
    this.applyGain(0.35);
  }

  setHidden(hidden: boolean) {
    this.hidden = hidden;
    if (!this.ctx || !this.playing) return;
    if (hidden) {
      this.track?.pause();
      void this.ctx.suspend();
    } else {
      void this.ctx.resume();
      if (this.track) this.track.resume();
      else this.spawn();
    }
  }

  destroy() {
    window.clearInterval(this.timer);
    window.clearTimeout(this.swap);
    this.playing = false;
    this.track?.pause();
    this.track = null;
    void this.ctx?.close();
    this.ctx = null;
  }

  private spawn() {
    if (!this.ctx || this.track || this.hidden) return;
    this.track = new Track(this.ctx, this.master, THEMES[this.themeId % THEMES.length]);
  }

  private applyGain(tau: number) {
    if (!this.ctx) return;
    const v = this.playing ? this.volume ** 1.2 * 2.8 * (this.ducked ? 0.08 : 1) : 0;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, tau);
  }
}
