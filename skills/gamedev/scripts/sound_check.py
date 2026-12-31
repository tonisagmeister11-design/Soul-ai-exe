#!/usr/bin/env python3
"""Measure game sounds, and test whether the main one survives a phone speaker.

    python sound_check.py hit.wav forest.ogg
    python sound_check.py hit.wav forest.ogg wind.ogg --phone --gain 0 -12 -9

Prints for each file: true peak, clipping, loudness, silence before the sound,
cut ends and left/right balance. With --phone the FIRST file is the main sound
and the others play at the same moment; --gain gives the volumes the game uses,
in dB and in the same order. Exit code 1 when the phone test fails.

Needs numpy, and ffmpeg for anything but 16, 24 or 32 bit WAV. The phone is a
rough model (mono, nothing much below 400 Hz): real phones differ, so a person
still has to listen on one.
"""
import argparse
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

PHONE_HZ = 400   # small speakers fall off quickly below this
PHONE_LOSS = 10  # dB a single sound may lose on the phone before it counts as gone


def read_wav(path):
    with wave.open(str(path)) as w:
        width, channels, rate = w.getsampwidth(), w.getnchannels(), w.getframerate()
        raw = w.readframes(w.getnframes())
    if width == 1:
        raise wave.Error("8 bit")
    b = np.frombuffer(raw, np.uint8).reshape(-1, width)
    full = np.zeros((len(b), 4), np.uint8)
    full[:, 4 - width:] = b
    return full.view("<i4").reshape(-1, channels) / 2**31, rate


def read(path):
    """Samples as (frames, channels) between -1 and 1, and the sample rate."""
    try:
        return read_wav(path)
    except (wave.Error, EOFError):
        pass
    if not shutil.which("ffmpeg"):
        sys.exit(f"{path}: needs ffmpeg to read this format, or save it as 16 bit WAV")
    with tempfile.TemporaryDirectory() as folder:
        out = Path(folder) / "sound.wav"
        done = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:a:0", "-c:a", "pcm_s16le", str(out)], capture_output=True)
        if done.returncode:
            sys.exit(f"{path}: ffmpeg cannot read it\n{done.stderr.decode(errors='replace').strip()}")
        return read_wav(out)


def db(x):
    return 20 * np.log10(max(float(x), 1e-9))


def shape(x, rate, curve):
    """Filter by a gain per frequency. The padding keeps the end from wrapping onto the start."""
    n = len(x) + rate // 2
    gain = curve(np.fft.rfftfreq(n, 1 / rate))
    return np.fft.irfft(np.fft.rfft(x, n, axis=0) * gain[:, None], n, axis=0)[:len(x)]


def ear(f):
    """K weighting of ITU-R BS.1770: a high-pass near 38 Hz and a shelf of +4 dB above about 1.7 kHz."""
    s = 1j * f / 38.135
    high = np.abs(s * s / (s * s + s / 0.5003 + 1))
    s, v = 1j * f / 1681.97, 10 ** (3.99984 / 20)
    return high * np.abs((v * s * s + v**0.49967 * s / 0.70718 + 1) / (s * s + s / 0.70718 + 1))


def phone(f):
    r = (f / PHONE_HZ) ** 4
    return r / np.sqrt(1 + r * r)


def loudest(x, rate):
    """Loudness of the loudest 0.4 s in LUFS; shorter sounds are filled up with silence.
    A mono sound counts as played on both sides, as in a game."""
    x = x.repeat(2, axis=1) if x.shape[1] == 1 else x
    size = int(0.4 * rate)
    power = (shape(x, rate, ear) ** 2).sum(axis=1)
    total = np.cumsum(np.concatenate([[0], power, np.zeros(max(0, size - len(power)))]))
    return -0.691 + 10 * np.log10(max((total[size:] - total[:-size]).max() / size, 1e-12))


def true_peak(x, rate):
    """Peak between the samples, by four times oversampling in blocks."""
    top, block, edge = np.abs(x).max(), 1 << 16, 256
    for i in range(0, len(x), block):
        part = x[max(0, i - edge):i + block + edge]
        up = np.fft.irfft(np.fft.rfft(np.pad(part, ((edge, edge), (0, 0))), axis=0), 4 * (len(part) + 2 * edge), axis=0) * 4
        top = max(top, np.abs(up[4 * edge:-4 * edge]).max())
    return top


def report(path, x, rate):
    level = np.abs(x).max(axis=1)
    top = level.max()
    if top < 1e-5:
        print(f"{path.name}: silent")
        return
    flat = level >= 0.999
    clipped = int((flat[1:] & flat[:-1]).sum())
    start = int(np.argmax(level > top / 100))
    notes = []
    if clipped:
        notes.append(f"CLIPPED in {clipped} places")
    for name, value in (("start", level[0]), ("end", level[-1])):
        if value > max(top / 50, 0.002):
            notes.append(f"cut at the {name}, may click unless it is a loop: fade 3-10 ms")
    side = ""
    if x.shape[1] == 2:
        left, right = np.sqrt((x**2).mean(axis=0))
        side = f", left/right {db(left) - db(right):+.1f} dB"
    print(f"{path.name}: {len(x) / rate:.2f} s, true peak {db(true_peak(x, rate)):.1f} dBTP, loudest part {loudest(x, rate):.1f} LUFS, "
          f"{1000 * start / rate:.0f} ms before the sound{side}" + "".join(f"\n    {n}" for n in notes))


def phone_test(paths, sounds, gains):
    """The loudest part of each sound, on headphones and on the phone. True when the first one still leads."""
    print(f"\nPhone test, nothing much below {PHONE_HZ} Hz")
    small = []
    for path, (x, rate), gain in zip(paths, sounds, gains, strict=True):
        mono = x.mean(axis=1, keepdims=True)
        full, cut = loudest(x, rate) + gain, loudest(shape(mono, rate, phone), rate) + gain
        small.append((cut, full))
        print(f"  {path.name}: {full:.1f} -> {cut:.1f} LUFS")
    main, before = small[0]
    if len(small) == 1:
        loss = before - main
        good = loss <= PHONE_LOSS
        print(f"  {'PASS' if good else 'FAIL'}: {paths[0].name} loses {loss:.1f} dB on the phone" + ("" if good else ", it is mostly bass"))
        return good
    rival = max(range(1, len(small)), key=lambda i: small[i][0])
    good = main > small[rival][0]
    if not good and before <= max(full for _, full in small[1:]):
        print("  already not the loudest before the phone: set the volumes first")
    print(f"  {'PASS' if good else 'FAIL'}: {paths[0].name} is {abs(main - small[rival][0]):.1f} dB {'louder' if good else 'quieter'} than {paths[rival].name}")
    return good


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+", type=Path)
    ap.add_argument("--phone", action="store_true", help="phone test; the first file is the main sound")
    ap.add_argument("--gain", nargs="+", type=float, help="volume of each file in the game, in dB")
    args = ap.parse_args()
    gains = args.gain or [0.0] * len(args.files)
    if len(gains) != len(args.files):
        ap.error("--gain needs one number for each file")
    for path in args.files:
        if not path.is_file():
            ap.error(f"no such file: {path}")
    sounds = [read(p) for p in args.files]
    for path, (x, rate) in zip(args.files, sounds, strict=True):
        if not len(x):
            sys.exit(f"{path}: no sound in it")
        report(path, x, rate)
    if args.phone and not phone_test(args.files, sounds, gains):
        sys.exit(1)


if __name__ == "__main__":
    main()
