"""
The few taps on a hand drum for getting better at something: public/audio/questStart.mp3.

  python3 art/hand_drum.py <folder with the samples> <folder>

The samples are the tabla from Debian's sonic-pi-samples package. Needs ffmpeg and numpy.
"""
import os
import subprocess
import sys

import numpy as np

RATE = 44100
SECONDS = 2.2
# When, which stroke, how hard, and how much lower it is played
TAPS = [(0, 'tabla_te2', 0.45, 1), (0.14, 'tabla_te1', 0.35, 1), (0.28, 'tabla_na_o', 0.55, 0.9), (0.56, 'tabla_ghe2', 0.9, 0.9)]
# A small room: how much of it there is, and how long it rings (seconds)
WET, ROOM = 0.12, 0.8

samples, folder = sys.argv[1:]
n = int(SECONDS * RATE)
dry = np.zeros(n)
for at, name, hard, pitch in TAPS:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(samples, name + '.flac'), '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.float32).astype(float)
    a = np.interp(np.arange(0, len(a) - 1, pitch), np.arange(len(a)), a)
    i = int(at * RATE)
    a = (a / abs(a).max() * hard)[:n - i]
    dry[i:i + len(a)] += a

rnd = np.random.default_rng(3)
t = np.arange(int(ROOM * RATE)) / RATE
sides = []
for _ in 'lr':
    f = np.fft.rfft(rnd.normal(size=len(t)) * np.exp(-6.9 * t / ROOM))
    hz = np.fft.rfftfreq(len(t), 1 / RATE)
    room = np.fft.irfft(f / (1 + (hz / 1800) ** 2) * (hz > 90), len(t))
    room /= np.sqrt((room ** 2).sum())
    m = n + len(room)
    sides.append(dry + WET * np.fft.irfft(np.fft.rfft(dry, m) * np.fft.rfft(room, m), m)[:n])
out = np.stack(sides, 1) * np.clip((n - np.arange(n)) / (0.5 * RATE), 0, 1)[:, None]
out *= 0.8 / abs(out).max()
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', '-', '-b:a', '160k', os.path.join(folder, 'questStart.mp3')], input=out.astype(np.float32).tobytes(), check=True)
