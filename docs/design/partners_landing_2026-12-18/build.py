"""partners_landing.src.html → partners_landing.html (글꼴 부분 집합·그림을 base64로 넣은 한 파일) + 비교 그림.
사용: python build.py   (fontTools·Pillow 필요)"""
import base64, io, os, re
from fontTools import subset
from fontTools.ttLib import TTFont
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, 'partners_landing.src.html'), encoding='utf-8').read()
text = re.sub(r'<[^>]+>', ' ', src) + '0123456789.,·–—-→+−()«»%@:/ abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
chars = ''.join(sorted(set(text)))

def font_b64(rel):
    path = os.path.normpath(os.path.join(HERE, rel))
    f = TTFont(path)
    opt = subset.Options(); opt.flavor = 'woff2'; opt.layout_features = ['*']
    s = subset.Subsetter(opt); s.populate(text=chars); s.subset(f)
    buf = io.BytesIO(); f.flavor = 'woff2'; f.save(buf)
    return 'data:font/woff2;base64,' + base64.b64encode(buf.getvalue()).decode()

def img_b64(name, w=None, fmt='PNG'):
    im = Image.open(os.path.join(HERE, name))
    if w and im.width > w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    buf = io.BytesIO()
    if fmt == 'JPEG': im.convert('RGB').save(buf, 'JPEG', quality=86); mime = 'image/jpeg'
    else: im.save(buf, 'PNG', optimize=True); mime = 'image/png'
    return f'data:{mime};base64,' + base64.b64encode(buf.getvalue()).decode()

out = re.sub(r'url\("(\.\./mockups[^"]+\.ttf)"\)', lambda m: f'url("{font_b64(m.group(1))}") format("woff2")', src)
out = out.replace('src="logo_top.png"', f'src="{img_b64("logo_top.png", 120)}"')
out = out.replace('src="pica_02_deliver.png"', f'src="{img_b64("pica_02_deliver.png", 640, "JPEG")}"')
out = out.replace('src="pica_bridge.mp4"', 'src="data:video/mp4;base64,' + base64.b64encode(open(os.path.join(HERE, 'pica_bridge.mp4'), 'rb').read()).decode() + '"')
out = out.replace('poster="pica_bridge_poster.jpg"', f'poster="{img_b64("pica_bridge_poster.jpg", 720, "JPEG")}"')
for n in ('real_home_375.png', 'real_event_375.png', 'real_org_375.png'):
    out = out.replace(f'src="{n}"', f'src="{img_b64(n, 480, "JPEG")}"')
open(os.path.join(HERE, 'partners_landing.html'), 'w', encoding='utf-8').write(out)
print('partners_landing.html', round(len(out) / 1024), 'KB')

# 비교 그림: 왼쪽 지금(운영) · 오른쪽 시안, 375px 폭 2배 캡처를 절반으로
a = Image.open(os.path.join(HERE, 'before_partners_375.png')); b = Image.open(os.path.join(HERE, 'after_partners_375.png'))
a = a.resize((375, round(a.height / 2))); b = b.resize((375, round(b.height / 2)))
H = max(a.height, b.height) + 40
c = Image.new('RGB', (375 * 2 + 60, H), '#8A8378'); c.paste(a, (20, 30)); c.paste(b, (375 + 40, 30))
c.save(os.path.join(HERE, 'compare_before_after_375.jpg'), quality=85)
print('compare', c.size)
