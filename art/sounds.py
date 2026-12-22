"""
Builds public/audio from the recordings credited in public/audio/CREDITS.md.

  python3 -I art/sounds.py <folder with the unpacked downloads>

Needs ffmpeg and numpy. Every effect ends up in one file, effects.mp3, and
src/client/audio/effects.json says where in it each one is. Music and ambience
are files of their own, streamed or fetched as the game gets to them.
"""
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np

SRC = sys.argv[1]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'public/audio')
RATE = 44100

RSP = 'x_rpg_sound_pack/RPG Sound Pack/'
RD = 'x_80-CC0-RPG-SFX_0/'
CR = 'x_cr/'
K = 'x_RPGsounds_Kenney/OGG/'
IMP = 'x_imp/qubodupImpact/qubodupImpact'
ST = 'x_steps/'
MED = 'x_med/'
CLASH = 'x_cl/sword_clash.'
SNARL = ['monster-snarls-2_0.ogg', 'monster-snarls_0.ogg', 'monster-snarl-5.ogg', 'monster-snarl-attack.ogg']


def c(file, at=0.0, dur=None, pitch=1.0, slow=1.0, low=None, high=None, echo=False, mix=None):
    """A cut of a recording. pitch also changes its speed, slow only its length. mix lays another cut over it."""
    return dict(file=file, at=at, dur=dur, pitch=pitch, slow=slow, low=low, high=high, echo=echo, mix=mix)


def each(fmt, ns, **k):
    return [c(fmt.format(n), **k) for n in ns]


