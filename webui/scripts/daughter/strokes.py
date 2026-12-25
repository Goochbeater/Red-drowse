"""Cut the stroke data of the characters Daughter knows down to lines along the middle of each stroke, in the order they are written
(src/hosted/daughter/data/strokes.json).

    python -I scripts/daughter/strokes.py <hanzi-writer-data>

The folder is npm's hanzi-writer-data 2.0.1, unpacked: Make Me a Hanzi's strokes, which come from Arphic's PL KaitiM GB and PL UKai, under
the Arphic Public License (public-hosted/LICENSE-Arphic.txt). That license asks for a note of what was changed, which is the file's first
entry.
Strokes are parted by spaces. Each point is two characters of ALPHABET, across and down, in 63rds of the em.
"""

import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).parents[2] / "src/hosted/daughter"
ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
NOTE = (
    "Make Me a Hanzi's stroke data, by way of hanzi-writer-data 2.0.1, under the Arphic Public License (/LICENSE-Arphic.txt). "
    "Changed for Drowse on December 25, 2026: cut to 376 characters, and each stroke reduced to a few points along its middle."
)
# How far a point may lie from the line that does without it, of 1024 to the em.
SLACK = 9


def thin(line):
    """The fewest points that keep to a line (Douglas and Peucker)."""
    if len(line) < 3:
        return line
    (ax, ay), (bx, by) = line[0], line[-1]
    long = math.hypot(bx - ax, by - ay) or 1
    off = [abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / long for x, y in line]
    far = max(range(1, len(line) - 1), key=off.__getitem__)
    return thin(line[: far + 1])[:-1] + thin(line[far:]) if off[far] > SLACK else [line[0], line[-1]]


def coded(value):
    return ALPHABET[max(0, min(63, round(value / 1024 * 63)))]


def main(folder):
    vocabulary = re.search(r'const VOCABULARY = "(.*?)";', (HERE / "mind/letters.ts").read_text(encoding="utf-8")).group(1)
    out = {"": NOTE}
    for letter in vocabulary:
        if not "\u4e00" <= letter <= "\u9fff":
            continue
        medians = json.loads((folder / f"{letter}.json").read_text(encoding="utf-8"))["medians"]
        # (The data has y upward from the baseline, which stands 124 above the foot of the em.)
        out[letter] = " ".join("".join(coded(x) + coded(900 - y) for x, y in thin(line)) for line in medians)
    (HERE / "data/strokes.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(out) - 1, "characters,", sum(len(lines.split()) for letter, lines in out.items() if letter), "strokes")


main(Path(sys.argv[1]))
