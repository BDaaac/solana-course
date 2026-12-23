"""Саундтрек «Архива Новелл»: восемь авторских пьес, по одной на новеллу.

Ноты записаны ниже, инструменты синтезируются с нуля, чужих записей и сэмплов нет.
Запуск из папки app:  python tools/compose_ost.py [slug ...]
Результат: public/audio/ost/<slug>.mp3 — тело пьесы и хвост эха длиной TAIL секунд,
на который плеер накладывает начало следующего круга.
"""
import re, shutil, subprocess, sys
from functools import lru_cache
from pathlib import Path
import numpy as np
from scipy.signal import butter, fftconvolve, lfilter, sosfilt

SR = 44100
TAIL = 4.0
OUT = Path("public/audio/ost")
NAMES = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
QUAL = {"": [0, 4, 7], "m": [0, 3, 7], "7": [0, 4, 7, 10], "m7": [0, 3, 7, 10], "maj7": [0, 4, 7, 11]}


def pc(name):
    return NAMES[name[0]] + name.count("#") - name[1:].count("b")


def midi(note):
    m = re.fullmatch(r"([A-G][#b]*)(\d)", note)
    return pc(m[1]) + 12 * (int(m[2]) + 1)


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def chord(name, low):
    """Аккорд в тесном расположении, нижняя нота не ниже low."""
    root, q = re.fullmatch(r"([A-G][#b]?)(.*)", name).groups()
    notes = sorted(low + (pc(root) + i - low) % 12 for i in QUAL[q])
    return notes


def root(name, low):
    return low + (pc(re.match(r"[A-G][#b]?", name)[0]) - low) % 12


def melody(text, beats):
    """«D5:2 E5:1 | F5:3» -> [(доля, нота, длительность)]"""
    out, bars = [], text.split("|")
    for i, bar in enumerate(bars):
        at = 0.0
        for tok in bar.split():
            n, d = tok.split(":")
            if n != "r":
                out.append((i * beats + at, midi(n), float(d)))
            at += float(d)
        assert abs(at - beats) < 1e-6, f"такт {i + 1}: {at} вместо {beats}: {bar}"
    return out


# ───────────── инструменты ─────────────
def tt(d):
    return np.arange(int(SR * d)) / SR


def filt(x, kind, f, order=2):
    return sosfilt(butter(order, f, kind, fs=SR, output="sos"), x)


def adsr(n, a, r, dur):
    t = np.arange(n) / SR
    return np.minimum(1, t / a) * np.clip((dur + r - t) / r, 0, 1) ** 1.5


def rnd(seed):
    return np.random.default_rng(seed)


def partials(f, d, spec, inharm=0.0):
    t = tt(d)
    y = np.zeros_like(t)
    for k, amp, decay in spec:
        fk = f * k * np.sqrt(1 + inharm * k * k)
        if fk < SR / 2.3:
            y += amp * np.exp(-t * decay) * np.sin(2 * np.pi * fk * t)
    y[:90] *= np.linspace(0, 1, 90)
    y[-900:] *= np.linspace(1, 0, 900)
    return y


@lru_cache(4000)
def piano(m, dur):
    f = hz(m)
    k0 = 0.7 + (m - 40) / 45
    y = partials(f, min(dur + 1.0, 5), [(k, 0.62 ** (k - 1) * (1 if k != 7 else 0.3), k0 * (0.7 + 0.35 * k)) for k in range(1, 13)], 0.0004)
    n = min(len(y), 1500)
    y[:n] += filt(rnd(m).normal(0, 1, n), "low", 1800) * np.exp(-np.arange(n) / 250) * 0.12
    return y * np.clip((dur + 0.9 - np.arange(len(y)) / SR) / 0.6, 0, 1) * 0.5


@lru_cache(4000)
def box(m, dur):
    """Музыкальная шкатулка / челеста."""
    return partials(hz(m), 2.6, [(1, 1, 1.9), (2.01, 0.25, 3), (5.93, 0.2, 9), (10.7, 0.08, 22)]) * 0.42


@lru_cache(4000)
def vibes(m, dur):
    t = tt(2.8)
    return partials(hz(m), 2.8, [(1, 1, 1.6), (4, 0.22, 4), (10, 0.05, 14)])[: len(t)] * (1 + 0.22 * np.sin(2 * np.pi * 5 * t)) * 0.4


@lru_cache(4000)
def pluck(m, dur, bright=0.6, hold=2.6):
    """Струна Карплуса–Стронга: гучжэн, гитара, контрабас."""
    f = hz(m)
    n = int(SR * min(hold, dur + 1.6))
    p = SR / f - 0.5
    N = int(p)
    frac = p - N
    exc = np.zeros(n)
    burst = rnd(m * 7).uniform(-1, 1, N)
    exc[:N] = filt(burst, "low", min(18000, 1200 + 9000 * bright))
    loss = 0.5 ** (1 / (f * (0.35 + 90 / f)))
    a = np.zeros(N + 3)
    a[0] = 1
    a[N] = -loss * 0.5 * (1 - frac)
    a[N + 1] = -loss * 0.5
    a[N + 2] = -loss * 0.5 * frac
    y = lfilter([1], a, exc)
    y *= np.clip((n - np.arange(n)) / (0.25 * SR), 0, 1)
    return y / (np.abs(y).max() + 1e-9) * 0.5


def saw(f, t, ph=0.0):
    x = (f * t + ph) % 1
    return 2 * x - 1


def soft(m, dur, a, r, cut, voices=5, spread=9, vib=0.0, seed=1):
    t = tt(dur + r)
    g = rnd(seed + m)
    y = np.zeros_like(t)
    for _ in range(voices):
        det = 2 ** (g.uniform(-spread, spread) / 1200)
        v = 1 + vib * 0.0055 * np.sin(2 * np.pi * g.uniform(4.8, 5.7) * t + g.uniform(0, 6)) * np.clip(t / 0.5, 0, 1)
        y += saw(1, np.cumsum(hz(m) * det * v) / SR, g.uniform())
    return filt(y / voices, "low", cut, 2) * adsr(len(t), a, r, dur)


