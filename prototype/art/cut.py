#!/usr/bin/env -S uv run --script
# /// script
# dependencies = ["fonttools"]
# ///
"""Writes cut.ttf: capitals cut from straight lines, after the name in desk/art.blood.

Run it only to change a letter. The build uses the file that is checked in.
"""
from pathlib import Path
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

UNIT = 17.5  # 40 points of height are 700 units
O = "7,0 20,0 27,7 27,33 20,40 7,40 0,33 0,7"
O_HOLE = "11.5,8 15.5,8 17.5,10 17.5,30 15.5,32 11.5,32 9.5,30 9.5,10"
A = "0,40 9,0 21,0 30,40 20.5,40 19,32 11,32 9.5,40"
SIX = "24,0 22.5,8 11.5,8 9.5,10 9.5,15 19,15 26,21 26,33 19,40 7,40 0,33 0,7 7,0"
SIX_HOLE = "9.5,23 14.5,23 16.5,25 16.5,30 14.5,32 11.5,32 9.5,30"


def turned(shape):
    return " ".join(f"{26 - float(x)},{40 - float(y)}" for x, y in (p.split(",") for p in shape.split()))


# Corners from the top left, y down. The first shape is the letter and the others are holes, or
# further strokes when their name starts with "+".
SHAPES = {
    "A": [A, "12.4,24.5 17.6,24.5 15,9"],
    "B": ["0,0 18,0 25,6 25,15 21,19.5 26.5,25 26.5,34 19.5,40 0,40", "9.5,8 14.5,8 16,9.5 16,14.5 14.5,16 9.5,16", "9.5,23.5 15.5,23.5 17,25 17,30.5 15.5,32 9.5,32"],
    "C": ["26,13 17,13 17,10 15,8 11.5,8 9.5,10 9.5,30 11.5,32 15,32 17,30 17,27 26,27 26,33 19,40 7,40 0,33 0,7 7,0 19,0 26,7"],
    "D": ["0,0 17,0 26,8 26,32 17,40 0,40", "9.5,8 13.5,8 16.5,11 16.5,29 13.5,32 9.5,32"],
    "E": ["0,0 23,0 21,8 9.5,8 9.5,15.5 19,15.5 17.5,23.5 9.5,23.5 9.5,32 21,32 23,40 0,40"],
    "F": ["0,0 23,0 21,8 9.5,8 9.5,16 19,16 17.5,24 9.5,24 9.5,40 0,40"],
    "G": ["26,12 17,12 17,10 15,8 11.5,8 9.5,10 9.5,30 11.5,32 16.5,32 16.5,25 13,25 14.5,18 26,18 26,40 7,40 0,33 0,7 7,0 19,0 26,7"],
    "H": ["0,0 9.5,0 9.5,15.5 17,15.5 17,0 26.5,0 26.5,40 17,40 17,23.5 9.5,23.5 9.5,40 0,40"],
    "I": ["0,0 9.5,0 9.5,40 0,40"],
    "J": ["11,0 20.5,0 20.5,33 13.5,40 0,40 2,32 9,32 11,30"],
    "K": ["0,0 9.5,0 9.5,15 17,0 27.5,0 18.5,18 28,40 17.5,40 12,25.5 9.5,30 9.5,40 0,40"],
    "L": ["0,0 9.5,0 9.5,31.5 21,31.5 21,40 0,40"],
    "M": ["0,0 9,0 17,18 25,0 34,0 34,40 25,40 25,18 17,33 9,18 9,40 0,40"],
    "N": ["0,0 8.5,0 18,21 18,0 27.5,0 27.5,40 19,40 9.5,19 9.5,40 0,40"],
    "O": [O, O_HOLE],
    "P": ["0,0 19,0 26,6 26,20 19,26 9.5,26 9.5,40 0,40", "9.5,8 14.5,8 16.5,10 16.5,16 14.5,18 9.5,18"],
    "Q": ["7,0 20,0 27,7 27,32 25,35 29,44 20,44 18.5,40 7,40 0,33 0,7", O_HOLE],
    "R": ["0,0 19,0 26,6 26,18 21,23 27,40 17,40 12,25 9.5,25 9.5,40 0,40", "9.5,8 14.5,8 16.5,10 16.5,15.5 14.5,17.5 9.5,17.5"],
    "S": ["26,12.5 17,12.5 17,10 15,8 11.5,8 9.5,10 9.5,13 12,15.5 20,16.5 26.5,22 26.5,33 19.5,40 7,40 0,33 0,27 9.3,27 9.3,30 11.5,32 15,32 17,30 17,26.5 15,24.5 7,23.5 0,18 0,7 7,0 19,0 26,7"],
    "T": ["0,0 26,0 26,8.5 17.8,8.5 17.8,40 8.2,40 8.2,8.5 0,8.5"],
    "U": ["0,0 9.5,0 9.5,30 11.5,32 15.5,32 17.5,30 17.5,0 27,0 27,33 20,40 7,40 0,33"],
    "V": ["0,0 10,0 15,28 20,0 30,0 20,40 10,40"],
    "W": ["0,0 9.5,0 12.5,25 17,6 23,6 27.5,25 30.5,0 40,0 33,40 24.5,40 20,21 15.5,40 7,40"],
    "X": ["0,0 10.5,0 14.5,11 18.5,0 29,0 20.5,19.5 29.5,40 19,40 14.5,28.5 10,40 -0.5,40 8.5,19.5"],
    "Y": ["0,0 10,0 14.5,14 19,0 29,0 19.3,24 19.3,40 9.8,40 9.8,24"],
    "Z": ["1,0 25,0 25,8 11.5,32 25.5,32 24,40 0,40 0,32 13.5,8 1,8"],
    "0": [O, O_HOLE],
    "1": ["5,0 14,0 14,40 4.5,40 4.5,11 0,13 0,5"],
    "2": ["0,13 0,7 7,0 19,0 26,7 26,15 11.5,32 26,32 24.5,40 0,40 0,32 16.5,13 16.5,10 14.5,8 11.5,8 9.5,10 9.5,13"],
    "3": ["0,0 25,0 25,7 18,16 26,22 26,33 19,40 0,40 2,32 14.5,32 16.5,30 16.5,25 14.5,23 6,23 6,16 13,8 0,8"],
    "4": ["12,0 21.5,0 21.5,22 26,22 26,30 21.5,30 21.5,40 12,40 12,30 0,30 0,23", "12,22 12,12 7.5,22"],
    "5": ["0,0 24,0 22.5,8 9.5,8 9.5,14 19,14 26,20 26,33 19,40 0,40 2,32 14.5,32 16.5,30 16.5,24 14.5,22 0,22"],
    "6": [SIX, SIX_HOLE],
    "7": ["0,0 25,0 25,8 14,40 4,40 14.5,8 0,8"],
    "8": ["7,0 19,0 25.5,6 25.5,15 22,19.5 26,24 26,33 19,40 7,40 0,33 0,24 4,19.5 0.5,15 0.5,6", "11.5,7.5 14.5,7.5 16.5,9.5 16.5,14 14.5,16 11.5,16 9.5,14 9.5,9.5", "11.5,23 14.5,23 16.5,25 16.5,30.5 14.5,32.5 11.5,32.5 9.5,30.5 9.5,25"],
    "9": [turned(SIX), turned(SIX_HOLE)],
    "-": ["0,16 14,16 13,23.5 0,23.5"],
    ".": ["0,31 9,31 9,40 0,40"],
    ",": ["0,31 9,31 9,40 4,47 0,47 3,40 0,40"],
    "'": ["0,0 8,0 6,12 2,12"],
    "!": ["0,0 9.5,0 8,26 1.5,26", "+0,31 9.5,31 9.5,40 0,40"],
    ":": ["0,10 9,10 9,19 0,19", "+0,31 9,31 9,40 0,40"],
    "/": ["14,-3 22,-3 8,43 0,43"],
}
NAMES = {"-": "hyphen", ".": "period", ",": "comma", "'": "quotesingle", "!": "exclam", ":": "colon", "/": "slash",
         **dict(zip("0123456789", "zero one two three four five six seven eight nine".split()))}