EFFECTS = {
    # Footsteps: the same soft tread, with what is underfoot over it
    'stepDirt': [c(f'{K}footstep0{n}.ogg', low=1200, mix=(c(ST + 'gravel.ogg', dur=0.3, pitch=0.85 * p, low=2600), 0.16)) for n, p in ((0, 1), (2, 0.92), (5, 1.08), (7, 0.97))],
    'stepGrass': [c(f'{K}footstep0{n}.ogg', low=700, mix=(c(f'{ST}leaves0{m}.ogg', pitch=0.9 * p, low=6000), 0.3)) for n, m, p in ((0, 1, 1), (2, 2, 1), (5, 1, 0.92), (7, 2, 1.08))],
    'stepStone': each(K + 'footstep0{}.ogg', (1, 3, 8, 9)),
    # Weapons
    'swing': [c(MED + 'Katana Swing.wav', at, 0.32, high=250) for at in (0.3, 2.25, 4.5, 6.95)],
    'hit': [c(IMP + 'Meat01.ogg'), c(IMP + 'Meat02.ogg'), c(K + 'knifeSlice.ogg', mix=(c(IMP + 'Meat02.ogg'), 0.9)), c(K + 'knifeSlice2.ogg', mix=(c(IMP + 'Meat01.ogg'), 0.9))],
    'kick': [c(IMP + 'Meat02.ogg', pitch=0.75, mix=(c(IMP + 'Wood.ogg', pitch=0.8), 0.5))],
    'block': each(CLASH + '{}.ogg', (2, 4, 5, 10), dur=0.7),
    'hurt': [c(IMP + 'Meat02.ogg', pitch=p, mix=(c(K + 'dropLeather.ogg'), 0.5)) for p in (0.85, 0.95)],
    'draw': each(RSP + 'battle/sword-unsheathe{}.wav', ('', 3, 4)),
    'sheathe': [c(MED + 'Katana Sheath Fast.wav', 2.4, 0.4), c(MED + 'Katana Sheath Fast.wav', 4.7, 0.35)],
    'bowDraw': [c(MED + 'English Longbow Draw.wav', 1.4, 1.1, high=120)],
    'nock': [c(MED + 'English Longbow Nock Arrow.wav', 3.6, 0.3)],
    'loose': [c(MED + 'English Longbow Shoot.wav', at, 0.45) for at in (0.72, 2.07, 3.17)],
    'arrowHit': [c(IMP + 'Meat01.ogg', pitch=1.2, mix=(c(IMP + 'Wood.ogg', pitch=1.4), 0.6)), c(IMP + 'Meat02.ogg', pitch=1.2, mix=(c(RD + 'wood_02.ogg'), 0.5))],
    'slam': [c(IMP + 'Stone.ogg', pitch=0.55, mix=(c(RD + 'stones_03.ogg', pitch=0.7), 0.7)), c(IMP + 'Stone.ogg', pitch=0.48, mix=(c(RD + 'stones_01.ogg', pitch=0.65), 0.7))],
    # Work
    'chop': [c(K + 'chop.ogg'), c(IMP + 'Wood.ogg'), c(K + 'chop.ogg', pitch=0.9)],
    'mine': [c(IMP + 'Stone.ogg', mix=(c(IMP + 'Metal.ogg', pitch=1.2), 0.45)), c(IMP + 'Stone.ogg', pitch=1.1, mix=(c(RD + 'item_stone_04.ogg'), 0.6))],
    'pick': [c(ST + 'leaves01.ogg'), c(ST + 'leaves02.ogg'), c(ST + 'leaves01.ogg', pitch=1.15)],
    # Past the recording's own axe blow: the trunk cracking, then the crash
    'treeFall': [c('x_tree/chop-tree-fall.ogg', 0.24, high=40)],
    'hammer': [c(RD + 'wood_03.ogg'), c(RD + 'item_wood_01.ogg'), c(RD + 'wood_05.ogg')],
    'smith': [c(K + 'metalPot2.ogg', dur=0.8), c(K + 'metalPot3.ogg', dur=0.8)],
    'sew': [c(K + 'cloth1.ogg'), c(K + 'clothBelt2.ogg')],
    # Things
    'take': [c(K + 'handleSmallLeather.ogg'), c(K + 'handleSmallLeather2.ogg'), c(K + 'cloth2.ogg')],
    'coins': [c(K + 'handleCoins.ogg'), c(K + 'handleCoins2.ogg')],
    'wearMetal': [c(RSP + 'inventory/chainmail1.wav'), c(RSP + 'inventory/chainmail2.wav')],
    'wearCloth': [c(K + 'clothBelt.ogg'), c(K + 'cloth3.ogg')],
    'chest': [c(K + 'doorOpen_1.ogg')],
    'latch': [c(K + 'metalLatch.ogg')],
    'door': [c(K + 'doorClose_4.ogg', pitch=0.7, echo=True)],
    'page': each(K + 'bookFlip{}.ogg', (1, 2, 3)),
    'book': [c(K + 'bookOpen.ogg')],
    'quest': [c(K + 'bookPlace1.ogg', mix=(c(RSP + 'inventory/metal-ringing.wav', pitch=0.75, echo=True), 0.22))],
    'done': [c(RSP + 'inventory/metal-ringing.wav', pitch=0.5, echo=True, mix=(c(RSP + 'inventory/metal-ringing.wav', pitch=0.75, echo=True), 0.7))],
    'heal': [c(RSP + 'battle/spell.wav')],
    'ward': [c(RSP + 'inventory/metal-ringing.wav', pitch=p, mix=(c(IMP + 'Meat02.ogg', pitch=0.8), 0.6)) for p in (0.62, 0.7)],
    'bandage': [c(K + 'cloth4.ogg'), c(K + 'cloth1.ogg')],
    'no': [c(K + 'dropLeather.ogg', low=500)],
    # Creatures: noticing you, being hurt, attacking, dying
    'wolfHowl': [c(CR + 'howl.ogg', slow=3.0, low=2500, echo=True), c(CR + 'howl.ogg', slow=3.4, pitch=0.9, low=2500, echo=True)],
    'wolfGrowl': [c(SNARL[0], 1.6, 1.6), c(SNARL[2], 4.05, 1.5)],
    'wolfBite': [c(SNARL[3], 0.1, 0.8), c(SNARL[3], 3.4, 0.7), c(SNARL[3], 5.2, 0.75)],
    'wolfHurt': each(CR + 'barking_0{}.ogg', (1, 2)),
    'wolfDie': [c(CR + 'howl.ogg', slow=1.4, pitch=1.1, low=3000)],
    'goblinGrowl': each(RSP + 'NPC/gutteral beast/mnstr{}.wav', (5, 9, 11), pitch=1.12),
    'goblinBite': each(RSP + 'NPC/gutteral beast/mnstr{}.wav', (1, 12, 15), pitch=1.12),
    'goblinHurt': each(RSP + 'NPC/gutteral beast/mnstr{}.wav', (2, 3, 8), pitch=1.15),
    'goblinDie': [c(RSP + 'NPC/gutteral beast/mnstr14.wav', pitch=1.1)],
    'zombieGrowl': each('x_zombies/zombies/zombie-{}.wav', (16, 17, 18), pitch=0.92),
    'zombieBite': each('x_zombies/zombies/zombie-{}.wav', (4, 7, 24)),
    'zombieHurt': each('x_zombies/zombies/zombie-{}.wav', (2, 5, 6)),
    'zombieDie': [c('x_zombies/zombies/zombie-21.wav', pitch=0.85)],
    'spiderGrowl': [c(CR + 'bug_02.ogg', slow=1.6), c(CR + 'alien_05.ogg', slow=1.6)],
    'spiderBite': each(RSP + 'NPC/beetle/bite-small{}.wav', ('', 2, 3)),
    'spiderHurt': each(CR + 'bug_0{}.ogg', (1, 3)),
    'spiderDie': [c(CR + 'alien_04.ogg', pitch=0.8)],
    'ogreGrowl': [c(RSP + 'NPC/giant/giant2.wav', pitch=0.8), c(CR + 'monster_06.ogg', pitch=0.9)],
    'ogreBite': each(RSP + 'NPC/giant/giant{}.wav', (1, 4, 5), pitch=0.85),
    'ogreHurt': each(RSP + 'NPC/ogre/ogre{}.wav', (2, 3, 4), pitch=0.85),
    'ogreDie': [c(RSP + 'NPC/giant/giant2.wav', pitch=0.6, slow=1.2, echo=True)],
}