@lru_cache(2000)
def strings(m, dur):
    return soft(m, dur, 0.28, 0.7, 1900, 6, 11, 0.7) * 0.55


@lru_cache(2000)
def violin(m, dur):
    y = soft(m, dur, 0.09, 0.3, 4200, 2, 4, 1.0, 5)
    return (filt(y, "high", 220) + 0.5 * filt(y, "band", [900, 1700])) * 0.5


@lru_cache(2000)
def cello(m, dur):
    return soft(m, dur, 0.13, 0.5, 1500, 3, 5, 0.9, 9) * 0.65


@lru_cache(2000)
def trem(m, dur):
    y = soft(m, dur, 0.4, 0.5, 2600, 4, 14, 0.3, 21)
    return y * (0.55 + 0.45 * np.sin(2 * np.pi * 11 * np.arange(len(y)) / SR)) * 0.5


@lru_cache(2000)
def choir(m, dur):
    y = soft(m, dur, 0.6, 1.0, 5000, 6, 14, 1.0, 33)
    return (filt(y, "band", [480, 800]) * 1.3 + filt(y, "band", [1000, 1350]) * 0.7 + filt(y, "low", 400) * 0.5) * 0.7


@lru_cache(2000)
def organ(m, dur):
    t = tt(dur + 0.25)
    f = hz(m)
    y = sum(a * np.sin(2 * np.pi * f * k * t + k) for k, a in [(0.5, 0.5), (1, 1), (2, 0.6), (3, 0.28), (4, 0.3), (6, 0.12), (8, 0.1)] if f * k < 15000)
    return y * adsr(len(t), 0.05, 0.22, dur) * 0.16


@lru_cache(2000)
def fair(m, dur):
    """Карусельная шарманка: расстроенные трубы с дыханием."""
    t = tt(dur + 0.12)
    f = hz(m)
    y = np.zeros_like(t)
    for d in (-13, 11):
        ph = 2 * np.pi * np.cumsum(f * 2 ** (d / 1200) * (1 + 0.004 * np.sin(2 * np.pi * 6.1 * t))) / SR
        y += np.sin(ph) + 0.33 * np.sin(3 * ph) + 0.16 * np.sin(5 * ph)
    return y * adsr(len(t), 0.03, 0.1, dur) * 0.15


@lru_cache(2000)
def flute(m, dur, breath=0.05, scoop=0.6):
    """Дицзы и сяо: подъезд к ноте, позднее вибрато, шум дыхания."""
    t = tt(dur + 0.25)
    f = hz(m) * 2 ** ((-scoop * np.exp(-t * 22) + 0.16 * np.clip((t - 0.35) / 0.6, 0, 1) * np.sin(2 * np.pi * 5.1 * t)) / 12)
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = np.sin(ph) + 0.32 * np.sin(2 * ph) + 0.15 * np.sin(3 * ph) + 0.05 * np.sin(4 * ph)
    air = filt(rnd(m).normal(0, 1, len(t)), "band", [hz(m) * 0.9, min(hz(m) * 3.2, 14000)])
    return (y * (1 + 0.1 * np.sin(2 * np.pi * 5.1 * t)) + air * breath * 6 * (0.4 + np.exp(-t * 14))) * adsr(len(t), 0.05, 0.2, dur) * 0.33


@lru_cache(2000)
def trumpet(m, dur):
    """Труба с сурдиной."""
    t = tt(dur + 0.12)
    f = hz(m) * 2 ** ((-0.5 * np.exp(-t * 30) + 0.13 * np.clip((t - 0.25) / 0.3, 0, 1) * np.sin(2 * np.pi * 5.6 * t)) / 12)
    y = np.tanh(1.6 * saw(1, np.cumsum(f) / SR))
    y = filt(y, "band", [900, 2600]) * 1.2 + filt(y, "low", 1300) * 0.5
    return y * adsr(len(t), 0.025, 0.09, dur) * (0.75 + 0.4 * np.exp(-t * 9)) * 0.42


@lru_cache(2000)
def rhodes(m, dur):
    t = tt(min(dur + 0.8, 4))
    f = hz(m)
    mod = 1.5 * np.exp(-t * 3.2) * np.sin(2 * np.pi * f * t) + 0.35 * np.exp(-t * 14) * np.sin(2 * np.pi * 14 * f * t)
    y = np.sin(2 * np.pi * f * t + mod) * np.exp(-t * 1.1)
    return y * adsr(len(t), 0.004, 0.5, dur) * (1 + 0.15 * np.sin(2 * np.pi * 4.6 * t)) * 0.42


@lru_cache(2000)
def chip(m, dur):
    t = tt(dur + 0.06)
    f = hz(m) * 2 ** (0.12 * np.clip((t - 0.2) / 0.2, 0, 1) * np.sin(2 * np.pi * 6 * t) / 12)
    ph = np.cumsum(f) / SR
    y = np.where(ph % 1 < 0.25, 1.0, -1.0) + 0.6 * saw(1, ph * 1.004)
    return filt(y, "low", 5200) * adsr(len(t), 0.004, 0.05, dur) * 0.26


@lru_cache(2000)
def supersaw(m, dur):
    return soft(m, dur, 0.02, 0.18, 6000, 7, 17, 0, 50) * 0.6


@lru_cache(2000)
def stab(m, dur):
    t = tt(dur + 0.1)
    y = saw(hz(m), t) + saw(hz(m) * 1.006, t)
    lo, hi = filt(y, "low", 700), filt(y, "low", 4200)
    e = np.exp(-t * 16)
    return (lo * (1 - e) + hi * e) * adsr(len(t), 0.003, 0.08, dur) * 0.32


