# Rebuilds every picture of the README: python scripts/readme/build.py [--loops]
#   SVGs are drawn here (text becomes paths: an SVG shown as an image may not load fonts). With --loops the animated
#   WebP are made again from the 3D frames and the captures of the film project (folder given by AIRLOCK_FILM).
# Dev only: needs python with fonttools + brotli; ffmpeg for --loops.
import math, os, subprocess, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'docs', 'readme')
os.makedirs(OUT, exist_ok=True)
FS = os.path.join(ROOT, 'node_modules', '@fontsource-variable')
_fonts = {}
def font(fam, w):
    if (fam, w) not in _fonts:
        f = instantiateVariableFont(TTFont(os.path.join(FS, fam, 'files', f'{fam}-latin-wght-normal.woff2')), {'wght': w})
        _fonts[(fam, w)] = (f, f.getBestCmap(), f.getGlyphSet(), f['hmtx'], f['head'].unitsPerEm)
    return _fonts[(fam, w)]

class Svg:
    def __init__(self, w, h, title, css=''):
        self.w, self.h, self.title, self.css = w, h, title, css
        self.defs, self.body, self.glyphs = [], [], {}
    def add(self, *s): self.body.extend(s); return self
    def glyph(self, fam, w, ch):
        k = (fam, w, ch)
        if k not in self.glyphs:
            f, cmap, gs, hm, upm = font(fam, w); name = cmap.get(ord(ch), '.notdef'); p = SVGPathPen(gs, ntos=lambda v: f'{v:.0f}')
            gs[name].draw(TransformPen(p, (1, 0, 0, -1, 0, 0))); gid = f'g{len(self.glyphs)}'
            self.glyphs[k] = (gid, p.getCommands(), hm[name][0])
        return self.glyphs[k]
    def width(self, s, size, w=400, fam='geist', track=0): return sum(self.glyph(fam, w, c)[2] for c in s) / font(fam, w)[4] * size + track * size * max(0, len(s) - 1)
    def text(self, x, y, s, size, fill='#e9eef6', w=400, fam='geist', a='start', track=None, cls='', attr=''):
        track = (-.02 if fam == 'geist' else 0) if track is None else track
        W = self.width(s, size, w, fam, track); x -= W * {'start': 0, 'middle': .5, 'end': 1}[a]; upm = font(fam, w)[4]; k = size / upm
        out, cx = [], 0
        for c in s:
            gid, d, adv = self.glyph(fam, w, c)
            if d: out.append(f'<use href="#{gid}" x="{cx:.0f}"/>')
            cx += adv + track * upm
        return f'<g transform="translate({x:.2f} {y:.2f}) scale({k:.5f})" fill="{fill}"{f" class={chr(34)}{cls}{chr(34)}" if cls else ""} {attr}>{"".join(out)}</g>'
    def wrap(self, s, size, width, w=400, fam='geist'):
        lines, cur = [], ''
        for word in s.split():
            t = (cur + ' ' + word).strip()
            if self.width(t, size, w, fam, -.02 if fam == 'geist' else 0) > width and cur: lines.append(cur); cur = word
            else: cur = t
        return lines + [cur]
    def para(self, x, y, s, size, width, lh=1.4, **k):
        ls = self.wrap(s, size, width, k.get('w', 400), k.get('fam', 'geist'))
        return ''.join(self.text(x, y + i * size * lh, l, size, **k) for i, l in enumerate(ls)), len(ls)
    def save(self, name):
        g = ''.join(f'<path id="{i}" d="{d}"/>' for i, d, _ in self.glyphs.values())
        reduced = '@media (prefers-reduced-motion:reduce){*{animation:none!important}.ro{opacity:1!important}.rh{opacity:0!important}}'
        s = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}" height="{self.h}" role="img"><title>{self.title}</title><style>{self.css}{reduced}</style><defs>{"".join(self.defs)}{g}</defs>{"".join(self.body)}</svg>'
        open(os.path.join(OUT, name), 'w', encoding='utf8', newline='\n').write(s)
        print(f'{name:26s}{len(s) // 1024:5d} KB')