# Pieces of music play through, then rest. Loops are for what never stops.
MUSIC = {
    'outpost': 'The_Bards_Tale.mp3',
    'forest': 'forest_2_0.ogg',
    'crypt': 'x_music/tomb.mp3',
    'mine': 'dungeon002_0.ogg',
    'battle': 'battle_8.mp3',
    'cryptBattle': 'x_music/battlegrounds.mp3',
    'mineBattle': 'x_music/pursuit.wav',
    'ogre': 'Juhani%20Junkala%20-%20Epic%20Boss%20Battle%20%5BSeamlessly%20Looping%5D.wav',
}
LOOPS = {'fire': ('fire.wav', 20)}
# The rains to choose from, as recorded, and where in each to start
RAINS = {
    'rainSoft': ('x_rain2/loop1.wav', 5),
    'rainSteady': ('x_rain2/gopro.ogg', 104),
    'rainDownpour': ('x_rain2/lightheavy.mp3', 42),
    'rainRooftop': ('x_rain2/gutter.mp3', 3),
    'rainStorm': ('x_rain2/darknight.ogg', 20),
}
RAIN_SECONDS = 30


def ffmpeg(*args, stdin=None):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', *args], input=stdin, capture_output=True)
    if r.returncode:
        raise SystemExit(f'{args}: {r.stderr.decode()}')
    return r.stdout


def load(file, filters=(), channels=1):
    af = ['-af', ','.join(filters)] if filters else []
    return np.frombuffer(ffmpeg('-i', os.path.join(SRC, file), '-ac', str(channels), '-ar', str(RATE), *af, '-f', 'f32le', '-'), '<f4').copy()


def loudness(x):
    """The loudest 50 ms, which is about what a short sound is heard as."""
    n = RATE // 20
    k = np.convolve(x**2, np.ones(n) / n, 'valid') if len(x) > n else np.array([(x**2).mean()])
    return np.sqrt(k.max()) + 1e-9


