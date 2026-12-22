#!/usr/bin/env python3
"""Kettle Cats: builds the pixel art in game/assets/pixel/ from the downloaded source packs.

Repeatable: run `python3 tools/import_pixel_art.py [SRC]` (SRC defaults to /tmp/art, laid out
as below). Every source is credited in CREDITS.md. Nothing here is scaled: pixels are copied
as they are (cuts are trimmed to their opaque box), except the cat coats, which are palette
swaps of the real LPC cat sprites, and a few tiny icons and hats drawn pixel by pixel here.

Outputs
  game/assets/pixel/atlas.png  every prop, tile, dish and icon, packed   (+ game/js/atlas.js rects)
  game/assets/pixel/cats.png   10 coats x 5 rows x 4 frames of 32x32 (rows as in the LPC sheet:
                               0 walk right + lying right, 1 up, 2 down, 3 walk left + lying left, 4 eat)
  game/assets/pixel/bird.png   3 frames x 2 rows of 32x32 (row 0 flies left, row 1 flies right)

Sources (path under SRC -> where it came from):
  oga/dl/cat_0.png                     https://opengameart.org/content/lpc-cats-and-dogs        bluecarrot16, CC-BY 3.0
  oga2/bird_1_bluejay.png              https://opengameart.org/content/lpc-birds                bluecarrot16, CC-BY 3.0
  oga/dl/x-tavern/lpc-tavern/*.png     https://opengameart.org/content/lpc-tavern               bluecarrot16 et al., CC-BY-SA 3.0
  oga/dl/x-tavern/lpc-tavern/preview/walls.png   (same zip) https://opengameart.org/content/lpc-walls  bluecarrot16 et al., CC-BY-SA 3.0
  oga/dl/x-tavern/lpc-tavern/preview/floors.png  (same zip) https://opengameart.org/content/lpc-floors  bluecarrot16 et al., CC-BY-SA 4.0
  oga/dl/x-lpchi/LPC_house_interior/interior.png https://opengameart.org/content/lpc-house-interior-and-decorations  Reemax, CC-BY-SA 3.0
  oga/dl/house_inside_1.png            https://opengameart.org/content/lpc-house-insides        Lanea Zimmerman (Sharm) et al., CC-BY-SA 3.0
  oga/dl/cottage_core.png              https://opengameart.org/content/cottage-core-bedroom-furniture-set  Pixelandbeans, CC-BY 4.0
  oga/dl/warm_eclectic.png             https://opengameart.org/content/warm-eclectic-bedroom-furniture-set Pixelandbeans, CC-BY 4.0
  oga2/teapot.png                      https://opengameart.org/content/teapot-32x32-different-sizes-and-projections  twiswist, CC0
  sc/Sprite Catalog/.../<id>.png       https://github.com/256Arts/Sprite-Catalog (artist per sprite below), CC0 / CC BY
"""
import json
import os
import sys

from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else '/tmp/art'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'game', 'assets', 'pixel')
JS = os.path.join(ROOT, 'game', 'js', 'atlas.js')

TAV = 'oga/dl/x-tavern/lpc-tavern/'
FILES = {
    'HI': 'oga/dl/house_inside_1.png',
    'IN': 'oga/dl/x-lpchi/LPC_house_interior/interior.png',
    'TC': TAV + 'tavern-cooking.png',
    'TD': TAV + 'tavern-deco.png',
    'TF': TAV + 'tavern-furniture.png',
    'WL': TAV + 'preview/walls.png',
    'FL': TAV + 'preview/floors.png',
    'CC': 'oga/dl/cottage_core.png',
    'WE': 'oga/dl/warm_eclectic.png',
    'TP': 'oga2/teapot.png',
    'CAT': 'oga/dl/cat_0.png',
}
SC = 'sc/Sprite Catalog/Assets.xcassets/Sprites/{0}.imageset/{0}.png'  # Sprite Catalog by id