DARK = dict(bg='none', ink='#e9eef6', mute='#8b95a5', line='#2a313b', top='#1b2027', left='#12161b', right='#0c0f13', top2='#232b37', left2='#161d28', right2='#0f151e', accent='#4d8dff', amber='#ffb454', cold='#cfdcf5', floor='#0f1318', floor2='#101a2b')
LIGHT = dict(bg='none', ink='#11161d', mute='#5b6675', line='#c9d1dc', top='#ffffff', left='#e6eaf0', right='#d6dce5', top2='#f2f6ff', left2='#d9e4fb', right2='#c4d5f6', accent='#2563d9', amber='#c27803', cold='#3b5f9e', floor='#f4f6f9', floor2='#e8f0ff')
C30, S30 = math.cos(math.pi / 6), .5
def iso(x, y, z=0): return ((x - y) * C30, (x + y) * S30 - z)
def poly(pts, fill, stroke='none', sw=1, extra=''): return f'<polygon points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round" {extra}/>'
def cube(x, y, z, w, d, h, t, r, l, line, sw=1):
    A = iso(x, y, z + h); B = iso(x + w, y, z + h); Cc = iso(x + w, y + d, z + h); D = iso(x, y + d, z + h); b = iso(x + w, y, z); c = iso(x + w, y + d, z); dd = iso(x, y + d, z)
    return poly([A, B, Cc, D], t, line, sw) + poly([B, b, c, Cc], r, line, sw) + poly([D, Cc, c, dd], l, line, sw)
def slab(s, x, y, label, real, t, size=15, w=None):
    W = w or s.width(label, size, 600, track=-.02) + 28
    c = ('#2a1a02', t['amber'], '#ffd9a0') if real else ('#0f1620', t['cold'], '#f2f6ff')
    return f'<rect x="{x - W / 2:.1f}" y="{y - 16}" width="{W:.1f}" height="32" rx="8" fill="{c[0]}" stroke="{c[1]}" stroke-width="1.5"/>' + s.text(x, y + size * .36, label, size, c[2], 600, a='middle')

# ---------- lockup ----------
def lockup(t, name):
    css = '.d{stroke-dasharray:1;stroke-dashoffset:1;animation:d 1.2s .15s cubic-bezier(.2,.7,.1,1) forwards}.d2{animation-delay:.6s}@keyframes d{to{stroke-dashoffset:0}}.f{opacity:0;animation:f .7s ease-out forwards}@keyframes f{to{opacity:1}}@media (prefers-reduced-motion:reduce){.d{stroke-dashoffset:0}.f{opacity:1}}'
    s = Svg(900, 170, 'Airlock. Use any AI. Keep every secret.', css)
    s.add(f'<g transform="translate(251 22) scale(2.6)" fill="none" stroke="{t["ink"]}" stroke-width="3.2" stroke-linejoin="round"><rect class="d" pathLength="1" x="2.1" y="2.1" width="27.8" height="27.8" rx="6.5"/><path class="d d2" pathLength="1" d="M10.5 24V15.5a5.5 5.5 0 0 1 11 0V24"/></g><circle class="f" style="animation-delay:1.1s" cx="292.6" cy="70.1" r="5.5" fill="{t["ink"]}"/>')
    s.add(f'<g class="f" style="animation-delay:.5s">{s.text(359, 96, "Airlock", 92, t["ink"], 600, track=-.05)}</g>')
    s.add(f'<g class="f" style="animation-delay:.9s">{s.text(450, 152, "Use any AI. Keep every secret.", 28, t["mute"], 500, a="middle")}</g>')
    s.save(name)

