"""Build the checked-in marker atlas when icon artwork or categories change (requires Pillow)."""
import hashlib
import json
import math
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / 'docs'
META = SITE / 'data' / 'icon-atlas.json'
ATLAS = SITE / 'data' / 'icon-atlas.webp'


def inputs():
    names = sorted({c['icon'] for c in json.loads((SITE/'data/map.json').read_bytes())['cats']})
    config = (SITE/'data/blip-config.json').read_bytes()
    defs = json.loads(config)['icons']
    files = set()
    for name in names:
        d = defs.get(name, {})
        files.add(d.get('sprite', name))
        if d.get('background'):
            files.add(d['background'])
    digest = hashlib.sha256(config + json.dumps(names).encode())
    for name in sorted(files):
        digest.update(name.encode() + (SITE/'icons'/f'{name}.png').read_bytes())
    return names, json.loads(config), digest.hexdigest()


def generate():
    from PIL import Image, ImageColor
    names, cfg, digest = inputs()
    cell = 96
    cols = math.ceil(math.sqrt(len(names)))
    atlas = Image.new('RGBA', (cols * cell, math.ceil(len(names)/cols) * cell))
    regions = {}
    def layer(name, color=None):
        picture = Image.open(SITE/'icons'/f'{name}.png').convert('RGBA')
        if color:
            r,g,b = ImageColor.getrgb(cfg['colors'].get(color,color))
            picture.putdata([(round(r*t/765),round(g*t/765),round(b*t/765),a)
                             for x,y,z,a in picture.getdata() for t in [x+y+z]])
        return picture
    for i,name in enumerate(names):
        d = cfg['icons'].get(name)
        if d:
            bg = d.get('background')
            size = round(cell * d.get('scale', cfg['backgroundScale'] if bg else 1))
            picture = Image.new('RGBA', (cell,cell)); offset = (cell-size)//2
            for key,color in [(bg,d.get('backgroundColor')), (d['sprite'],d.get('foregroundColor',cfg['foregroundColor'] if bg else None))]:
                if key:
                    picture.alpha_composite(layer(key,color).resize((size,size),Image.Resampling.BILINEAR), (offset,offset))
        else:
            picture = layer(name)
        x,y = i%cols*cell,i//cols*cell
        assert max(picture.size) <= cell
        atlas.paste(picture,(x,y)); regions[name] = [x,y,*picture.size]
    atlas.save(ATLAS, lossless=True, method=6)
    META.write_text(json.dumps(dict(source=digest,sha256=hashlib.sha256(ATLAS.read_bytes()).hexdigest(),regions=regions),separators=(',',':'))+'\n')


def validate():
    names,_,digest = inputs()
    meta = json.loads(META.read_bytes())
    if meta['source'] != digest or set(meta['regions']) != set(names) or meta['sha256'] != hashlib.sha256(ATLAS.read_bytes()).hexdigest():
        raise ValueError('图标图集已过期，请安装 Pillow 并运行 python3 tools/icon_atlas.py')

if __name__ == '__main__':
    generate()