def cut(s):
    f = []
    if s['at'] or s['dur']:
        f.append(f"atrim=start={s['at']}" + (f":duration={s['dur']}" if s['dur'] else ''))
    if s['pitch'] != 1:
        f.append(f"aresample={RATE},asetrate={int(RATE * s['pitch'])},aresample={RATE}")
    slow = s['slow']
    while slow > 1.001:
        f.append(f'atempo={max(0.5, 1 / slow):.4f}')
        slow /= 2
    if s['high']:
        f.append(f"highpass=f={s['high']}")
    if s['low']:
        f.append(f"lowpass=f={s['low']}")
    x = load(s['file'], f)
    # Nothing before the sound itself, so it lands when it is played, but all of its ringing out
    peak = np.abs(x).max()
    x = x[max(0, int(np.argmax(np.abs(x) > peak * 0.04)) - 60):len(x) - int(np.argmax(np.abs(x[::-1]) > peak * 0.008))]
    x = x / loudness(x)
    if s['mix']:
        y, amount = cut(s['mix'][0]), s['mix'][1]
        z = np.zeros(max(len(x), len(y)), 'f4')
        z[:len(x)] += x
        z[:len(y)] += y * amount
        x = z / loudness(z)
    if s['echo']:
        z = np.zeros(len(x) + int(RATE * 1.1), 'f4')
        z[:len(x)] += x
        for i, ms in enumerate((61, 97, 149, 211, 307, 431, 593, 787, 1013)):
            d = RATE * ms // 1000
            z[d:d + len(x)] += x * 0.36 * 0.76**i
        x = z / loudness(z)
    fade = min(len(x) // 3, int(RATE * 0.06))
    x[-fade:] *= np.linspace(1, 0, fade)
    return x


def level(x, db=-15):
    x = x * 10 ** (db / 20)
    # Rounds off the sharpest peaks rather than turning the whole sound down for them
    return np.where(np.abs(x) > 0.6, np.sign(x) * (0.6 + 0.35 * np.tanh((np.abs(x) - 0.6) / 0.35)), x)


def mp3(x, path, kbps, channels=1):
    ffmpeg('-f', 'f32le', '-ar', str(RATE), '-ac', str(channels), '-i', '-', '-map_metadata', '-1', '-b:a', f'{kbps}k', path, stdin=x.astype('<f4').tobytes())


def effects():
    jobs = [(name, s) for name, ss in EFFECTS.items() for s in ss]
    with ThreadPoolExecutor(8) as pool:
        cuts = list(pool.map(lambda j: level(cut(j[1])), jobs))
    where, parts, at = {}, [], 0
    gap = np.zeros(int(RATE * 0.12), 'f4')
    for (name, _), x in zip(jobs, cuts):
        parts += [gap, x]
        at += len(gap)
        where.setdefault(name, []).append([round(at / RATE, 3), round(len(x) / RATE, 3)])
        at += len(x)
    mp3(np.concatenate(parts + [gap]), f'{OUT}/effects.mp3', 80)
    with open(f'{ROOT}/src/client/audio/effects.json', 'w') as f:
        f.write('{\n' + ',\n'.join(f'  "{k}": {json.dumps(v)}' for k, v in where.items()) + '\n}\n')


def loop(name, file, seconds, start=0, channels=1, db=-24, kbps=64):
    """The end fades into the beginning, with some of the next round at each end for the player to loop inside of."""
    x = load(file, [f'atrim=start={start}:duration={seconds + 2}'], channels).reshape(-1, channels)
    n, f = int(RATE * seconds), RATE * 2
    t = np.linspace(0, np.pi / 2, f)[:, None]
    y = x[:n].copy()
    y[:f] = x[:f] * np.sin(t) + x[n:n + f] * np.cos(t)
    y *= 10 ** (db / 20) / np.sqrt((y**2).mean())
    pad = RATE // 4
    mp3(level(np.concatenate([y[-pad:], y, y[:pad]]), 0), f'{OUT}/{name}.mp3', kbps, channels)


def rain(name):
    file, start = RAINS[name]
    loop(name, file, RAIN_SECONDS, start, channels=2, db=-20, kbps=128)


def music(name, file):
    first = ''
    if name in ('battle', 'cryptBattle'):
        # They end on a silence, which would leave a hole each time round.
        first = 'areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,'
    elif name == 'crypt':
        # Nearly all of it is deeper than small speakers reach.
        first = 'highpass=f=45,bass=g=-14:f=130:w=0.7,'
    ffmpeg('-i', os.path.join(SRC, file), '-map', '0:a', '-map_metadata', '-1', '-af', first + 'loudnorm=I=-20:TP=-2:LRA=11', '-ar', str(RATE), '-ac', '2', '-b:a', '96k', f'{OUT}/{name}.mp3')


os.makedirs(OUT, exist_ok=True)
os.makedirs(f'{ROOT}/src/client/audio', exist_ok=True)
with ThreadPoolExecutor(8) as pool:
    jobs = [pool.submit(effects)]
    jobs += [pool.submit(loop, n, *a) for n, a in LOOPS.items()]
    jobs += [pool.submit(rain, n) for n in RAINS]
    jobs += [pool.submit(music, n, f) for n, f in MUSIC.items()]
    for j in jobs:
        j.result()