# ---------- pipeline ----------
STEPS = [('Inspect', 'find it', 1), ('Seal', 'swap for twins', 1), ('Gate', 'double lock', 1), ('Reason', 'Gemini, cloud', 0), ('Restore', 'twins to real', 1), ('Check', 'the answer', 1), ('Receipt', 'what left', 1)]
def pipeline(t, name):
    dur = 14
    pos = []
    s0 = Svg(1, 1, '')
    X = [0, 150, 300, 450, 600, 750, 900]
    def station(i): return iso(X[i], 0 if STEPS[i][2] else -150, 0 if STEPS[i][2] else 120)
    ox, oy = 250, 300
    # the value travels on a straight isometric rail; up to the cloud floor and back
    path = [(X[0] - 110, 0, 0)] + [(X[i], 0, 0) for i in range(3)] + [(X[3], -150, 120)] + [(X[i], 0, 0) for i in (4, 5, 6)] + [(X[6] + 110, 0, 0)]
    P = [(lambda q: (q[0] + ox, q[1] + oy - 42))(iso(*p)) for p in path]
    stops = []
    n = len(P) - 1
    def kf(nm, show):
        out = []
        for i, (x, y) in enumerate(P):
            a = i / n * 100
            out.append(f'{a:.2f}%{{transform:translate({x:.1f}px,{y:.1f}px)}}')
            if 0 < i < n: out.append(f'{min(100, a + 4.5):.2f}%{{transform:translate({x:.1f}px,{y:.1f}px)}}')
        return f'@keyframes {nm}{{{"".join(out)}}}'
    css = kf('go', 0) + f'.v{{animation:go {dur}s cubic-bezier(.5,0,.2,1) infinite}}.w{{animation:w {dur}s linear infinite}}.c{{opacity:0;animation:c {dur}s linear infinite}}'
    a, b = 2 / n * 100 + 2.2, 5 / n * 100 + 2.2
    css += f'@keyframes w{{0%{{opacity:0}}2%{{opacity:1}}{a:.1f}%{{opacity:1}}{a + 1:.1f}%{{opacity:0}}{b:.1f}%{{opacity:0}}{b + 1:.1f}%{{opacity:1}}98%{{opacity:1}}100%{{opacity:0}}}}@keyframes c{{0%{{opacity:0}}{a:.1f}%{{opacity:0}}{a + 1:.1f}%{{opacity:1}}{b:.1f}%{{opacity:1}}{b + 1:.1f}%{{opacity:0}}100%{{opacity:0}}}}'
    for i in range(7):
        at = (i + 1) / n * 100
        css += f'.g{i}{{animation:p{i} {dur}s linear infinite}}@keyframes p{i}{{0%{{opacity:.28}}{max(0, at - 2):.1f}%{{opacity:.28}}{at:.1f}%{{opacity:1}}{at + 5:.1f}%{{opacity:1}}{min(100, at + 9):.1f}%{{opacity:.28}}100%{{opacity:.28}}}}'
    css += f'.r{{stroke-dasharray:5 9;animation:r 1.4s linear infinite}}@keyframes r{{to{{stroke-dashoffset:-14}}}}'
    W, H = 1260, 930
    s = Svg(W, H, 'Seven steps. Inspect, seal and gate run on the device; reason runs in the cloud on sealed text only; restore, check and receipt run on the device.', css)
    g = [f'<g transform="translate({ox} {oy})">']
    def floor(x0, y0, x1, y1, z, fill, stroke): return poly([iso(x0, y0, z), iso(x1, y0, z), iso(x1, y1, z), iso(x0, y1, z)], fill, stroke, 1.4)
    g.append(floor(X[0] - 130, -75, X[6] + 130, 75, -12, t['floor2'], t['accent']))
    g.append(floor(X[3] - 85, -225, X[3] + 85, -80, 108, t['floor'], t['mute']))
    rail = [iso(*p) for p in path]
    g.append(f'<polyline class="r" points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in rail)}" fill="none" stroke="{t["accent"]}" stroke-width="2.4" stroke-linecap="round"/>')
    order = sorted(range(7), key=lambda i: (0 if i == 3 else 1, i))
    for i in order:
        nm, sub, dev = STEPS[i]; x, y, z = X[i], (0 if dev else -150), (0 if dev else 120)
        k = ('top2', 'left2', 'right2') if dev else ('top', 'left', 'right')
        g.append(cube(x - 42, y - 42, z - 10, 84, 84, 18, t[k[0]], t[k[2]], t[k[1]], t['line'], 1.2))
        cx, cy = iso(x, y, z + 8)
        g.append(f'<g class="g{i}"><ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="36" ry="20.8" fill="none" stroke="{t["accent"] if dev else t["ink"]}" stroke-width="3"/><ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="26" ry="15" fill="none" stroke="{t["accent"] if dev else t["ink"]}" stroke-width="1"/></g>')
        tx, ty = iso(x, y + 62, z)
        if i == 3:
            tx, ty = iso(x + 100, y, z); g.append(s.text(tx + 16, ty - 16, f'{i + 1}  {nm}', 22, t['ink'], 600) + s.text(tx + 16, ty + 8, sub, 16.5, t['mute'], 400)); continue
        g.append(s.text(tx - 4, ty + 34, f'{i + 1}  {nm}', 22, t['ink'], 600, a='end') + s.text(tx - 4, ty + 58, sub, 16.5, t['mute'], 400, a='end'))
    g.append('</g>')
    s.add(*g)
    s.add(f'<g class="v" style="transform:translate({P[0][0]:.1f}px,{P[0][1]:.1f}px)"><g class="w ro">{slab(s, 0, 0, "Salma Ouazzani", True, t, 16)}</g><g class="c rh">{slab(s, 0, 0, "Nadia Mernissi", False, t, 16)}</g></g>')
    s.add(s.text(40, 70, 'One value, seven steps', 34, t['ink'], 600), s.text(40, 108, 'Warm is real. Cold is its twin.', 20, t['mute'], 400))
    s.add(s.text(40, 850, 'DEVICE', 18, t['accent'], 500, 'geist-mono', track=.06), s.text(40, 878, 'six steps, raw text allowed', 18, t['mute']))
    s.add(s.text(W - 40, 130, 'CLOUD', 18, t['ink'], 500, 'geist-mono', a='end', track=.06), s.text(W - 40, 158, 'one step, sealed text only', 18, t['mute'], a='end'))
    s.save(name)