@lru_cache(2000)
def synbass(m, dur):
    t = tt(dur + 0.05)
    y = np.tanh(1.5 * (saw(hz(m), t) * 0.6 + np.sin(2 * np.pi * hz(m) * t)))
    return filt(y, "low", 620) * adsr(len(t), 0.004, 0.04, dur) * 0.6


@lru_cache(2000)
def sub(m, dur):
    t = tt(dur + 0.4)
    y = np.sin(2 * np.pi * hz(m) * t) + 0.3 * np.sin(4 * np.pi * hz(m) * t)
    return y * adsr(len(t), 0.06, 0.35, dur) * 0.5


def bell(m, dur):
    return partials(hz(m), 5.5, [(0.5, 0.5, 0.5), (1, 0.8, 0.8), (1.19, 0.5, 1.1), (1.5, 0.35, 1.4), (2, 0.5, 1.6), (2.66, 0.25, 2.5), (4.1, 0.15, 4)]) * 0.3


def noise(d, lo, hi, dec, seed=3):
    t = tt(d)
    return filt(rnd(seed).normal(0, 1, len(t)), "band", [lo, hi]) * np.exp(-t * dec)


@lru_cache(64)
def drum(kind):
    t = tt(0.9)
    sweep = lambda a, b, k: np.sin(2 * np.pi * np.cumsum(b + (a - b) * np.exp(-t * k)) / SR)
    if kind == "kick":
        return sweep(170, 47, 34) * np.exp(-t * 9) * 0.9
    if kind == "taiko":
        return (sweep(118, 58, 16) * np.exp(-t * 4.6) + 0.35 * noise(0.9, 80, 900, 26)) * 0.95
    if kind == "heart":
        return sweep(80, 38, 20) * np.exp(-t * 12)
    if kind == "snare":
        return 0.5 * sweep(240, 180, 30) * np.exp(-t * 22) + 0.8 * noise(0.9, 900, 9000, 17)
    if kind == "clap":
        y = noise(0.9, 900, 5000, 18)
        return (y + 0.7 * np.roll(y, 500) + 0.6 * np.roll(y, 1000)) * 0.7
    if kind == "hat":
        return noise(0.12, 7000, 15000, 60) * 0.6
    if kind == "open":
        return noise(0.4, 6500, 15000, 13) * 0.45
    if kind == "ride":
        return (noise(0.9, 5000, 14000, 7) * 0.35 + partials(3170, 0.9, [(1, 0.1, 7), (1.51, 0.08, 8), (2.13, 0.06, 9)]))
    if kind == "brush":
        n = noise(0.25, 1600, 8000, 15)
        return n * np.minimum(1, np.arange(len(n)) / 700) * 0.7
    if kind == "wood":
        return partials(880, 0.2, [(1, 0.8, 38), (2.6, 0.3, 60)])
    if kind == "rim":
        return partials(1650, 0.12, [(1, 0.5, 60), (1.7, 0.4, 80)]) + noise(0.12, 2000, 7000, 90) * 0.4
    if kind == "shaker":
        n = noise(0.11, 5500, 13000, 40)
        return n * np.minimum(1, np.arange(len(n)) / 500) * 0.5
    if kind == "tick":
        return noise(0.06, 2600, 5200, 130) + partials(2300, 0.06, [(1, 0.35, 110)])
    if kind == "tock":
        return noise(0.06, 1500, 3400, 120) + partials(1500, 0.06, [(1, 0.4, 100)])
    raise KeyError(kind)


class Song:
    def __init__(self, bpm, beats, bars, room=2.4, dark=5200, swing=0.0):
        self.spb, self.beats, self.bars, self.swing = 60 / bpm, beats, bars, swing
        self.length = bars * beats * self.spb
        n = int(SR * (self.length + TAIL + 7))
        self.dry, self.wet = np.zeros((2, n)), np.zeros((2, n))
        self.room, self.dark = room, dark
        self.g = rnd(77)

    def time(self, beat):
        whole, frac = divmod(beat + 1e-9, 1)
        if self.swing and abs(frac - 0.5) < 0.01:
            frac = 0.5 + self.swing
        return (whole + frac) * self.spb

    def put(self, y, beat, vol, pan=0.0, rev=0.3, human=0.006):
        i = int(SR * max(0, self.time(beat) + self.g.uniform(-human, human)))
        y = y[: self.dry.shape[1] - i] * vol
        for ch, p in enumerate((np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4))):
            self.dry[ch, i : i + len(y)] += y * p
            self.wet[ch, i : i + len(y)] += y * p * rev

    def play(self, inst, notes, bar, vol, pan=0.0, rev=0.3, shift=0, legato=1.0):
        for at, m, d in notes:
            swell = 1 + 0.08 * np.sin(at * 0.7) + self.g.uniform(-0.06, 0.06)
            self.put(inst(m + shift, round(d * self.spb * legato, 3)), bar * self.beats + at, vol * swell, pan, rev)

    def pad(self, inst, chords, bar, vol, low=50, pan=0.0, rev=0.5, spread=0.35):
        for i, c in enumerate(chords):
            ns = chord(c, low)
            for k, m in enumerate(ns):
                self.put(inst(m, round(self.beats * self.spb, 3)), (bar + i) * self.beats, vol, pan + spread * (k / (len(ns) - 1) * 2 - 1), rev)

    def drum(self, kind, bar, count, pattern, vol, pan=0.0, rev=0.15):
        for b in range(count):
            for at in pattern:
                at, v = at if isinstance(at, tuple) else (at, 1)
                self.put(drum(kind), (bar + b) * self.beats + at, vol * v * self.g.uniform(0.86, 1.06), pan, rev, 0.004)

    def bed(self, lo, hi, vol, lfo=0.07):
        """Тихий шумовой фон: ветер, дождь, гул."""
        n = self.dry.shape[1]
        t = np.arange(n) / SR
        edge = np.clip(t / 3, 0, 1) * np.clip((self.length + TAIL - t) / TAIL, 0, 1)
        for ch in (0, 1):
            x = filt(rnd(8 + ch).normal(0, 1, n), "band", [lo, hi])
            self.dry[ch] += x * vol * edge * (0.65 + 0.35 * np.sin(2 * np.pi * lfo * t + ch * 1.3))

    def render(self):
        t = tt(self.room * 1.6)
        out = []
        for ch in (0, 1):
            ir = rnd(200 + ch).normal(0, 1, len(t)) * np.exp(-t * 6.9 / self.room)
            ir = filt(filt(ir, "low", self.dark), "high", 160)
            ir[: int(0.018 * SR)] *= 0.2
            ir /= np.sqrt((ir**2).sum())
            out.append(filt(self.dry[ch] + fftconvolve(self.wet[ch], ir)[: self.dry.shape[1]], "high", 32))
        y = np.array(out)[:, : int(SR * (self.length + TAIL))]
        f = int(SR * 1.5)
        y[:, -f:] *= np.linspace(1, 0, f) ** 2
        body = y[:, : int(SR * self.length)]
        y *= 0.135 / np.sqrt((body**2).mean())
        return np.tanh(y * 1.05) * 0.95


