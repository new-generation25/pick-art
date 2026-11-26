# 사업계획서(설득형) HTML 한 파일로 묶기: base.css + 이미지 base64
# 사용: python docs/business/src/build_bizplan.py
import base64, io, pathlib
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[3]          # F:/projects/pick-art
SRC = pathlib.Path(__file__).parent
OUT = ROOT / "docs/business/피카_사업계획서_2026-11.html"

def uri_png(path):
    return "data:image/png;base64," + base64.b64encode(pathlib.Path(path).read_bytes()).decode()

def uri_jpg(path, width=760, crop=None):
    im = Image.open(path).convert("RGB")
    if crop:
        im = im.crop(crop)
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    buf = io.BytesIO(); im.save(buf, "JPEG", quality=84, optimize=True)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()

html = (SRC / "bizplan_template.html").read_text(encoding="utf-8")
html = html.replace("/*BASE_CSS*/", (SRC / "base.css").read_text(encoding="utf-8"))
html = html.replace("{{LOGO}}", uri_png(ROOT / "docs/brand/final/logo_postbox.png"))
html = html.replace("{{IMG_HOME}}", uri_jpg(ROOT / "docs/business/img/site_home.png", 520, crop=(0, 0, 780, 1300)))
html = html.replace("{{IMG_DETAIL}}", uri_jpg(ROOT / "docs/plan/detail_rows_kopis.jpg", 800))
html = html.replace("{{IMG_ORG}}", uri_jpg(ROOT / "docs/partner/samples/org_performance_mobile.png", 520, crop=(0, 0, 780, 1300)))
assert "{{" not in html
OUT.write_text(html, encoding="utf-8")
print(OUT, len(html) // 1024, "KB")
