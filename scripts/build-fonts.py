# Run: uvx --from fonttools --with brotli python scripts/build-fonts.py public/assets/fonts > fonts.css
# then paste the @font-face rules into src/styles/style.css (drop the font-display lines).
# Builds lossless WOFF2 files from the OTFs: a Latin file plus an "ext" file
# holding every other glyph the font really has, and prints the @font-face CSS.
import sys, os
from fontTools.ttLib import TTFont
from fontTools import subset

D = sys.argv[1]
LATIN = [(0x0000,0x00FF),(0x2000,0x206F),(0x20AC,0x20AC),(0x2122,0x2122),(0x2190,0x21FF)]
in_latin = lambda c: any(a<=c<=b for a,b in LATIN)

FACES = [  # file, family, weight, style
  ('Tropikal-Bold','Tropikal',700,'normal'),
  ('Tarif-ExtralightItalic','Tarif',200,'italic'),
  ('Tarif-Light','Tarif',300,'normal'),
  ('Tarif-LightItalic','Tarif',300,'italic'),
  ('Tarif-Book','Tarif',350,'normal'),
  ('Tarif-BookItalic','Tarif',350,'italic'),
  ('Tarif-Regular','Tarif',400,'normal'),
  ('Tarif-Medium','Tarif',500,'normal'),
  ('Tarif-MediumItalic','Tarif',500,'italic'),
  ('Tarif-Bold','Tarif',700,'normal'),
  ('Tarif-BoldItalic','Tarif',700,'italic'),
]

def ranges(cps):
    cps = sorted(cps); out = []; s = p = cps[0]
    for c in cps[1:]:
        if c == p+1: p = c; continue
        out.append((s,p)); s = p = c
    out.append((s,p))
    return ', '.join(f'U+{a:04X}' if a==b else f'U+{a:04X}-{b:04X}' for a,b in out)

def build(src, dst, cps):
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']   # keep kerning, ligatures, alternates
    opts.name_IDs = ['*']; opts.name_languages = ['*']
    opts.notdef_outline = True
    opts.glyph_names = False
    opts.hinting = True            # keep hinting
    f = subset.load_font(src, opts)
    s = subset.Subsetter(opts); s.populate(unicodes=cps); s.subset(f)
    subset.save_font(f, dst, opts)
    return os.path.getsize(dst)

css = []
for name, fam, w, st in FACES:
    src = f'{D}/{name}.otf'
    cmap = set(TTFont(src).getBestCmap())
    lat = sorted(c for c in cmap if in_latin(c))
    ext = sorted(c for c in cmap if not in_latin(c))
    a = build(src, f'{D}/{name}-latin.woff2', lat)
    msg = f'{name}: otf {os.path.getsize(src)//1024}K -> latin {a//1024}K'
    css.append(f"@font-face {{\n  font-family: '{fam}';\n  src: url('/assets/fonts/{name}-latin.woff2') format('woff2');\n  font-weight: {w};\n  font-style: {st};\n  font-display: swap;\n  unicode-range: {ranges(lat)};\n}}")
    if ext:
        b = build(src, f'{D}/{name}-ext.woff2', ext)
        msg += f', ext {b//1024}K'
        css.append(f"@font-face {{\n  font-family: '{fam}';\n  src: url('/assets/fonts/{name}-ext.woff2') format('woff2');\n  font-weight: {w};\n  font-style: {st};\n  font-display: swap;\n  unicode-range: {ranges(ext)};\n}}")
    print(msg, file=sys.stderr)
print('\n\n'.join(css))