# ───────────── пьесы ─────────────
def lord_of_mysteries():
    """Викторианский вальс ре минор: шкатулка, скрипка, орган, часы и колокол над туманом."""
    A = "Dm Dm Gm Dm Bb Gm A7 A7 Dm Dm Gm Dm Bb A7 Dm Dm".split()
    B = "F C7 Dm A7 Bb F Gm A7 F C7 Dm A7 Bb Gm A7 A7".split()
    a = melody("D5:2 E5:1 | F5:1 E5:1 D5:1 | G5:2 A5:1 | F5:3 | D5:2 F5:1 | Bb5:2 A5:1 | G5:1 F5:1 E5:1 | C#5:3 | D5:2 E5:1 | F5:1 G5:1 A5:1 | Bb5:2 D6:1 | A5:3 | F5:1 D5:1 Bb4:1 | C#5:1 E5:1 G5:1 | D5:3 | D5:1 r:2", 3)
    b = melody("A5:2 C6:1 | G5:2 E5:1 | F5:2 D5:1 | E5:1 C#5:1 A4:1 | D5:2 F5:1 | C5:2 A4:1 | Bb4:1 D5:1 G5:1 | E5:3 | C6:2 A5:1 | Bb5:1 G5:1 E5:1 | A5:2 F5:1 | G5:1 E5:1 C#5:1 | F5:2 D5:1 | Bb5:2 G5:1 | A5:1 G5:1 E5:1 | C#5:2 A4:1", 3)
    s = Song(132, 3, 56, 3.2, 4600)
    s.bed(2500, 8000, 0.006)
    s.pad(organ, "Dm Dm Bb Bb Gm Gm A7 A7".split(), 0, 0.3, 45, rev=0.6)
    for i in (0, 4):
        s.put(bell(50, 1), i * 3, 0.5, -0.2, 0.8)
    s.drum("tick", 0, 56, [0], 0.16, 0.4)
    s.drum("tock", 0, 56, [1.5], 0.12, 0.4)

    def waltz(ch, bar, vol):
        for i, c in enumerate(ch):
            s.put(pluck(root(c, 36), 1.1, 0.4), (bar + i) * 3, vol * 1.5, 0, 0.2)
            for beat in (1, 2):
                for m in chord(c, 55)[:3]:
                    s.put(pluck(m, 0.3, 0.9, 0.7), (bar + i) * 3 + beat, vol * 0.5, -0.35, 0.3)

    waltz(A, 8, 0.4)
    waltz(B, 24, 0.45)
    waltz(A, 40, 0.5)
    s.play(box, a, 8, 0.6, 0.2, 0.55, 12)
    s.pad(strings, A, 8, 0.1, 50)
    s.play(violin, b, 24, 0.42, 0.1, 0.5)
    s.pad(strings, B, 24, 0.16, 50)
    s.play(box, a, 40, 0.5, 0.25, 0.55, 12)
    s.play(violin, a, 40, 0.34, -0.2, 0.5)
    s.pad(strings, A, 40, 0.18, 50)
    s.pad(organ, A, 40, 0.16, 45, rev=0.6)
    s.put(bell(50, 1), 24 * 3, 0.4, -0.2, 0.8)
    s.put(bell(50, 1), 40 * 3, 0.45, -0.2, 0.8)
    return s