# ---------- architecture ----------
def arch(t, name):
    W, H = 1260, 880
    css = '.f{stroke-dasharray:4 10;animation:f 1.6s linear infinite}@keyframes f{to{stroke-dashoffset:-14}}.b{animation:b 6s ease-in-out infinite}@keyframes b{50%{transform:translateY(-6px)}}.b2{animation-delay:-2s}.b3{animation-delay:-4s}'
    s = Svg(W, H, 'Architecture. On the device: document readers, detection (rules, names, decoding, Gemini Nano), vault, gate, secure store. models.ts is the only door to a model. In the cloud: Firebase AI Logic with App Check, then Gemini, which sees sealed text only.', css)
    ox, oy = 466, 170
    g = [f'<g transform="translate({ox} {oy})">']
    def floor(x0, y0, x1, y1, z, fill, stroke): return poly([iso(x0, y0, z), iso(x1, y0, z), iso(x1, y1, z), iso(x0, y1, z)], fill, stroke, 1.4)
    g.append(floor(-40, -40, 560, 480, 0, t['floor2'], t['accent']))
    g.append(floor(640, -40, 860, 480, 0, t['floor'], t['mute']))
    # trust boundary: a wall
    for k in range(13):
        y = -40 + k * 43.3
        a, b = iso(600, y, 0), iso(600, y, 120)
        g.append(f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}" stroke="{t["accent"]}" stroke-width="2" opacity=".75"/>')
    wl = [iso(600, -40, 120), iso(600, 480, 120), iso(600, 480, 0), iso(600, -40, 0)]
    mods = [  # x, y, w, d, h, title, lines, cls, right/left label
        (0, 0, 150, 130, 46, 'docs readers', 'PDF, Office, mail, OCR', 'b'), (0, 190, 150, 130, 46, 'detect', 'rules, names, decode, Nano', 'b b2'), (210, 190, 130, 130, 46, 'vault', 'twins, restore', 'b b3'),
        (400, 190, 130, 130, 46, 'gate', 'two locks', 'b'), (210, 360, 130, 100, 34, 'secureStore', 'AES-GCM keys', 'b b2'), (400, 360, 130, 100, 34, 'answerCheck', 'receipts', 'b b3'), (400, 0, 130, 130, 60, 'models.ts', 'the only door', 'b b2'),
        (680, 40, 140, 140, 46, 'AI Logic', '+ App Check', 'b'), (680, 270, 140, 140, 70, 'Gemini', 'sealed text only', 'b b3'),
    ]
    def flow(pts, col):
        q = [iso(*p) for p in pts]; return f'<polyline class="f" points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in q)}" fill="none" stroke="{col}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
    g.append(flow([(-40, 255, 4), (75, 255, 4)], t['amber'])); g.append(flow([(75, 130, 4), (75, 190, 4)], t['amber'])); g.append(flow([(150, 255, 4), (210, 255, 4)], t['amber']))
    g.append(flow([(340, 255, 4), (400, 255, 4)], t['cold'])); g.append(flow([(465, 190, 4), (465, 130, 4)], t['cold'])); g.append(flow([(530, 65, 4), (680, 100, 4)], t['cold'])); g.append(flow([(750, 180, 4), (750, 270, 4)], t['cold']))
    g.append(flow([(680, 340, 4), (575, 340, 4), (575, 410, 4), (530, 410, 4)], t['cold'])); g.append(flow([(400, 410, 4), (370, 410, 4), (370, 300, 4), (340, 300, 4)], t['cold'])); g.append(flow([(275, 320, 4), (275, 360, 4)], t['mute']))
    for (x, y, w, d, h, ti, li, cl) in sorted(mods, key=lambda m: m[0] + m[1]):
        dev = x < 600; hot = ti == 'models.ts'
        k = ('top2', 'left2', 'right2') if dev else ('top', 'left', 'right')
        c = cube(x, y, 0, w, d, h, t[k[0]], t[k[2]], t[k[1]], t['accent'] if hot else t['line'], 2 if hot else 1.2)
        cx, cy = iso(x + w / 2, y + d / 2, h)
        lab = s.text(cx, cy + 1, ti, 19, t['ink'], 600, a='middle') + s.text(cx, cy + 22, li, 14, t['mute'], 400, a='middle')
        g.append(f'<g class="{cl}">{c}{lab}</g>')
    g.append(poly(wl, t['accent'], t['accent'], 1.6, 'fill-opacity=".07" stroke-opacity=".8"'))
    q = iso(600, -40, 120); g.append(s.text(q[0] - 6, q[1] - 14, 'trust boundary', 18, t['accent'], 500, 'geist-mono', a='middle'))
    g.append('</g>'); s.add(*g)
    s.add(s.text(40, 62, 'Where things run', 34, t['ink'], 600), s.text(40, 98, 'Orange: real values. Pale: sealed text. Nothing orange crosses the wall.', 19, t['mute']))
    s.add(s.text(40, 820, 'YOUR DEVICE', 18, t['accent'], 500, 'geist-mono', track=.06), s.text(W - 40, 820, 'CLOUD', 18, t['ink'], 500, 'geist-mono', a='end', track=.06))
    s.save(name)