def corners(shape):
    return [(round(float(x) * UNIT), round((40 - float(y)) * UNIT)) for x, y in (p.split(",") for p in shape.split())]


def area(points):
    return sum(x * v - u * y for (x, y), (u, v) in zip(points, points[1:] + points[:1]))


glyphs = {".notdef": TTGlyphPen(None).glyph(), "space": TTGlyphPen(None).glyph()}
widths = {".notdef": (500, 0), "space": (260, 0)}
codes = {32: "space", 160: "space"}
for letter, shapes in SHAPES.items():
    pen, widest = TTGlyphPen(None), 0
    for i, shape in enumerate(shapes):
        solid = i == 0 or shape.startswith("+")
        points = corners(shape.lstrip("+"))
        # Solids turn clockwise and holes the other way.
        if (area(points) < 0) != solid:
            points.reverse()
        pen.moveTo(points[0])
        for point in points[1:]:
            pen.lineTo(point)
        pen.closePath()
        widest = max(widest, *(x for x, _ in points))
    name = NAMES.get(letter, letter)
    glyphs[name], widths[name] = pen.glyph(), (widest + 62, 0)
    codes[ord(letter)] = name
    codes[ord(letter.lower())] = name

font = FontBuilder(1000, isTTF=True)
font.setupGlyphOrder(list(glyphs))
font.setupCharacterMap(codes)
font.setupGlyf(glyphs)
font.setupHorizontalMetrics({n: (w, font.font["glyf"][n].xMin if hasattr(font.font["glyf"][n], "xMin") else 0) for n, (w, _) in widths.items()})
font.setupHorizontalHeader(ascent=800, descent=-150)
font.setupNameTable({"familyName": "Altar Cut", "styleName": "Regular"})
font.setupOS2(sTypoAscender=800, sTypoDescender=-150, usWinAscent=800, usWinDescent=150, sCapHeight=700, sxHeight=700)
font.setupPost()
font.font["head"].created = font.font["head"].modified = 0
font.font.recalcTimestamp = False
font.save(Path(__file__).with_name("cut.ttf"))