def passivki():
    """Озорная сянься: гучжэн и дицзы в соль мажорной пентатонике, деревянные коробочки."""
    A = "G G Em Em C D G D".split()
    B = "Em C G D Em C D G".split()
    a = melody("G4:.5 A4:.5 B4:.5 D5:.5 E5:1 D5:1 | B4:.5 D5:.5 B4:.5 A4:.5 G4:2 | E5:.5 G5:.5 E5:.5 D5:.5 B4:1 D5:1 | E5:3 r:1 | G5:1 E5:.5 D5:.5 C5:1 E5:1 | D5:1 A4:.5 B4:.5 D5:2 | B4:.5 D5:.5 G5:1 D5:.5 B4:.5 A4:1 | A4:3 r:1", 4)
    b = melody("B5:1 A5:.5 G5:.5 E5:2 | G5:1 E5:.5 D5:.5 C5:2 | D5:.5 E5:.5 G5:1 B5:1 A5:1 | A5:3 r:1 | B5:1 A5:.5 G5:.5 E5:1 G5:1 | E5:1 D5:.5 C5:.5 E5:2 | D5:.5 E5:.5 D5:.5 B4:.5 A4:1 D5:1 | G5:3 r:1", 4)
    s = Song(112, 4, 36, 1.9, 7000)
    zheng = lambda m, d: pluck(m, d, 1.0, 2.4)

    def groove(ch, bar, full):
        for i, c in enumerate(ch):
            r, tones = root(c, 40), chord(c, 55)
            for at, m in ((0, r), (1.5, r + 7), (2, r + 12), (3, r + 7)):
                s.put(pluck(m, 0.4, 0.35, 0.9), (bar + i) * 4 + at, 0.5, 0, 0.12)
            for k in range(8):
                s.put(zheng(tones[[0, 1, 2, 1][k % 4]] + (12 if k % 4 == 2 else 0), 0.4), (bar + i) * 4 + k / 2, 0.17, -0.5, 0.3)
        s.drum("wood", bar, len(ch), [0, 1.5, (2.5, 0.7), 3], 0.22, 0.45)
        s.drum("shaker", bar, len(ch), [k / 2 for k in range(8)], 0.1, -0.3)
        if full:
            s.drum("taiko", bar, len(ch), [0, (2.5, 0.6)], 0.42)
            s.drum("clap", bar, len(ch), [1, 3], 0.1, 0.1)

    run = [55, 57, 59, 62, 64, 67, 69, 71, 74, 76, 79, 81, 83, 86, 88, 91]
    for k, m in enumerate(run):
        s.put(zheng(m, 0.5), k / 4, 0.3, -0.5 + k / 16, 0.4)
    groove("G D G D".split(), 0, False)
    groove(A, 4, False)
    groove(A, 12, True)
    groove(B, 20, True)
    groove(A, 28, True)
    s.play(zheng, a, 4, 0.62, 0.1, 0.35, 12)
    s.play(flute, a, 12, 0.27, 0.15, 0.4, 12, 0.92)
    s.play(zheng, a, 12, 0.3, -0.2, 0.35)
    s.play(flute, b, 20, 0.33, 0.15, 0.4)
    s.pad(strings, B, 20, 0.12, 55)
    s.play(flute, a, 28, 0.25, 0.2, 0.4, 12, 0.92)
    s.play(zheng, a, 28, 0.42, -0.2, 0.35, 12)
    s.pad(strings, A, 28, 0.12, 55)
    return s


def baccano():
    """Горячий джаз до минор: труба с сурдиной, шагающий контрабас и стук колёс экспресса."""
    A = "Cm Cm Fm Cm Ab7 G7 Cm G7".split()
    B = "Fm Bb7 Eb Ab Fm G7 Cm G7".split()
    a = melody("r:1 G4:.5 C5:.5 Eb5:1 D5:.5 C5:.5 | Eb5:1 C5:1 G4:2 | r:1 Ab4:.5 C5:.5 F5:1 Eb5:.5 C5:.5 | Eb5:1.5 D5:.5 C5:2 | C5:.5 Eb5:.5 Gb5:1 F5:.5 Eb5:.5 C5:1 | B4:1 D5:1 F5:1.5 D5:.5 | Eb5:.5 D5:.5 C5:1 G4:1 C5:1 | B4:1 G4:2 r:1", 4)
    b = melody("C5:1 Ab5:1.5 G5:.5 F5:1 | D5:1 F5:1.5 Eb5:.5 D5:1 | Eb5:1 G5:1.5 F5:.5 Eb5:1 | C5:3 r:1 | Ab5:1 F5:1 C5:1 Ab4:1 | G4:.5 B4:.5 D5:1 F5:1 D5:1 | Eb5:1 D5:.5 C5:1.5 G4:1 | B4:2 G4:1 r:1", 4)
    solo = melody("C5:.5 Eb5:.5 G5:.5 A5:.5 G5:.5 Eb5:.5 C5:1 | r:.5 G5:.5 Gb5:.5 F5:.5 Eb5:.5 C5:.5 G4:1 | F5:.5 Ab5:.5 C6:1 Ab5:.5 F5:.5 C5:1 | Eb5:.5 G5:.5 C6:.5 G5:.5 Eb5:2 | Gb5:.5 Eb5:.5 C5:.5 Eb5:.5 Ab5:1 Gb5:1 | F5:.5 D5:.5 B4:.5 D5:.5 G5:1 F5:1 | Eb5:.5 G5:.5 C6:1 Bb5:.5 G5:.5 Eb5:1 | D5:.5 F5:.5 B5:1 G5:2", 4)
    s = Song(168, 4, 52, 1.3, 5200, 0.16)
    prog = "Cm Cm G7 G7".split() + A + A + B + A + A + B + A[:]
    prog = prog[:52]
    for i, c in enumerate(prog):
        nxt = root(prog[(i + 1) % len(prog)], 36)
        ns = chord(c, 36)
        r = root(c, 36)
        walk = [r, sorted(ns, key=lambda m: abs(m - r - 3.5))[0], r + 7, nxt + (1 if i % 2 else -1)]
        for k, m in enumerate(walk):
            s.put(pluck(m, 0.34, 0.3, 0.75), i * 4 + k, 0.75, -0.05, 0.1)
        for at in (((1.5, 3), (1, 2.5), (0.5, 3))[i % 3] if i >= 4 else ()):
            for m in chord(c, 56):
                s.put(piano(m, 0.22), i * 4 + at, 0.17, -0.4, 0.2)
    s.drum("ride", 4, 48, [0, 1, (1.5, 0.6), 2, 3, (3.5, 0.6)], 0.2, 0.4)
    s.drum("brush", 0, 52, [1, 3], 0.3, 0.2)
    s.drum("brush", 0, 52, [(k / 2, 0.45) for k in range(8)], 0.17, -0.3)
    s.drum("kick", 4, 48, [0, (2.5, 0.5)], 0.28)
    s.play(trumpet, a, 4, 1.05, 0.15, 0.25, 0, 0.9)
    s.play(trumpet, a, 12, 1.05, 0.15, 0.25, 0, 0.9)
    s.play(violin, a, 12, 0.12, -0.3, 0.3, -12)
    s.play(trumpet, b, 20, 1.05, 0.15, 0.25, 0, 0.9)
    s.play(piano, a, 28, 0.38, -0.1, 0.25, 12)
    s.play(piano, solo, 36, 0.38, -0.1, 0.25)
    s.play(trumpet, b, 44, 1.05, 0.15, 0.25, 0, 0.9)
    return s