# id: (source, x, y, w, h, options). Cuts are trimmed to their opaque box unless 'keep' is set
# (tiles keep their full size). 'glass' turns window glass see-through (the sky shows behind).
CUTS = {
    # ---- room shell (tiles) ----
    'wall_kitchen': ('WL', 0, 1408, 32, 32, {'keep': 1}),      # warm tan sprig wallpaper
    'wall_bakery': ('WL', 128, 1408, 32, 32, {'keep': 1}),     # cream wallpaper, rose dots
    'wall_river': ('WL', 0, 1024, 32, 32, {'keep': 1}),        # blue panels
    'wall_garden': ('WL', 256, 1600, 32, 32, {'keep': 1}),     # green sprig wallpaper
    'wainscot': ('WL', 256, 1664, 32, 32, {'keep': 1}),        # dark wood panel rail
    'wainscot_low': ('WL', 256, 1920, 32, 32, {'keep': 1}),    # dark wood planks
    'floor': ('FL', 0, 1184, 32, 32, {'keep': 1}),             # warm wide wood planks
    'window': ('WL', 768, 1408, 64, 64, {'keep': 1, 'glass': 1}),  # arched lattice window
    # ---- stations ----
    'stove': ('HI', 0, 256, 64, 128, {'clear': [(32, 256, 32, 64)]}),                    # black iron stove (tea)
    'teapot': ('TP', 64, 0, 32, 32, {}),                     # teapot on the stove
    'oven': ('TC', 238, 60, 70, 98, {'clear': [(290, 60, 20, 40)]}),                     # brick bread oven
    'ctr_stove_top': ('IN', 128, 96, 32, 32, {'keep': 1}),   # counter with burners (pancakes)
    'ctr_oven': ('IN', 128, 128, 32, 32, {'keep': 1}),
    'ctr_top': ('IN', 96, 96, 32, 32, {'keep': 1}),
    'ctr_front': ('IN', 64, 128, 32, 32, {'keep': 1}),
    'ctr_sink_top': ('IN', 64, 96, 32, 32, {'keep': 1}),
    'fire_0': ('IN', 192, 160, 32, 32, {'keep': 1}),         # oven with fire (3 frames)
    'fire_1': ('IN', 224, 160, 32, 32, {'keep': 1}),
    'fire_2': ('IN', 256, 160, 32, 32, {'keep': 1}),
    'ovenfire_0': ('TC', 96, 160, 32, 26, {}),             # log fire in the bread oven (2 frames)
    'ovenfire_1': ('TC', 128, 160, 32, 26, {}),
    # ---- furniture and decor ----
    'logs': ('TC', 228, 2, 58, 60, {}),
    'shelf_plates': ('HI', 480, 118, 32, 66, {}),
    'shelf_books': ('HI', 416, 118, 32, 66, {}),
    'lamp': ('HI', 352, 190, 32, 42, {}),
    'plant': ('HI', 224, 224, 32, 64, {}),                  # Potted Fern
    'clock_0': ('IN', 32, 320, 32, 32, {}),                 # Mantel Clock (pendulum frames)
    'clock_1': ('IN', 64, 320, 32, 32, {}),
    'clock_2': ('IN', 96, 320, 32, 32, {}),
    'candles_0': ('TD', 96, 410, 32, 38, {}),               # Honey Candle (flicker frames)
    'candles_1': ('TD', 64, 410, 32, 38, {}),
    'candles_2': ('TD', 32, 410, 32, 38, {}),
    'painting': ('WE', 126, 68, 52, 44, {}),                # Meadow Painting
    'rug': ('CC', 240, 0, 76, 64, {}),
    'hanging_plant': ('CC', 86, 0, 28, 52, {}),
    'herbs': ('TD', 0, 900, 32, 44, {}),
    'herbs2': ('TD', 128, 900, 32, 44, {}),
    'lantern': ('IN', 352, 0, 32, 32, {}),
    'plates': ('IN', 224, 64, 32, 32, {}),
    'cat_icon': ('CAT', 128, 0, 32, 32, {}),                # golden LPC cat, for the UI
    'cat_nap': ('CAT', 128 + 96, 0, 32, 32, {}),
    # ---- dishes (pop up when a dish is done) ----
    'dish_tea': ('TP', 64, 32, 32, 32, {}),
    'dish_bread': ('TD', 160, 800, 32, 32, {}),
    'dish_pancakes': ('SC:nojp3x', 0, 0, 16, 16, {}),
    'dish_croissant': ('TD', 224, 800, 32, 32, {}),
    'dish_pie': ('SC:0w0nd3', 0, 0, 16, 16, {}),
    'dish_cupcake': ('SC:c8di3f', 0, 0, 16, 16, {}),
    'dish_fish': ('TD', 288, 864, 32, 32, {}),
    'dish_dumpling': ('SC:otsp7e', 0, 0, 16, 16, {}),
    'dish_noodles': ('SC:8m2uhp', 0, 0, 16, 16, {}),
    'dish_dango': ('SC:y0e0zj', 0, 0, 16, 16, {}),
    'dish_shortcake': ('SC:7ap3z1', 0, 0, 16, 16, {}),
    'dish_mooncake': ('SC:pxroir', 0, 0, 16, 16, {}),
}

# Sprite Catalog sprites used (id: name, artist, licence) -> CREDITS.md
SC_USED = {
    'nojp3x': ('Pancakes', 'SciGho', 'CC BY'),
    '0w0nd3': ('Pie', "Alex's Assets", 'CC0'),
    'c8di3f': ('Muffin', 'SciGho', 'CC BY'),
    'otsp7e': ('Fortune Cookie', 'Pixel-Boy & AAA', 'CC0'),
    '8m2uhp': ('Noodle Bowl', 'Pixel-Boy & AAA', 'CC0'),
    'y0e0zj': ('Cookie', 'Gentile Cat Studio', 'CC0'),
    '7ap3z1': ('Cake Slice', 'bart', 'CC0'),
    'pxroir': ('Cookie', 'Henry Software', 'CC0'),
}