# ---------- glass cards ----------
def glass(s, w, h, i=0, uid='c'):
    s.defs.append(f'<linearGradient id="{uid}bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1b2129"/><stop offset=".55" stop-color="#0d1014"/><stop offset="1" stop-color="#0a0c0f"/></linearGradient><linearGradient id="{uid}ray" x1="0" y1="0" x2="1" y2=".35"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#bcd3ff" stop-opacity=".16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="{uid}ed" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6c7c95"/><stop offset=".4" stop-color="#2a313b"/><stop offset="1" stop-color="#1a1f26"/></linearGradient><clipPath id="{uid}cp"><rect x="2" y="2" width="{w - 4}" height="{h - 4}" rx="20"/></clipPath>')
    s.css += f'.{uid}ray{{animation:{uid}ray 9s {i * 1.1:.1f}s ease-in-out infinite}}@keyframes {uid}ray{{0%,55%{{transform:translateX(-{w}px)}}100%{{transform:translateX({w * 1.2:.0f}px)}}}}'
    s.add(f'<rect x="2" y="2" width="{w - 4}" height="{h - 4}" rx="20" fill="url(#{uid}bg)" stroke="url(#{uid}ed)" stroke-width="1.6"/><g clip-path="url(#{uid}cp)"><rect class="{uid}ray" x="0" y="-40" width="{w * .55:.0f}" height="{h + 80}" fill="url(#{uid}ray)" transform="skewX(-18)"/></g>')
def icon(kind):
    a, o = '#4d8dff', '#ffb454'
    return {
        'kinds': f'<g fill="none" stroke="{a}" stroke-width="2.4">' + ''.join(f'<rect x="{(i % 5) * 15}" y="{(i // 5) * 15}" width="10" height="10" rx="2.5" {"fill=%s%s%s stroke=%s%s%s" % (chr(34), o, chr(34), chr(34), o, chr(34)) if i in (2, 6, 13) else ""}/>' for i in range(15)) + '</g>',
        'eye': f'<g fill="none" stroke="{a}" stroke-width="2.6" stroke-linecap="round"><path d="M0 22 Q35 -14 70 22 Q35 58 0 22Z"/><circle cx="35" cy="22" r="10"/></g><rect x="50" y="36" width="26" height="11" rx="2" fill="{o}"/>',
        'code': f'<g fill="none" stroke="{a}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4 L2 24 L20 44 M54 4 L72 24 L54 44"/></g><path d="M44 0 L30 48" stroke="{o}" stroke-width="2.6" stroke-linecap="round"/>',
        'lock': f'<g fill="none" stroke="{a}" stroke-width="2.6"><circle cx="24" cy="24" r="22"/><circle cx="50" cy="24" r="22"/></g><g stroke="{o}" stroke-width="2.4" stroke-linecap="round"><path d="M24 14 V34 M50 14 V34"/></g>',
        'nano': f'<g fill="none" stroke="{a}" stroke-width="2.6"><rect x="10" y="6" width="50" height="38" rx="9"/><path d="M22 -2 V6 M35 -2 V6 M48 -2 V6 M22 44 V52 M35 44 V52 M48 44 V52"/></g><circle cx="35" cy="25" r="7" fill="none" stroke="{o}" stroke-width="2.6" stroke-dasharray="4 3"/>',
        'receipt': f'<g fill="none" stroke="{a}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M8 0 H60 V50 L51 43 L42 50 L34 43 L25 50 L17 43 L8 50Z"/><path d="M19 13 H49 M19 23 H49"/></g><path d="M19 33 H36" stroke="{o}" stroke-width="2.6" stroke-linecap="round"/>',
    }[kind]
CARDS = [('kinds', '15 kinds of data', 'Names, IBANs, cards, IDs, phones, emails, addresses, health, secrets, company terms. Six country packs.'),
         ('eye', 'Reads what you see', 'PDF, Office, scans, mail. Text under a black box, white on white or in a hidden column stays behind.'),
         ('code', 'Undresses disguises', 'Base64, hex, entities, look-alike letters, invisible characters. 30 tested; 22 read at first, none now.'),
         ('lock', 'Double lock', 'No real value may remain, then every rule reads the sealed text again. A doubt is shown to you.'),
         ('nano', 'Works without Nano', 'Gemini Nano sees further. Without it, rules protect alone. Detection never falls back to the cloud.'),
         ('receipt', 'Receipts', 'SHA-256 of what left, chained and signed by a key that stays in your browser.')]