def my_house_of_horrors():
    """Карусель закрытого парка: расстроенная шкатулка в си миноре, хор и сердцебиение."""
    A = "Bm Bm C C Bm Em F#7 F#7 Bm Bm C C Em F#7 Bm Bm".split()
    M = "Bm C Bm C Em Em F#7 F#7".split()
    a = melody("F#5:1 D5:1 B4:1 | F#5:2 D5:1 | G5:1 E5:1 C5:1 | G5:3 | F#5:1 D5:1 B4:1 | E5:1 G5:1 B5:1 | A#5:2 G5:1 | F#5:3 | F#5:1 D5:1 B4:1 | F#5:1 G5:1 F#5:1 | G5:1 E5:1 C5:1 | E5:3 | B5:1 G5:1 E5:1 | A#5:1 F#5:1 C#5:1 | B4:3 | r:3", 3)
    m = melody("B3:3 | C4:2 G3:1 | F#3:3 | G3:2 E3:1 | E4:2 G4:1 | B3:3 | A#3:2 C#4:1 | F#3:3", 3)
    s = Song(96, 3, 44, 3.8, 3600)
    s.bed(180, 620, 0.03, 0.05)
    sick = lambda n, d: np.interp(np.arange(len(y := box(n, d))) * 2 ** (rnd(n * 3 + int(d * 9)).uniform(-26, 18) / 1200), np.arange(len(y)), y)
    s.pad(sub, "Bm Bm Bm Bm".split(), 0, 0.12, 35, spread=0)
    for i, c in enumerate(A + M + A):
        s.put(sub(root(c, 30), 3 * s.spb), (4 + i) * 3, 0.22, 0, 0.1)
    s.drum("heart", 0, 44, [0, (0.42, 0.65)], 0.34)
    s.play(sick, a[:12], 0, 0.22, 0.5, 0.9, 12)
    s.play(sick, a, 4, 0.62, 0.15, 0.6, 12)
    s.pad(choir, A[8:], 12, 0.1, 47, rev=0.8)
    s.play(cello, m, 20, 0.6, -0.15, 0.5)
    s.pad(choir, M, 20, 0.2, 54, rev=0.8)
    for i in range(8):
        s.put(trem(83 + i % 2, 3 * s.spb), (20 + i) * 3, 0.06, 0.5, 0.8)
        s.put(trem(84 - i % 2, 3 * s.spb), (20 + i) * 3, 0.05, -0.5, 0.8)
    for i, c in enumerate(A):
        for beat in (1, 2):
            for n in chord(c, 54)[:3]:
                s.put(fair(n, 0.3), (28 + i) * 3 + beat, 0.22, -0.3, 0.4)
        s.put(fair(root(c, 42), 0.5), (28 + i) * 3, 0.42, -0.3, 0.4)
    s.play(fair, a, 28, 0.36, 0.25, 0.5, 0, 0.85)
    s.play(sick, a, 28, 0.42, 0.1, 0.6, 12)
    s.pad(choir, A, 28, 0.13, 47, rev=0.8)
    for bar in (3, 19, 27, 43):
        s.put(bell(47, 1), bar * 3, 0.3, 0.3, 0.9)
    return s


def reverend_gu():
    """Гора Цин Мао: сяо, гучжэн, низкие струнные и барабаны в ми миноре."""
    A = "Em C D Em G C Am Bm".split()
    B = "C D Em G Am C D Em".split()
    a = melody("E5:2 G5:1 A5:1 | G5:1 E5:3 | D5:1 E5:.5 D5:.5 A4:2 | B4:3 r:1 | B4:1 D5:1 G5:1.5 A5:.5 | G5:1 E5:3 | A4:1 C5:1 E5:1 D5:1 | B4:3 r:1", 4)
    b = melody("E5:1 G5:1 C6:2 | A5:1.5 G5:.5 F#5:1 A5:1 | B5:3 A5:1 | G5:1 D5:1 B4:2 | C5:1 E5:1 A5:2 | G5:1 E5:1 C5:2 | D5:1 F#5:1 A5:1 D5:1 | E5:3 r:1", 4)
    s = Song(68, 4, 20, 3.6, 5000)
    s.bed(250, 900, 0.022, 0.06)
    zheng = lambda m, d: pluck(m, d, 0.8, 3.0)
    xiao = lambda m, d: flute(m, d, 0.09, 0.9)
    P = "Em Em C D".split() + A + B
    for i, c in enumerate(P):
        t = chord(c, 52)
        s.put(sub(root(c, 28), 4 * s.spb), i * 4, 0.24, 0, 0.1)
        for k, m in enumerate([t[0] - 12, t[1], t[2], t[0] + 12, t[1] + 12, t[0] + 12, t[2], t[1]]):
            if i >= 12 or k % 2 == 0 or k > 5:
                s.put(zheng(m, 1.2), i * 4 + k / 2, 0.3, -0.4 + k * 0.08, 0.45)
    s.pad(cello, P, 0, 0.17, 40, rev=0.5)
    s.pad(choir, B, 12, 0.17, 52, rev=0.8)
    s.pad(strings, B, 12, 0.17, 59, rev=0.5)
    s.drum("taiko", 0, 12, [0, (3.5, 0.35)], 0.55, 0, 0.4)
    s.drum("taiko", 12, 8, [0, (1.5, 0.5), 2, (3, 0.45), (3.5, 0.6)], 0.62, 0, 0.4)
    s.drum("wood", 12, 8, [(1, 0.5), (3, 0.5)], 0.14, 0.5, 0.5)
    s.play(xiao, a, 4, 0.42, 0.1, 0.6)
    s.play(xiao, b, 12, 0.46, 0.1, 0.6)
    s.play(violin, b, 12, 0.17, -0.25, 0.6, -12)
    return s


