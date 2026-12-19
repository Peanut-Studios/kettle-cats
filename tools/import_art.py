# Copies the picked Fluent Emoji 3D sprites (MIT, Microsoft) into game/assets/sprites.
# Usage: python3 tools/import_art.py <path to a clone of microsoft/fluentui-emoji>
# Clone it small: git clone --filter=blob:none --no-checkout --depth 1 https://github.com/microsoft/fluentui-emoji
#   then: git sparse-checkout set --no-cone '/assets/*/3D/*' && git checkout
import os, sys
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else '/tmp/art/fluent'
OUT = 'game/assets/sprites'
BIG = {'cat', 'cat_black'}  # kept at 256 px, the rest at 160 px
PICKS = {
    # cats and faces
    'cat': 'Cat', 'cat_black': 'Black cat', 'face': 'Cat face', 'face_grin': 'Grinning cat',
    'face_love': 'Smiling cat with heart-eyes', 'face_kiss': 'Kissing cat', 'paws': 'Paw prints',
    # dishes (one per station)
    'tea': 'Teapot', 'bread': 'Bread', 'pancakes': 'Pancakes', 'croissant': 'Croissant', 'pie': 'Pie',
    'cupcake': 'Cupcake', 'fish': 'Fish', 'dumpling': 'Dumpling', 'noodles': 'Steaming bowl',
    'dango': 'Dango', 'shortcake': 'Shortcake', 'mooncake': 'Moon cake', 'teacup': 'Teacup without handle',
    # decor
    'plant': 'Potted plant', 'clock': 'Mantelpiece clock', 'candle': 'Candle', 'picture': 'Framed picture',
    'couch': 'Couch and lamp', 'books': 'Books', 'tulip': 'Tulip', 'bell': 'Bellhop bell',
    'fishing': 'Fishing pole', 'basket': 'Basket', 'mushroom': 'Mushroom', 'sunflower': 'Sunflower',
    'teddy': 'Teddy bear', 'yarn': 'Yarn', 'blossom': 'Cherry blossom', 'lantern': 'Red paper lantern',
    # hats
    'ribbon': 'Ribbon', 'sunhat': 'Womans hat', 'tophat': 'Top hat', 'crown': 'Crown',
    # interface and effects
    'coin': 'Coin', 'heart': 'Red heart', 'sparkles': 'Sparkles', 'gift': 'Wrapped gift', 'bird': 'Bird',
    'star': 'Star', 'moon': 'Crescent moon', 'rain': 'Cloud with rain', 'sun': 'Sun behind cloud',
    'gear': 'Gear', 'speaker': 'Speaker high volume', 'mute': 'Muted speaker',
    'floppy': 'Floppy disk',
}

os.makedirs(OUT, exist_ok=True)
for sid, name in PICKS.items():
    folder = os.path.join(SRC, 'assets', name, '3D')
    png = [f for f in os.listdir(folder) if f.endswith('.png')][0]
    im = Image.open(os.path.join(folder, png)).convert('RGBA')
    size = 256 if sid in BIG else 160
    im = im.resize((size, size), Image.LANCZOS)
    im.save(os.path.join(OUT, sid + '.png'), optimize=True)
    print(sid, '<-', name)