def cards():
    for i, (k, ti, tx) in enumerate(CARDS):
        s = Svg(560, 232, f'{ti}. {tx}'); glass(s, 560, 232, i)
        s.css += '.o{animation:o 7s ease-in-out infinite}@keyframes o{50%{transform:translateY(-4px)}}'
        s.add(f'<g transform="translate(36 40)"><g class="o">{icon(k)}</g></g>', s.text(134, 72, ti, 29, '#f2f5fa', 600))
        p, _ = s.para(36, 134, tx, 20.5, 488, 1.42, fill='#a9b3c1'); s.add(p); s.save(f'card-{k}.svg')

PROOF = [('52 / 53', 'attacks stopped, rules alone', 'Our own attack lab. The one miss is published.', 'attacks'), ('80.3 to 94.4 %', 'private values found, rules then + Nano', '355 of 376, held-out sample of 180 documents, one laptop, one Chrome. Varies run to run.', 'nano'), ('81.8 %', 'found by the rules alone', '2,843 held-out documents from 5 public sets. Before this work: 47.6 %. Real Wikipedia names: 64.9 %.', 'rules')]
def proof():
    for i, (n, h, c, k) in enumerate(PROOF):
        s = Svg(560, 250, f'{n}: {h}. {c}'); glass(s, 560, 250, i, 'p')
        s.defs.append('<linearGradient id="met" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f7fb"/><stop offset=".5" stop-color="#9aa7b8"/><stop offset="1" stop-color="#5d6a7c"/></linearGradient>')
        s.add(s.text(34, 92, n, 60, 'url(#met)', 600, track=-.05), s.text(36, 136, h, 22, '#e9eef6', 500))
        p, _ = s.para(36, 174, c, 18, 488, 1.4, fill='#97a2b1'); s.add(p); s.save(f'proof-{k}.svg')

# ---------- before / after ----------
def before_after():
    W, H = 1150, 300; css = ''
    s = Svg(W, H, 'Before: Write to Salma Ouazzani, IBAN MA64 0115 1900 0001 2050 0053 4921. Diagnosis: asthma. After: Write to Nadia Mernissi, IBAN MA00 6024 9195 9437 9984 6500 3740. Diagnosis: lower back pain.')
    glass(s, W, H, 0, 'b'); s.css += '.a1{animation:a1 8s ease-in-out infinite}.a2{opacity:0;animation:a2 8s ease-in-out infinite}@keyframes a1{0%,38%{opacity:1}46%,88%{opacity:0}96%,100%{opacity:1}}@keyframes a2{0%,40%{opacity:0}48%,86%{opacity:1}94%,100%{opacity:0}}'
    t = DARK; x, y = 52, 150; size = 30
    def run(vals, real, cls):
        out, cx = [], x
        for txt, v in vals:
            for part in ([txt] if v else [txt]):
                w = s.width(part, size, 600 if v else 400, track=-.02)
                if v:
                    c = ('#2a1a02', t['amber'], '#ffd9a0') if real else ('#0f1620', t['cold'], '#f2f6ff')
                    out.append(f'<rect x="{cx - 9:.1f}" y="{run.y - 33}" width="{w + 18:.1f}" height="46" rx="9" fill="{c[0]}" stroke="{c[1]}" stroke-width="1.6"/>' + s.text(cx, run.y, part, size, c[2], 600)); cx += w + 17
                else: out.append(s.text(cx, run.y, part, size, '#e9eef6', 400)); cx += w + 14
        return ''.join(out)
    run.y = 132
    A1 = run([('Write to', 0), ('Salma Ouazzani', 1), (', IBAN', 0), ('MA64 0115 1900 0001 2050 0053 4921', 1)], True, ''); B1 = run([('Write to', 0), ('Nadia Mernissi', 1), (', IBAN', 0), ('MA00 6024 9195 9437 9984 6500 3740', 1)], False, '')
    run.y = 204
    A2 = run([('Diagnosis:', 0), ('asthma', 1), ('Ask her to come on Monday.', 0)], True, ''); B2 = run([('Diagnosis:', 0), ('lower back pain', 1), ('Ask her to come on Monday.', 0)], False, '')
    s.add(f'<g class="a1 ro">{A1}{A2}{s.text(52, 66, "WHAT YOU WRITE", 18, t["amber"], 500, "geist-mono", track=.06)}</g><g class="a2 rh">{B1}{B2}{s.text(52, 66, "WHAT LEAVES", 18, t["cold"], 500, "geist-mono", track=.06)}</g>')
    s.add(s.text(52, 264, 'A real request, captured from ChatLock. Invented data.', 18, '#8b95a5')); s.save('before-after.svg')