# ---- tiny pixel icons and hats drawn here, pixel by pixel (palette below) ----
PAL = {
    'k': (58, 40, 44, 255),     # ink
    'r': (232, 84, 104, 255),   # heart red
    'p': (255, 168, 178, 255),  # heart highlight
    'w': (255, 246, 228, 255),  # bubble white
    'a': (255, 190, 92, 255),   # amber
    'y': (255, 222, 128, 255),  # light gold
    'o': (214, 140, 56, 255),   # dark gold
    'n': (92, 64, 120, 255),    # note plum
    'l': (200, 182, 236, 255),  # lilac
    's': (222, 190, 120, 255),  # straw
    't': (176, 136, 76, 255),   # straw shade
    'b': (52, 46, 62, 255),     # top hat
    'g': (110, 100, 124, 255),  # top hat shine
    'c': (200, 70, 90, 255),    # ribbon red
    'd': (150, 44, 64, 255),    # ribbon shade
    'm': (110, 190, 160, 255),  # mint
}
ICONS = {
    'heart': ['.kk.kk.', 'kprkrrk', 'krrrrrk', 'krrrrrk', '.krrrk.', '..krk..', '...k...'],
    'note': ['..kkk', '..kak', '..k..', '..k..', 'kkk..', 'kak..', 'kkk..'],
    'zz': ['kkkk', '..k.', '.k..', 'kkkk'],
    'bang': ['.kkkkk.', 'kwwawwk', 'kwwawwk', 'kwwawwk', 'kwwwwwk', 'kwwawwk', '.kkkkk.', '..kk...', '..k....'],
    'up': ['.kkkkk.', 'kwwawwk', 'kwaaawk', 'kawawak', 'kwwawwk', 'kwwawwk', '.kkkkk.', '..kk...', '..k....'],
    'plus': ['..yyy..', '..yay..', 'yyyayyy', 'yaaaaay', 'yyyayyy', '..yay..', '..yyy..'],
    'spark': ['...y...', '...y...', '.y.a.y.', 'yyaaayy', '.y.a.y.', '...y...', '...y...'],
    'coin': ['..kkkk..', '.kyyyyk.', 'kyyaayok', 'kyayyyok', 'kyayyyok', 'kyyaayok', '.kooook.', '..kkkk..'],
    'gift': ['.c.c.', 'kckck', 'kcccc'.replace('kcccc', 'kkkkk'), 'kycyk', 'kycyk', 'kkkkk'],
    'hat_ribbon': ['kk.kk', 'kckck', 'kdkdk', '.k.k.'],
    'hat_sunhat': ['...kkkkk...', '..kssssk...', '..kccccck..', 'kksssssssk.', 'ktttttttttk', '.kkkkkkkkk.'],
    'hat_tophat': ['.kkkkk.', '.kbgbk.', '.kbgbk.', '.kcccck', 'kkbbbbk', 'kbbbbbk', '.kkkkk.'],
    'hat_crown': ['k.k.k.k', 'kykykyk', 'kyyayyk', 'kyoyoyk', '.kkkkk.'],
}

COAT_SRC = {'white': 0, 'golden': 1, 'brown': 2, 'black': 3}
# The LPC coats share one pixel layout: a 3-tone fur ramp (light, mid, dark), one outline,
# two ear/nose tones (and green eyes on the black cat). Our 10 coats swap the fur ramp.
FUR = {
    'white': [(239, 233, 231), (183, 179, 178), (130, 124, 124)],
    'golden': [(217, 183, 92), (195, 151, 83), (153, 107, 74)],
    'brown': [(143, 68, 38), (128, 53, 38), (81, 34, 30)],
    'black': [(75, 68, 76), (58, 49, 58), (48, 39, 50)],
}
COATS = [  # (coat id from data.js, source coat, new fur ramp or None)
    ('ginger', 'golden', [(238, 160, 84), (214, 124, 62), (158, 82, 52)]),
    ('cream', 'golden', [(244, 222, 178), (222, 190, 146), (172, 136, 104)]),
    ('grey', 'white', [(176, 176, 184), (144, 142, 152), (104, 100, 112)]),
    ('snow', 'white', None),
    ('cocoa', 'brown', [(132, 88, 64), (110, 70, 52), (76, 46, 40)]),
    ('rose', 'white', [(240, 186, 186), (218, 152, 158), (170, 108, 122)]),
    ('sky', 'white', [(176, 202, 230), (142, 168, 206), (102, 122, 164)]),
    ('midnight', 'black', None),
    ('lilac', 'white', [(204, 186, 226), (172, 152, 200), (128, 108, 160)]),
    ('smoke', 'black', [(126, 120, 132), (100, 94, 108), (76, 70, 84)]),
]


