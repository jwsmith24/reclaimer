"""
Plays the fanfares for the moments that matter, written out below, with an orchestra of samples.

  python3 art/fanfares.py <FluidR3_GM.sf2> <folder>            all of them
  python3 art/fanfares.py <FluidR3_GM.sf2> <folder> questDone  only that one

Needs ffmpeg and fluidsynth. The game's are in public/audio.
"""
import os
import struct
import subprocess
import sys

TRUMPET, TROMBONE, TUBA, HORN, BRASS, STRINGS, CHOIR, TIMPANI, TAIKO, BELL = 56, 57, 58, 60, 61, 48, 52, 47, 116, 14
BASS_DRUM, SNARE, CYMBAL = 36, 38, 49
NOTES = {n: i for i, n in enumerate('C Db D Eb E F Gb G Ab A Bb B'.split())}


def pitch(n):
    return n if isinstance(n, int) else NOTES[n[:-1]] + 12 * (int(n[-1]) + 1)


def line(voice, notes, vel=100):
    """Notes one after another: 'D4 F4' together, then how many beats, then how much of that is held."""
    at, out = 0.0, []
    for names, beats, *held in notes:
        if names:
            out += [(voice, at, beats * (held[0] if held else 0.92), pitch(n), vel) for n in names.split()]
        at += beats
    return out


def hits(voice, notes):
    """(beat, note, how hard) for things that are struck."""
    return [(voice, at, 1.5, pitch(n), vel) for at, n, vel in notes]


def roll(voice, note, start, end, soft, loud, each=0.125):
    n = round((end - start) / each)
    return [(voice, start + i * each, each, pitch(note), round(soft + (loud - soft) * i / n)) for i in range(n)]


FANFARES = {
    # War drums first, and low brass coming in under them: goblins out of their camp
    'ambush': (120, [
        *hits(TAIKO, [(0, 'D2', 120), (0.5, 'D2', 80), (0.75, 'D2', 90), (1, 'D2', 122), (1.5, 'D2', 84), (1.75, 'D2', 94), (2, 'D2', 127), (2.5, 'D2', 110), (3, 'D2', 127), (3, 'G1', 127)]),
        *hits('drums', [(0, BASS_DRUM, 110), (1, BASS_DRUM, 114), (2, BASS_DRUM, 120), (3, BASS_DRUM, 127), (3, CYMBAL, 80)]),
        *line(TROMBONE, [(None, 1), ('D2 A2', 1), ('C2 G2', 1), ('D2 A2 D3', 2.8)], 118),
        *line(HORN, [(None, 2), ('G3 C4', 1), ('A3 D4', 2.8)], 116),
        *line(TUBA, [(None, 3), ('D2', 2.8)], 110),
        *line(CHOIR, [(None, 3), ('D3 A3 D4', 3)], 74),
    ]),
    # One horn a long way off, answered by the rest: a quest turned in, or finished
    'questDone': (96, [
        *line(HORN, [('D3', 0.5), ('A3', 1), ('G3', 0.25), ('A3', 0.25), ('D4', 2.6)], 108),
        *roll(TIMPANI, 'D2', 1, 2, 30, 105),
        *hits(TIMPANI, [(2, 'D2', 120)]),
        *hits(TAIKO, [(2, 'D2', 118)]),
        *hits('drums', [(2, BASS_DRUM, 110), (2, CYMBAL, 66)]),
        *line(TROMBONE, [(None, 2), ('G2 D3', 0.75), ('D2 A2 D3', 1.9)], 98),
        *line(STRINGS, [(None, 1), ('A3', 1), ('G3 B3 D4', 0.75), ('A3 D4 Gb4', 2)], 84),
    ]),
    # Two drums, and the whole brass climbing to an open fifth: the ogre is dead
    'victory': (112, [
        *hits(TAIKO, [(0, 'D2', 127), (0.75, 'D2', 90), (1, 'D2', 120), (2, 'D2', 127), (2, 'A1', 127)]),
        *hits(TIMPANI, [(0, 'D2', 115), (1, 'A2', 105), (2, 'D2', 125)]),
        *hits('drums', [(2, CYMBAL, 92), (0, BASS_DRUM, 110), (2, BASS_DRUM, 120)]),
        *line(HORN, [('D3 A3', 0.75), ('D3 A3', 0.25), ('F3 C4', 1), ('D3 A3 D4', 2.6)], 112),
        *line(TROMBONE, [('D2 A2', 1), ('F2 C3', 1), ('D2 A2 D3', 2.6)], 112),
        *line(TRUMPET, [('A4', 0.75), ('A4', 0.25), ('C5', 1), ('D5 A4', 2.6)], 96),
        *line(STRINGS, [('D3 A3', 1), ('F3 C4', 1), ('D3 A3 D4 A4', 2.8)], 80),
    ]),
    # Trumpets and a snare: quick, and the brightest of them: iron, fresh from the forge
    'built': (126, [
        *hits('drums', [(0, SNARE, 96), (0.33, SNARE, 66), (0.67, SNARE, 76), (1, SNARE, 104), (1.33, SNARE, 70), (1.67, SNARE, 82), (2, SNARE, 112), (2, CYMBAL, 90), (2, BASS_DRUM, 118)]),
        *hits(TIMPANI, [(0, 'D2', 110), (1, 'A2', 110), (2, 'D2', 124)]),
        *line(TRUMPET, [('D4 A4', 0.33), ('D4 A4', 0.33), ('D4 A4', 0.34), ('E4 B4', 0.5), ('G4 C5', 0.5), ('Gb4 A4 D5', 2.8)], 106),
        *line(HORN, [('D3 A3', 1), ('E3 B3', 0.5), ('C3 G3', 0.5), ('D3 A3 Gb3', 2.8)], 104),
        *line(TROMBONE, [('D2 A2', 1), ('C2 G2', 1), ('D2 A2 D3', 2.8)], 106),
    ]),
}
# As loud as the effects are, with the tail let go of before it gets long
BRASS_BAND = 'atrim=0:4.2,afade=t=out:st=2.6:d=1.6,loudnorm=I=-16:TP=-1.5,aresample=44100'
PPQ = 480