def escape_hotel():
    """Коридоры «Пионера»: тикающие часы, упрямое остинато фортепиано, тремоло и звонок портье."""
    A = "Fm Fm Db Db Bbm Bbm C7 C7".split()
    B = "Db Eb Fm Ab Db Bbm C7 C7".split()
    a = melody("r:1 C5:.5 Db5:.5 C5:1 Ab4:1 | F4:3 r:1 | r:1 C5:.5 Db5:.5 F5:1 Db5:1 | Ab4:3 r:1 | r:1 Bb4:.5 C5:.5 Db5:1 F5:1 | F5:1 Db5:1 Bb4:2 | C5:1 E5:1 G5:1.5 E5:.5 | C5:3 r:1", 4)
    b = melody("F5:2 Ab5:2 | G5:1.5 F5:.5 Eb5:2 | F5:1 C5:1 Ab4:2 | C5:2 Eb5:2 | F5:1 Ab5:1 Db5:2 | Db5:1 F5:1 Bb5:2 | G5:1 E5:1 C5:2 | E5:3 r:1", 4)
    s = Song(98, 4, 28, 2.7, 4600)
    P = "Fm Fm Fm C7".split() + A + B + A
    s.bed(70, 200, 0.02, 0.03)
    s.drum("tick", 0, 28, [0, 2], 0.3, 0.45)
    s.drum("tock", 0, 28, [1, 3], 0.26, 0.45)
    for i, c in enumerate(P):
        t = chord(c, 53)
        big = 12 <= i < 20
        for k in range(8):
            s.put(piano([t[0], t[2], t[1], t[2]][k % 4], 0.4), i * 4 + k / 2, 0.2 if k % 4 else 0.27, -0.35, 0.3)
            if i >= 4:
                s.put(synbass(root(c, 29), 0.17), i * 4 + k / 2, 0.24 if k % 2 else 0.34, 0, 0.05)
    s.pad(trem, P[4:12], 4, 0.07, 65, rev=0.6)
    s.pad(strings, B, 12, 0.24, 53, rev=0.5)
    s.pad(trem, A, 20, 0.12, 65, rev=0.6)
    s.pad(cello, A, 20, 0.14, 41, rev=0.4)
    s.drum("heart", 4, 8, [0, (0.5, 0.5)], 0.45)
    s.drum("kick", 12, 16, [0, (1.5, 0.7), 2.5], 0.42)
    s.drum("rim", 12, 16, [1, 3, (3.75, 0.5)], 0.22, 0.2, 0.4)
    s.drum("hat", 12, 16, [k / 2 for k in range(8)], 0.09, 0.35)
    s.play(piano, a, 4, 0.62, 0.1, 0.45, 12)
    s.play(violin, b, 12, 0.4, 0.1, 0.45)
    s.play(piano, b, 12, 0.26, 0.2, 0.4, 12)
    s.play(piano, a, 20, 0.6, 0.1, 0.45, 12)
    s.play(violin, a, 20, 0.2, -0.2, 0.5)
    for bar in (0, 11.75, 27.5):
        s.put(partials(2093, 2.4, [(1, 0.5, 2), (2.76, 0.25, 4), (5.4, 0.1, 9)]), bar * 4, 0.22, 0.5, 0.7)
    return s


def avatar_king():
    """Возвращение в «Славу»: синтвейв ля минор, бочка четыре в такт, чип-лид и суперпила."""
    A = "Am F C G Am F C G".split()
    B = "F G Am C F G Am Am".split()
    a = melody("A5:1 E5:.5 G5:1 A5:.5 C6:1 | A5:1.5 G5:.5 F5:2 | E5:1 G5:.5 C6:1 B5:.5 G5:1 | D5:1 G5:1 B5:2 | A5:1 E5:.5 G5:1 A5:.5 C6:1 | C6:1 A5:.5 F5:.5 A5:2 | G5:.5 E5:.5 G5:.5 C6:.5 E6:1 C6:1 | D6:3 B5:1", 4)
    b = melody("C6:1.5 A5:.5 F5:1 A5:1 | B5:1.5 G5:.5 D5:1 G5:1 | C6:1 B5:1 A5:1 E5:1 | G5:3 r:1 | C6:1 D6:1 C6:1 A5:1 | B5:1 D6:1 G6:2 | E6:3 C6:1 | A5:3 r:1", 4)
    s = Song(128, 4, 40, 1.8, 8000)
    P = A[:4] + A + A + B + "F G Am Am".split() + B
    for i, c in enumerate(P):
        t = chord(c, 57)
        quiet = 28 <= i < 32
        arp = [t[0], t[1], t[2], t[0] + 12, t[2], t[1] + 12, t[0] + 12, t[2]]
        for k in range(16):
            s.put(stab(arp[k % 8], 0.1), i * 4 + k / 4, 0.15 + (0.05 if k % 4 == 0 else 0), 0.45 * (-1) ** k, 0.3)
            if i >= 4 and not quiet and k % 4:
                s.put(synbass(root(c, 33), 0.1), i * 4 + k / 4, 0.42, 0, 0.02)
        if i >= 12:
            for m in t:
                s.put(supersaw(m, (1.9 if not quiet else 4) * s.spb), i * 4, 0.12, 0.3 * (-1) ** m, 0.35)
                if not quiet:
                    s.put(supersaw(m, 1.4 * s.spb), i * 4 + 2.5, 0.11, 0.3 * (-1) ** m, 0.35)
    for bar, n in ((4, 24), (32, 8)):
        s.drum("kick", bar, n, [0, 1, 2, 3], 0.62, 0, 0.04)
        s.drum("clap", bar, n, [1, 3], 0.32, 0, 0.25)
        s.drum("hat", bar, n, [k / 4 for k in range(16) if k % 4 != 2], 0.1, 0.25)
        s.drum("open", bar, n, [0.5, 1.5, 2.5, 3.5], 0.15, -0.2)
    s.drum("snare", 31, 1, [(k / 4, 0.3 + k / 20) for k in range(16)], 0.32)
    s.drum("snare", 11, 1, [2, 2.5, 3, 3.25, 3.5, 3.75], 0.25)
    s.play(chip, a, 4, 0.55, 0, 0.3, 0, 0.9)
    s.play(chip, a, 12, 0.6, 0, 0.3, 0, 0.9)
    s.play(supersaw, b, 20, 0.42, 0, 0.35)
    s.play(chip, b, 20, 0.36, 0, 0.3, 0, 0.9)
    s.play(piano, b[:13], 28, 0.45, 0, 0.5)
    s.play(supersaw, b, 32, 0.42, 0, 0.35)
    s.play(chip, b, 32, 0.42, 0.1, 0.3, 0, 0.9)
    return s