def src(path):
    return Image.open(os.path.join(SRC, path)).convert('RGBA')


def cut(key, x, y, w, h, opt):
    if key.startswith('SC:'):
        im = src(SC.format(key[3:]))
    else:
        im = src(FILES[key])
    im = im.crop((x, y, x + w, y + h))
    for (cx, cy, cw, ch) in opt.get('clear', []):  # wipe a neighbour that overlaps the box
        im.paste((0, 0, 0, 0), (cx - x, cy - y, cx - x + cw, cy - y + ch))
    if opt.get('glass'):
        px = im.load()
        for j in range(im.height):
            for i in range(im.width):
                r, g, b, a = px[i, j]
                if (r, g, b) == (116, 141, 164):
                    px[i, j] = (0, 0, 0, 0)
                elif (r, g, b) == (138, 170, 171):
                    px[i, j] = (226, 236, 240, 64)
    if not opt.get('keep'):
        box = im.getbbox()
        if box:
            im = im.crop(box)
    return im


def icon(rows):
    w = max(len(r) for r in rows)
    im = Image.new('RGBA', (w, len(rows)), (0, 0, 0, 0))
    for j, row in enumerate(rows):
        for i, ch in enumerate(row):
            if ch in PAL:
                im.putpixel((i, j), PAL[ch])
    return im


def pack(images):
    """Shelf packing, tallest first. Returns (sheet, rects)."""
    order = sorted(images, key=lambda k: (-images[k].height, k))
    W = 512
    x = y = row_h = 0
    rects = {}
    for k in order:
        im = images[k]
        if x + im.width > W:
            x, y, row_h = 0, y + row_h + 1, 0
        rects[k] = (x, y, im.width, im.height)
        x += im.width + 1
        row_h = max(row_h, im.height)
    sheet = Image.new('RGBA', (W, y + row_h), (0, 0, 0, 0))
    for k, (x, y, w, h) in rects.items():
        sheet.paste(images[k], (x, y))
    return sheet, rects


def build_cats():
    sheet = src('oga/dl/cat_0.png')
    out = Image.new('RGBA', (128 * len(COATS), 160), (0, 0, 0, 0))
    for n, (cid, base, ramp) in enumerate(COATS):
        b = COAT_SRC[base]
        block = sheet.crop((b * 128, 0, b * 128 + 128, 160))
        if ramp:
            swap = {FUR[base][i]: ramp[i] for i in range(3)}
            px = block.load()
            for j in range(block.height):
                for i in range(block.width):
                    r, g, bb, a = px[i, j]
                    if a and (r, g, bb) in swap:
                        px[i, j] = swap[(r, g, bb)] + (a,)
        out.paste(block, (n * 128, 0))
    return out


def build_bird():
    sheet = src('oga2/bird_1_bluejay.png')
    out = Image.new('RGBA', (96, 64), (0, 0, 0, 0))
    out.paste(sheet.crop((0, 0, 96, 32)), (0, 0))  # row 0: flies left
    out.paste(sheet.crop((0, 96, 96, 128)), (0, 32))  # row 3: flies right
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    images = {k: cut(*v) for k, v in CUTS.items()}
    for k, rows in ICONS.items():
        images[k] = icon(rows)
    sheet, rects = pack(images)
    sheet.save(os.path.join(OUT, 'atlas.png'), optimize=True)
    build_cats().save(os.path.join(OUT, 'cats.png'), optimize=True)
    build_bird().save(os.path.join(OUT, 'bird.png'), optimize=True)
    # page icon: the ginger cat's first frame, 32x32
    build_cats().crop((0, 0, 32, 32)).save(os.path.join(OUT, 'icon.png'), optimize=True)
    coats = {cid: n for n, (cid, _, _) in enumerate(COATS)}
    with open(JS, 'w') as f:
        f.write('// Generated by tools/import_pixel_art.py: do not edit by hand.\n')
        f.write('// Rects [x, y, w, h] in game/assets/pixel/atlas.png; COAT_BLOCK = coat id -> 128 px column block in cats.png.\n')
        f.write('export const ATLAS = {\n')
        for k in sorted(rects):
            f.write(f"  {json.dumps(k)}: {list(rects[k])},\n")
        f.write('};\n')
        f.write(f'export const COAT_BLOCK = {json.dumps(coats)};\n')
    print(f'atlas {sheet.size[0]}x{sheet.size[1]}, {len(rects)} sprites; cats {len(COATS)} coats; bird')


if __name__ == '__main__':
    main()
