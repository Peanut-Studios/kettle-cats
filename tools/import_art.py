# Copies the picked Fluent Emoji 3D sprites (MIT, Microsoft) into game/assets/sprites.
# Usage: python3 tools/import_art.py <path to a clone of microsoft/fluentui-emoji>
# Clone it small: git clone --filter=blob:none --no-checkout --depth 1 https://github.com/microsoft/fluentui-emoji
#   then: git sparse-checkout set --no-cone '/assets/*/3D/*' && git checkout
import os, sys
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else '/tmp/art/fluent'
OUT = 'game/assets/sprites'
# Phase 1 of the pixel restyle: only the decor icons of rooms 2-4 are still Fluent pictures
# (the Decor sheet shows them); everything in the scene is pixel art (tools/import_pixel_art.py).
PICKS = {
    'couch': 'Couch and lamp', 'books': 'Books', 'tulip': 'Tulip', 'bell': 'Bellhop bell',
    'fishing': 'Fishing pole', 'basket': 'Basket', 'mushroom': 'Mushroom', 'sunflower': 'Sunflower',
    'teddy': 'Teddy bear', 'yarn': 'Yarn', 'blossom': 'Cherry blossom',
}

os.makedirs(OUT, exist_ok=True)
for sid, name in PICKS.items():
    folder = os.path.join(SRC, 'assets', name, '3D')
    png = [f for f in os.listdir(folder) if f.endswith('.png')][0]
    im = Image.open(os.path.join(folder, png)).convert('RGBA')
    im = im.resize((160, 160), Image.LANCZOS)
    im.save(os.path.join(OUT, sid + '.png'), optimize=True)
    print(sid, '<-', name)
