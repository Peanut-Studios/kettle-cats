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
  oga3/lpc-upholstery/upholstery-recolors.png  https://opengameart.org/content/lpc-upholstery            bluecarrot16 et al., CC-BY 3.0 (multi-licensed)
  oga3/decoration_medieval/*.png       https://opengameart.org/content/lpc-medieval-village-decorations  bluecarrot16 et al., CC-BY-SA 3.0
  oga3/lpc-flowers-plants-fungi-wood/plants.png https://opengameart.org/content/lpc-flowers-plants-fungi-wood  bluecarrot16 et al., CC-BY-SA 3.0
  oga3/lpc-fruit-trees/fruit-trees.png https://opengameart.org/content/lpc-fruit-trees          bluecarrot16, Joshua Taylor, cynicmusic, CC-BY-SA 3.0
  oga3/lpc-terrains/terrain-v7.png     https://opengameart.org/content/lpc-terrains             bluecarrot16 et al., CC-BY-SA 3.0
  oga3/LPC_city_outside/city_outside.png https://opengameart.org/content/lpc-city-outside       Reemax, CC-BY-SA 3.0
  oga3/lpc-tailor/tailor.png           https://opengameart.org/content/lpc-tailor               bluecarrot16, CC-BY 3.0 (multi-licensed)
  oga3/cute-food/food_sprites.png      https://opengameart.org/content/cute-food-sprites        cwendeku, CC0
  oga3/food16/<name>.png               https://opengameart.org/content/16x16-food               ARoachIFoundOnMyPillow, CC0
  oga/dl/x-cats/Cats/Cat Stuff/Bell.png https://opengameart.org/content/cats-pixel-art          peony, CC-BY 4.0 (16x16 stored at 10x; shrunk back)
  oga3/rod/fishing_rod.png             https://opengameart.org/content/fishing-pole-in-calciumtrices-style  soreCactus, CC-BY 3.0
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
    # phase 2 (rooms 2-4, dishes, decor)
    'UR': 'oga3/lpc-upholstery/upholstery-recolors.png',
    'MV': 'oga3/decoration_medieval/decorations-medieval.png',
    'FM': 'oga3/decoration_medieval/fence_medieval.png',
    'PL': 'oga3/lpc-flowers-plants-fungi-wood/plants.png',
    'FT': 'oga3/lpc-fruit-trees/fruit-trees.png',
    'TE': 'oga3/lpc-terrains/terrain-v7.png',
    'CO': 'oga3/LPC_city_outside/city_outside.png',
    'TL': 'oga3/lpc-tailor/tailor.png',
    'CFS': 'oga3/cute-food/food_sprites.png',
    'ROD': 'oga3/rod/fishing_rod.png',
}
F16 = 'oga3/food16/{0}.png'  # "16x16 Food" by ARoachIFoundOnMyPillow, by file name
PEONY = 'oga/dl/x-cats/Cats/Cat Stuff/{0}.png'  # "Cats - Pixel Art" by peony: 16x16 drawn at 10x
# the wood of the timber shop window (walls.png): every other pixel in its box is glass
TIMBER = [(157, 102, 57), (97, 48, 37), (143, 80, 48), (170, 133, 80), (174, 118, 75), (67, 38, 36)]
SC = 'sc/Sprite Catalog/Assets.xcassets/Sprites/{0}.imageset/{0}.png'  # Sprite Catalog by id

# id: (source, x, y, w, h, options). Cuts are trimmed to their opaque box unless 'keep' is set
# (tiles keep their full size). 'glass' turns window glass see-through (the sky shows behind).
CUTS = {
    # ---- room shell (tiles) ----
    'wall_kitchen': ('WL', 0, 1408, 32, 32, {'keep': 1}),      # warm tan sprig wallpaper
    'wall_bakery': ('WL', 128, 1408, 32, 32, {'keep': 1}),     # cream wallpaper, rose dots
    'wainscot': ('WL', 256, 1664, 32, 32, {'keep': 1}),        # dark wood panel rail
    'floor': ('FL', 0, 1184, 32, 32, {'keep': 1}),             # warm wide wood planks
    'window': ('WL', 768, 1408, 64, 64, {'keep': 1, 'glass': 1}),  # arched lattice window
    # ---- stations ----
    'stove': ('HI', 0, 256, 64, 128, {'clear': [(32, 256, 32, 64)]}),                    # black iron stove (tea)
    'teapot': ('TP', 64, 0, 32, 32, {}),                     # teapot on the stove
    'oven': ('TC', 238, 60, 70, 98, {'clear': [(290, 60, 20, 40)]}),                     # brick bread oven
    'ctr_stove_top': ('IN', 128, 96, 32, 32, {'keep': 1}),   # counter with burners (pancakes)
    'ctr_oven': ('IN', 128, 128, 32, 32, {'keep': 1}),
    'ctr_front': ('IN', 64, 128, 32, 32, {'keep': 1}),
    'ctr_sink_top': ('IN', 64, 96, 32, 32, {'keep': 1}),
    'fire_0': ('IN', 192, 160, 32, 32, {'keep': 1}),         # oven with fire (3 frames)
    'fire_1': ('IN', 224, 160, 32, 32, {'keep': 1}),
    'fire_2': ('IN', 256, 160, 32, 32, {'keep': 1}),
    'ovenfire_0': ('TC', 96, 160, 32, 26, {}),             # log fire in the bread oven (2 frames)
    'ovenfire_1': ('TC', 128, 160, 32, 26, {}),
    # ---- furniture and decor ----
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
    'hanging_plant': ('CC', 86, 0, 21, 52, {}),
    'herbs': ('TD', 0, 900, 32, 44, {}),
    'herbs2': ('TD', 128, 900, 32, 44, {}),
    'lantern': ('IN', 352, 0, 32, 32, {}),
    'cat_icon': ('CAT', 128, 0, 32, 32, {}),                # golden LPC cat, for the UI
    # ---- dishes (pop up when a dish is done) ----
    'dish_tea': ('TP', 64, 32, 32, 32, {}),
    'dish_bread': ('TD', 160, 800, 32, 32, {}),
    'dish_pancakes': ('SC:nojp3x', 0, 0, 16, 16, {}),
    'dish_croissant': ('TD', 224, 800, 32, 32, {}),
    'dish_pie': ('F16:pie_cherry_whole', 0, 0, 16, 16, {}),
    'dish_cupcake': ('CFS', 32, 32, 16, 16, {}),
    'dish_fish': ('TD', 288, 864, 32, 32, {}),
    'dish_dumpling': ('SC:92uira', 0, 0, 32, 32, {}),
    'dish_noodles': ('SC:8m2uhp', 0, 0, 16, 16, {}),
    'dish_dango': ('F16:dango', 0, 0, 16, 16, {}),
    'dish_shortcake': ('SC:x5kamo', 0, 0, 32, 32, {}),
    'dish_mooncake': ('F16:moon_cake', 0, 0, 16, 16, {}),
    # ---- phase 2: Bakery Window ----
    'floor_bakery': ('FL', 384, 1184, 32, 32, {'keep': 1}),   # warm parquet
    'shopwin': ('WL', 640, 1408, 128, 96, {'keep': 1, 'frame': TIMBER}),  # timber shop window
    'valance': ('UR', 0, 480, 96, 32, {}),                    # rose swag over the window
    'curtain_l': ('UR', 224, 480, 32, 96, {}),
    'curtain_r': ('UR', 192, 480, 32, 96, {}),
    'tier': ('MV', 288, 968, 64, 56, {}),                     # two-tier market rack (croissants)
    'counter_dark': ('HI', 96, 0, 96, 64, {}),                # shop counter (cupcakes)
    'pietable': ('TF', 192, 192, 96, 64, {}),                 # long table (pies cool on it)
    'logs_small': ('TC', 128, 16, 34, 50, {}),                # kitchen: firewood by the stove
    'streetlamp': ('CO', 672, 320, 32, 96, {}),
    'trough': ('MV', 416, 608, 96, 32, {}),
    'flowers_r': ('PL', 96, 160, 32, 32, {}),
    'flowers_y': ('PL', 32, 160, 32, 32, {}),
    'couch': ('UR', 192, 640, 64, 32, {}),                    # Reading Couch
    'books': ('WE', 80, 0, 48, 64, {}),                       # Recipe Books (bookcase)
    'bell': ('PEONY:Bell', 0, 0, 160, 160, {'div': 10}),      # Counter Bell
    # ---- Riverside Deck ----
    'deck': ('FL', 224, 1152, 32, 32, {'keep': 1}),          # weathered deck planks
    'water': ('TE', 192, 1920, 32, 32, {'keep': 1}),
    'grass': ('TE', 288, 1856, 32, 32, {'keep': 1}),
    'grass_fl': ('TE', 608, 1824, 32, 32, {'keep': 1}),
    'fence': ('FM', 0, 0, 96, 32, {}),                        # deck rail
    'boat': ('CO', 544, 512, 96, 40, {}),
    'reeds': ('PL', 32, 416, 64, 64, {}),
    'lilies': ('PL', 0, 480, 96, 32, {}),
    'tree_round': ('PL', 320, 960, 64, 64, {}),
    'shrub_a': ('PL', 418, 870, 28, 22, {}),                  # low shrubs and a slim tree for the far bank
    'shrub_b': ('PL', 448, 866, 32, 26, {}),
    'shrub_c': ('PL', 480, 864, 32, 28, {}),
    'tree_slim': ('PL', 390, 830, 22, 50, {}),
    'hedge': ('PL', 448, 896, 64, 32, {}),
    'bush': ('PL', 448, 832, 64, 32, {}),
    'grill_0': ('TC', 128, 192, 32, 32, {}),                  # fire on an iron grill (2 frames)
    'grill_1': ('TC', 160, 192, 32, 32, {}),
    'firepit': ('MV', 416, 416, 32, 32, {}),
    'stockpot_0': ('TC', 0, 320, 32, 32, {}),                 # steaming pot (3 frames)
    'stockpot_1': ('TC', 32, 320, 32, 32, {}),
    'stockpot_2': ('TC', 64, 320, 32, 32, {}),
    'brickring_0': ('TC', 64, 480, 64, 32, {}),               # brick fire ring (2 frames)
    'brickring_1': ('TC', 128, 480, 64, 32, {}),
    'pot_big': ('TC', 64, 416, 64, 62, {}),                   # big pot (sits on a brick fire ring)
    'fishing': ('ROD', 0, 0, 64, 64, {}),                     # Fishing Rod
    'basket': ('SC:xlf4f5', 0, 0, 32, 32, {}),                # Picnic Basket
    'mushroom': ('PL', 64, 736, 32, 32, {}),                  # Toadstool Stool
    'sunflowers': ('PL', 128, 160, 32, 32, {}),
    'sunflower_big': ('PL', 128, 192, 32, 32, {}),
    # ---- Moon Garden ----
    'blossom': ('FT', 288, 528, 96, 128, {}),                 # Cherry Blossom (tree)
    'icon_blossom': ('FT', 288, 528, 96, 46, {}),             # ... its crown, for the Decor sheet
    'pinkbush': ('PL', 64, 256, 64, 32, {}),
    'petals': ('PL', 64, 192, 64, 32, {}),
    'stonewall': ('FM', 192, 192, 96, 32, {}),
    'rope': ('FM', 384, 0, 96, 40, {}),
    'paper_lantern_s': ('SC:j4b7u3', 0, 0, 16, 16, {}),
    'icon_lantern': ('SC:j4b7u3', 0, 0, 16, 16, {}),    # ... alone, for the Decor sheet
    'signpost': ('MV', 352, 0, 32, 64, {}),
    'round_table': ('TF', 320, 192, 64, 64, {}),
    'stonestove': ('TC', 330, 70, 80, 70, {}),                 # squat stone oven (Mooncake Oven)
    'yarn_basket': ('TL', 32, 384, 32, 32, {}),
    'yarn_balls': ('TL', 0, 416, 32, 32, {}),
    'teddy': ('SC:0yvqu8', 0, 0, 32, 32, {}),                 # Old Teddy
    'stone_a': ('TE', 0, 1696, 32, 32, {}),
    'stone_b': ('TE', 32, 1696, 32, 32, {}),
}

# Sprite Catalog sprites used (id: name, artist, licence) -> CREDITS.md
SC_USED = {
    'nojp3x': ('Pancakes', 'SciGho', 'CC BY'),
    '8m2uhp': ('Noodle Bowl', 'Pixel-Boy & AAA', 'CC0'),
    '92uira': ('Dumplings 2', 'Ghostpixxells', 'CC0'),
    'x5kamo': ('Cake', 'Ghostpixxells', 'CC0'),
    'xlf4f5': ('Basket', 'Matt Firth (cheekyinkling)', 'CC BY'),
    'j4b7u3': ('Lantern', 'Franuka', 'CC BY'),
    '0yvqu8': ('Teady Bear', 'Caz Wolf', 'CC BY'),
}

# Pieces put together from the cuts above (id: [(cut, x, y), ...], drawn in order).
COMPOSE = {
    'tulip': [('trough', 0, 18), ('flowers_r', 6, 2), ('flowers_y', 30, 1), ('flowers_r', 52, 3)],   # Window Tulips
    'sunflower': [('trough', 0, 34), ('sunflower_big', 8, 4), ('sunflowers', 26, 14), ('sunflower_big', 46, 2)],  # Sunflowers
    'paper_lantern': [('signpost', 0, 0), ('paper_lantern_s', 13, 14)],  # Paper Lantern on a post
    'yarn': [('yarn_balls', 22, 12), ('yarn_basket', 0, 0)],  # Yarn Basket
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
    elif key.startswith('F16:'):
        im = src(F16.format(key[4:]))
    elif key.startswith('PEONY:'):
        im = src(PEONY.format(key[6:]))
    else:
        im = src(FILES[key])
    im = im.crop((x, y, x + w, y + h))
    for (cx, cy, cw, ch) in opt.get('clear', []):  # wipe a neighbour that overlaps the box
        im.paste((0, 0, 0, 0), (cx - x, cy - y, cx - x + cw, cy - y + ch))
    if opt.get('div'):  # art stored blown up (each pixel a d x d block): back to its pixels
        d = opt['div']
        im = im.resize((im.width // d, im.height // d), Image.NEAREST)
    if opt.get('frame'):  # keep only the frame's colours: the rest of the box is glass
        keep = set(opt['frame'])
        px = im.load()
        for j in range(im.height):
            for i in range(im.width):
                if px[i, j][:3] not in keep:
                    px[i, j] = (0, 0, 0, 0)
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
    for k, parts in COMPOSE.items():
        w = max(x + images[c].width for c, x, y in parts)
        h = max(y + images[c].height for c, x, y in parts)
        im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
        for c, x, y in parts:
            im.alpha_composite(images[c], (x, y))
        images[k] = im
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
