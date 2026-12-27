"""Layers recordings of the three synthwave parts with drums, echo and reverb.

  python3 demos/mix.py bass.wav pad.wav lead.wav out.wav      (mono or stereo 16-bit, 48 kHz)

Each recording is lined up by the marker note four beats before the music.
"""
import sys
import wave

import numpy as np

SR = 48000
BEAT = 60 / 104
BEATS = 42
MARKER_LEAD = 4  # beats from the marker to the music
N = int(BEATS * BEAT * SR)
rng = np.random.default_rng(106)


def load(path):
    with wave.open(path) as w:
        assert w.getframerate() == SR and w.getsampwidth() == 2, path
        x = np.frombuffer(w.readframes(w.getnframes()), "<i2") / 32768.0
        x = x.reshape(-1, w.getnchannels()).mean(axis=1)
    x = x - x.mean()
    env = np.sqrt(np.convolve(x**2, np.ones(96) / 96, "same"))
    onset = int(np.argmax(env > 0.15 * env[: 5 * SR].max()))
    start = onset + int(MARKER_LEAD * BEAT * SR)
    print(f"{path}: marker at {onset / SR:.3f} s")
    out = np.zeros(N)
    take = x[start : start + N]
    out[: len(take)] = take
    return out / np.sqrt((out[: int(32 * BEAT * SR)] ** 2).mean())


def band(x, lo=None, hi=None):
    f = np.fft.rfft(x, axis=0)
    fr = np.fft.rfftfreq(len(x), 1 / SR)
    g = np.ones_like(fr)
    if lo:
        g *= 1 / np.sqrt(1 + (lo / np.maximum(fr, 1e-6)) ** 4)
    if hi:
        g *= 1 / np.sqrt(1 + (fr / hi) ** 4)
    return np.fft.irfft(f * (g if x.ndim == 1 else g[:, None]), len(x), axis=0)


def reverb(x, seconds, lo=250, hi=6000):
    n = int(seconds * SR)
    m = 2 * max(len(x), n)
    out = []
    for _ in range(2):
        ir = band(rng.standard_normal(n), lo, hi) * np.exp(-6.9 * np.arange(n) / n)
        ir /= np.sqrt((ir**2).sum())
        out.append(np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[: len(x)])
    return np.stack(out, 1)


def place(track, hit, beat, gain=1.0):
    i = int(beat * BEAT * SR)
    seg = track[i : i + len(hit)]
    seg += gain * hit[: len(seg)]


def ramp(s):
    return np.arange(int(s * SR)) / SR


t = ramp(0.35)
kick = np.sin(2 * np.pi * (47 * t + 110 / 38 * (1 - np.exp(-38 * t)))) * np.exp(-9 * t)
t = ramp(0.26)
gate = np.minimum(1, (0.26 - t) / 0.025)  # long, flat and cut off short
snare = (0.75 * band(rng.standard_normal(len(t)), 700, 7500) * (0.45 + 0.55 * np.exp(-22 * t)) + 0.7 * np.sin(2 * np.pi * 185 * t) * np.exp(-24 * t)) * gate
t = ramp(0.07)
hat = band(rng.standard_normal(len(t)), 8000) * np.exp(-60 * t)
t = ramp(2.2)
crash = band(rng.standard_normal(len(t)), 5000) * np.exp(-2.2 * t)


def tom(f):
    t = ramp(0.4)
    return np.sin(2 * np.pi * (f * t + f * 0.6 / 22 * (1 - np.exp(-22 * t)))) * np.exp(-8 * t)


kicks, snares, hats, toms = (np.zeros(N) for _ in range(4))
for b in range(32):
    place(kicks, kick, b)
    if b % 2:
        place(snares, snare, b)
    for q in range(4):
        place(hats, hat, b + q / 4, (0.5, 0.25, 0.9, 0.25)[q])
for i, f in enumerate((190, 190, 150, 150, 115, 115)):
    place(toms, tom(f), 30.5 + i / 4, 0.8)
place(kicks, kick, 32)
place(hats, crash, 0, 1.0)
place(hats, crash, 32, 1.6)

bass, pad, lead = (load(p) for p in sys.argv[1:4])

# The kick pushes the bass and pad down, then they swell back
phase = np.arange(N) / SR % BEAT / BEAT
duck = np.where(np.arange(N) < 33 * BEAT * SR, np.clip(phase / 0.55, 0, 1) ** 1.4, 1.0)

echo = np.zeros((N, 2))
d = int(0.75 * BEAT * SR)
for k in range(1, 6):
    echo[k * d :, k % 2] += 0.42**k * band(lead, 400, 4500 / k**0.3)[: N - k * d]


def mono(x, g):
    return np.repeat(g * x[:, None], 2, axis=1)


mix = (
    mono(kicks, 0.62)
    + mono(snares, 0.42) + 0.10 * reverb(snares, 1.1)
    + mono(hats, 0.10)
    + mono(toms, 0.42) + 0.12 * reverb(toms, 1.1)
    + mono(band(bass, 35) * (0.25 + 0.75 * duck), 0.135)
    + mono(band(pad, 180) * (0.4 + 0.6 * duck), 0.040) + 0.055 * reverb(pad * (0.4 + 0.6 * duck), 2.4)
    + mono(band(lead, 180), 0.125) + 0.16 * echo + 0.045 * reverb(lead, 2.0)
)
fade = np.clip((N - np.arange(N)) / (1.5 * SR), 0, 1)[:, None]
mix = np.tanh(1.15 * mix * fade)
mix *= 0.89 / np.abs(mix).max()
with wave.open(sys.argv[4], "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype("<i2").tobytes())
print(f"{sys.argv[4]}: {N / SR:.1f} s, rms {20 * np.log10(np.sqrt((mix**2).mean())):.1f} dB")