# ---------- formats ----------
def formats():
    W, H = 1150, 330; F = ['PDF', 'scans', 'Word', '.doc', 'Excel', 'PowerPoint', 'ODT', 'ODS', 'ODP', 'RTF', 'email', 'images', 'text', 'CSV', 'JSON']
    s = Svg(W, H, 'Formats read on the device: ' + ', '.join(F), '.o{animation:o 6s ease-in-out infinite}@keyframes o{50%{transform:translateY(-5px)}}'); glass(s, W, H, 0, 'f'); t = DARK
    for i, n in enumerate(F):
        cx = 100 + (i % 8) * 136 + (68 if i >= 8 else 0); cy = 96 + (i // 8) * 138
        g = cube(-34, -34, 0, 68, 68, 12, '#232b37', '#0f151e', '#161d28', '#3a4658', 1.2)
        s.add(f'<g transform="translate({cx} {cy})"><g class="o" style="animation-delay:-{i * .4:.1f}s">{g}<ellipse cx="0" cy="-12" rx="18" ry="10.4" fill="none" stroke="{t["accent"] if i not in (1, 11) else t["amber"]}" stroke-width="2"/></g></g>', s.text(cx, cy + 62, n, 18, '#cdd6e2', 500, a='middle'))
    s.save('formats.svg')

# ---------- team: black aluminium cards ----------
def metal(s, w, h, r, i=0):
    # anodised plate: dark body, brushed grain, light from the top left, a polished cut edge
    s.defs.append(f'<linearGradient id="mb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b2d30"/><stop offset=".42" stop-color="#17181a"/><stop offset="1" stop-color="#0c0d0e"/></linearGradient><linearGradient id="me" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e3e6ea"/><stop offset=".22" stop-color="#5d6167"/><stop offset=".55" stop-color="#2c2e31"/><stop offset=".82" stop-color="#6b7077"/><stop offset="1" stop-color="#b4b9c0"/></linearGradient><linearGradient id="mi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".3" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="ms" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="mt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#b3b8bf"/></linearGradient><filter id="mg" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".004 .75" numOctaves="3" seed="{7 + i}"/><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 .5 .5 0 0 -.36"/></filter><clipPath id="mc"><rect x="3" y="3" width="{w - 6}" height="{h - 6}" rx="{r}"/></clipPath>')
    s.css += f'.ms{{animation:ms 11s {i * 1.6:.1f}s ease-in-out infinite}}@keyframes ms{{0%,50%{{transform:translateX(-{w}px)}}100%{{transform:translateX({w * 1.5:.0f}px)}}}}'
    s.add(f'<g clip-path="url(#mc)"><rect width="{w}" height="{h}" fill="url(#mb)"/><rect width="{w}" height="{h}" filter="url(#mg)" opacity=".2"/><g class="ms" style="transform:translateX(-{w}px)"><rect x="0" y="-20" width="{w * .42:.0f}" height="{h + 40}" fill="url(#ms)" transform="skewX(-20)"/></g></g>',
          f'<rect x="4.6" y="4.6" width="{w - 9.2}" height="{h - 9.2}" rx="{r - 1.4}" fill="none" stroke="url(#mi)" stroke-width="1.4"/><rect x="3" y="3" width="{w - 6}" height="{h - 6}" rx="{r}" fill="none" stroke="url(#me)" stroke-width="1.8"/>')
def cut(s, x, y, t, size, fill='#c9cdd3', w=400, **k):  # laser engraving: a dark lip above the bright cut
    return s.text(x, y - 1.2, t, size, '#000', w, attr='opacity=".7"', **k) + s.text(x, y, t, size, fill, w, **k)
def mark(x, y, k, col, sw=3.2, extra=''):
    return f'<g transform="translate({x} {y}) scale({k})" {extra}><g fill="none" stroke="{col}" stroke-width="{sw}" stroke-linejoin="round"><rect x="2.1" y="2.1" width="27.8" height="27.8" rx="6.5"/><path d="M10.5 24V15.5a5.5 5.5 0 0 1 11 0V24"/></g><circle cx="16" cy="18.5" r="2.1" fill="{col}"/></g>'
TEAM = [('aymane', 'Aymane', '@ikaymane', [('Built', ['Architecture, web app, UI']), ('Security', ['Vault and twins, double lock,', 'document readers, Gemini Nano'])]),
        ('nassime', 'Nassime', '@Nassimegha', [('Built', ['Chrome extension, live site tests']), ('Security', ['Page guards, six country packs,', 'checksums, 42-text test corpus'])])]
def team():
    W, H = 600, 378  # the proportions of a bank card
    for i, (k, nm, at, rows) in enumerate(TEAM):
        s = Svg(W, H, f'{nm}, {at}. ' + ' '.join(f'{a}: {" ".join(b)}.' for a, b in rows)); metal(s, W, H, 24, i)
        s.add(mark(40, 37, 1.25, '#000', extra='opacity=".7"'), mark(40, 38.4, 1.25, '#d5d9de'), cut(s, 92, 66.5, 'Airlock', 26, '#d5d9de', 600, track=-.04), cut(s, W - 42, 65, at, 20, '#9aa0a8', 400, a='end'))
        s.add(cut(s, 39, 200, nm, 64, 'url(#mt)', 600, track=-.045)); y = 262
        for a, ls in rows:
            s.add(cut(s, 42, y, a, 22, '#8d939b', 400))
            for l in ls: s.add(cut(s, 160, y, l, 22, '#dfe2e6', 500)); y += 30
            y += 8
        s.save(f'team-{k}.svg')
    W, H = 1216, 132
    s = Svg(W, H, 'Apache License 2.0. Use it, change it, share it. Geist typeface by Vercel, OFL.'); metal(s, W, H, 24, 2)
    s.add(cut(s, 42, 80, 'Apache 2.0', 42, 'url(#mt)', 600, track=-.04), cut(s, 312, 76, 'Use it, change it, share it.', 24, '#dfe2e6', 500), cut(s, W - 42, 76, 'Geist by Vercel, OFL', 22, '#9aa0a8', 400, a='end'))
    s.save('licence.svg')

for t, sfx in ((DARK, 'dark'), (LIGHT, 'light')):
    lockup(t, f'lockup-{sfx}.svg'); pipeline(t, f'pipeline-{sfx}.svg'); arch(t, f'architecture-{sfx}.svg')
cards(); proof(); before_after(); formats(); team()

if '--loops' in sys.argv:
    FILM = os.environ.get('AIRLOCK_FILM', os.path.join(ROOT, '..', 'Airlock-video', 'film'))
    def ff(*a): subprocess.run(['ffmpeg', '-v', 'error', '-y', *a], check=True)
    def webp(src, out, fps, q, vf): ff(*src, '-vf', f'fps={fps},{vf}', '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', str(q), '-compression_level', '6', '-loop', '0', '-an', os.path.join(OUT, out)); print(out, os.path.getsize(os.path.join(OUT, out)) // 1024, 'KB')
    import glob, tempfile
    def loop(frames, out, q=58, width=1000, fps=12):
        lst = os.path.join(tempfile.gettempdir(), out + '.txt')
        here = lambda f: os.path.abspath(f).replace(os.sep, '/')
        rows = [f"file '{here(f)}'" + chr(10) + f'duration {d}' for f, d in frames] + [f"file '{here(frames[-1][0])}'"]
        open(lst, 'w').write(chr(10).join(rows))
        webp(['-f', 'concat', '-safe', '0', '-i', lst], out, fps, q, f'scale={width}:-1:flags=lanczos')
    U = f'{FILM}/public/ui'; seq = lambda d, dt: [(f, dt) for f in sorted(glob.glob(f'{U}/{d}/*.png'))]
    st = seq('stream', .14); loop([(f'{U}/chat-typed.png', 1.6)] + st[:-1] + [(st[-1][0], 2.2), (f'{U}/chat-left.png', 4.0)], 'loop-seal.webp', 72)
    x = seq('xray', .12); loop(x[:-1] + [(x[-1][0], 3.6)], 'loop-xray.webp', 72)
    g = seq('gate', .12); loop(g[:-1] + [(g[-1][0], 3.2)], 'loop-gate.webp', 72)
    if os.environ.get('OLD_HERO'):  # the hero is now the Airlock portal loop (made in the film project); this rebuilds the machined one
        webp(['-framerate', '30', '-i', f'{FILM}/public/3d/section/%05d.jpg'], 'hero-dark.webp', 18, 64, 'scale=1400:-1:flags=lanczos')
        ff('-i', f'{FILM}/public/3d/section/00075.jpg', '-vf', 'scale=1400:-1', os.path.join(OUT, 'hero-dark.png'))
        if os.path.exists(f'{FILM}/public/3d/sectionlight/00179.png'):
            webp(['-f', 'lavfi', '-i', 'color=c=white:s=1600x640:r=30:d=6', '-framerate', '30', '-i', f'{FILM}/public/3d/sectionlight/%05d.png'], 'hero-light.webp', 18, 64, 'null') if False else None
            ff('-f', 'lavfi', '-i', 'color=c=white:s=1600x640:r=30:d=6', '-framerate', '30', '-i', f'{FILM}/public/3d/sectionlight/%05d.png', '-filter_complex', '[0][1]overlay=shortest=1,fps=18,scale=1400:-1:flags=lanczos', '-c:v', 'libwebp_anim', '-quality', '64', '-compression_level', '6', '-loop', '0', os.path.join(OUT, 'hero-light.webp'))
            print('hero-light.webp', os.path.getsize(os.path.join(OUT, 'hero-light.webp')) // 1024, 'KB')