def varlen(n):
    out = [n & 127]
    while n := n >> 7:
        out.append(n & 127 | 128)
    return bytes(reversed(out))


def midi(tempo, notes):
    """A one-track MIDI file of (voice, beat, beats, pitch, velocity)."""
    channels, events = {'drums': 9}, [(0, 0, bytes([0xC9, 48]))]
    for voice, at, beats, note, vel in notes:
        if voice not in channels:
            ch = channels[voice] = [c for c in range(16) if c != 9][len(channels) - 1]
            events.append((0, 0, bytes([0xC0 | ch, voice])))
        ch = channels[voice]
        events.append((round(at * PPQ), 2, bytes([0x90 | ch, note, vel])))
        events.append((round((at + beats) * PPQ), 1, bytes([0x80 | ch, note, 0])))
    track, now = b'\0\xff\x51\x03' + round(6e7 / tempo).to_bytes(3, 'big'), 0
    for at, _, data in sorted(events):
        track += varlen(at - now) + data
        now = at
    track += b'\0\xff\x2f\0'
    return struct.pack('>4sIHHH', b'MThd', 6, 0, 1, PPQ) + b'MTrk' + struct.pack('>I', len(track)) + track


if __name__ == '__main__':
    font, folder, *only = sys.argv[1:]
    for name in only or FANFARES:
        base = os.path.join(folder, name)
        with open(base + '.mid', 'wb') as f:
            f.write(midi(*FANFARES[name]))
        subprocess.run(['fluidsynth', '-ni', '-q', '-g', '0.5', '-r', '44100', '-o', 'synth.reverb.room-size=0.75', '-o', 'synth.reverb.level=0.6', '-F', base + '.wav', font, base + '.mid'], check=True)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', base + '.wav', '-af', BRASS_BAND, '-ac', '2', '-b:a', '112k', base + '.mp3'], check=True)
        os.remove(base + '.mid')
        os.remove(base + '.wav')
