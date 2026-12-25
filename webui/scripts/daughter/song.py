"""Cut the Song face for devices that have none of their own (iPhones), or only SimSun, which comes in one weight (Windows),
down to the characters Daughter's page shows (src/hosted/daughter/data/song.woff2).

    python -I scripts/daughter/song.py <NotoSerifTC[wght].ttf>

The face is Noto Serif TC, from github.com/google/fonts (ofl/notoseriftc), under the SIL Open Font License
(public-hosted/LICENSE-Noto-Serif-TC.txt). Run this again when the page comes to show a new character: ../daughter.test.mjs
says which.
Needs fonttools and brotli.
"""

import json
import re
import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = Path(__file__).parents[2] / "src/hosted/daughter"
OUT = HERE / "data/song.woff2"
CHINESE = re.compile(r"[\u3001-\u303f\u3400-\u9fff\uff01-\uffe6]")
# The page is made for Songti, the Mac's, whose bold and black are lighter than Noto's and which stands lower on its line. So
# what is asked for as 400 to 900 is Noto's 400 to 670 (700 is its 560), as dark to within a hundredth.
BLACK = 670
LOWER = 55

shown = set()
for path in HERE.rglob("*"):
    # (script.ts lists the simplified forms that someone may type. None is shown.)
    if path.suffix in {".json", ".svelte", ".ts"} and path.name != "script.ts":
        shown |= set(CHINESE.findall(path.read_text()))

font = TTFont(sys.argv[1])
if lacking := sorted(char for char in shown if ord(char) not in font.getBestCmap()):
    sys.exit(f"the face has no {''.join(lacking)}")

options = Options(layout_features=["vert", "vrt2"], name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14], hinting=False)
cutter = Subsetter(options)
cutter.populate(text="".join(shown))
cutter.subset(font)
instantiateVariableFont(font, {"wght": (400, 400, BLACK)}, inplace=True)
font["fvar"].axes[0].maxValue = 900
glyf = font["glyf"]
for name in font.getGlyphOrder():
    glyph = glyf[name]
    if glyph.numberOfContours > 0:
        glyph.coordinates.translate((0, -LOWER))
        glyph.recalcBounds(glyf)
for number in (1, 4):
    font["name"].setName("Daughter Song", number, 3, 1, 0x409)
font.flavor = "woff2"
font.save(OUT)
(HERE / "data/song-characters.txt").write_text("".join(sorted(shown)))
print(f"{len(shown)} characters, {OUT.stat().st_size / 1000:.0f} kB")