def ghost_work():
    """Музыка из лифта Day Dream Inc.: приветливая босанова, которая понемногу портится."""
    A = "Ebmaj7 Cm7 Fm7 Bb7 Ebmaj7 Cm7 Fm7 Bb7".split()
    B = "Abmaj7 Abm7 Gm7 C7 Fm7 Bb7 Ebmaj7 Ebmaj7".split()
    a = melody("G5:1.5 F5:.5 D5:1 Bb4:1 | Eb5:3 r:1 | Ab5:1.5 G5:.5 Eb5:1 C5:1 | D5:3 r:1 | G5:1.5 Bb5:.5 D6:1 Bb5:1 | G5:2 Eb5:2 | C5:1 Eb5:1 Ab5:1 G5:1 | F5:3 r:1", 4)
    b = melody("C6:1.5 Bb5:.5 G5:2 | B5:1.5 Bb5:.5 Gb5:2 | F5:1.5 G5:.5 Bb5:2 | G5:1 E5:3 | Ab5:1 G5:.5 F5:.5 C5:2 | D5:1 F5:1 Ab5:1 F5:1 | G5:3 r:1 | Eb5:3 r:1", 4)
    s = Song(106, 4, 32, 1.7, 5200)
    P = A[:4] + A + B + A + A[:4]

    def tape(inst):
        """Плёнка «плывёт»: высота медленно гуляет."""
        def f(m, d):
            y = inst(m, d)
            n = np.arange(len(y))
            return np.interp(n + 34 * np.sin(2 * np.pi * 0.9 * n / SR + m), n, y)
        return f

    for i, c in enumerate(P):
        odd = i >= 20
        r, keys = root(c, 34), (tape(rhodes) if odd else rhodes)
        for at, m, d in ((0, r, 1.3), (1.5, r + 7, 0.4), (2, r + 7, 1.3), (3.5, r, 0.4)):
            s.put(pluck(m, d * s.spb, 0.3, 1.0), i * 4 + at, 0.62, 0, 0.1)
        for at, d in ((0, 0.9), (1.5, 0.8), (3, 0.7)) if i % 2 == 0 else ((0.5, 0.9), (2, 0.8), (3.5, 0.5)):
            for m in chord(c, 55):
                s.put(keys(m, round(d * s.spb, 3)), i * 4 + at, 0.17, -0.25, 0.25)
    s.drum("rim", 2, 30, [0, 1.5, 3], 0.2, 0.3)
    s.drum("rim", 3, 1, [2], 0.1, 0.3)
    s.drum("shaker", 0, 32, [(k / 2, 1 if k % 2 else 0.6) for k in range(8)], 0.17, -0.4)
    s.drum("kick", 4, 28, [0, (1.5, 0.5), 2, (3.5, 0.5)], 0.22)
    s.play(vibes, a, 4, 0.66, 0.2, 0.35)
    s.play(vibes, b, 12, 0.6, 0.2, 0.35)
    s.play(flute, b, 12, 0.2, -0.1, 0.4, 0, 0.9)
    s.play(tape(vibes), a, 20, 0.62, 0.2, 0.55)
    s.pad(choir, A, 20, 0.13, 51, rev=0.8)
    for i in range(12):
        s.put(trem(87 - (i % 3), 4 * s.spb), (20 + i) * 4, 0.035, 0.5, 0.9)
    for bar in (0, 12, 28):
        s.put(box(84, 1), bar * 4, 0.4, 0.5, 0.6)
        s.put(box(80, 1), bar * 4 + 0.75, 0.4, 0.5, 0.6)
    return s


SONGS = {f.__name__.replace("_", "-"): f for f in (lord_of_mysteries, passivki, baccano, my_house_of_horrors, reverend_gu, escape_hotel, avatar_king, ghost_work)}


LOUDNESS = -17.0


def encode(y, path):
    """MP3 с одинаковой воспринимаемой громкостью у всех пьес (нужен ffmpeg в PATH)."""
    raw = (y.T.astype("<f4")).tobytes()
    src = [shutil.which("ffmpeg") or "ffmpeg", "-hide_banner", "-nostats", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-"]
    log = subprocess.run([*src, "-af", "ebur128", "-f", "null", "-"], input=raw, capture_output=True, check=True).stderr.decode("utf8", "ignore")
    lufs = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", log)[-1])
    fx = f"volume={LOUDNESS - lufs:.2f}dB,alimiter=limit=0.89:level=false"
    subprocess.run([*src, "-af", fx, "-c:a", "libmp3lame", "-b:a", "128k", "-map_metadata", "-1", str(path)], input=raw, capture_output=True, check=True)
    return lufs


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for slug in sys.argv[1:] or SONGS:
        s = SONGS[slug]()
        y = s.render()
        path = OUT / f"{slug}.mp3"
        lufs = encode(y, path)
        print(f"{slug}: loop {s.length:.3f} s, {lufs} -> {LOUDNESS} LUFS, {path.stat().st_size / 1e6:.2f} MB", flush=True)


if __name__ == "__main__":
    main()
