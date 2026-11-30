"""tools/poster_thumbs.py 줄이기·고르기·대상 묶기. 실행: python -m pytest collector/tests/test_poster_thumbs.py -q"""
import io
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import poster_thumbs as pt  # noqa: E402
from PIL import Image  # noqa: E402


def noisy(w, h, mode="RGB", fmt="PNG"):
    img = Image.frombytes("RGB", (w, h), os.urandom(w * h * 3)).convert(mode)
    out = io.BytesIO()
    img.save(out, format=fmt)
    return out.getvalue()


def test_make_thumb_shrinks_to_480_wide():
    data = noisy(1200, 1700)
    th = pt.make_thumb(data)
    img = Image.open(io.BytesIO(th))
    assert img.format == "WEBP" and img.size[0] == 480 and img.size[1] <= 960
    assert len(th) < len(data) * pt.GAIN


def test_make_thumb_tall_and_transparent():
    th = Image.open(io.BytesIO(pt.make_thumb(noisy(800, 4000, "RGBA"))))
    assert th.size[1] == 960 and th.mode == "RGB"
    small = Image.open(io.BytesIO(pt.make_thumb(noisy(300, 400))))
    assert small.size == (300, 400)   # 키우지 않는다


def test_decide():
    assert pt.decide(b"x" * 50_000, None) == "orig"                   # 원본이 작다
    assert pt.decide(b"x" * 200_000, b"y" * 30_000) == "thumb"
    assert pt.decide(b"x" * 100_000, b"y" * 90_000) == "orig"         # 별로 안 작아짐


def test_plan_groups_and_skips_busan():
    from blocked_sites import BUSAN_PUBLIC
    rows = [
        {"id": "a", "poster_image_url": "https://x.supabase.co/p/1_orig.webp"},
        {"id": "b", "poster_image_url": "https://x.supabase.co/p/1_orig.webp"},
        {"id": "c", "poster_image_url": "https://busandabom.net/images/contents/play_img_1.jpg"},
        {"id": "d", "poster_image_url": "http://www.kopis.or.kr/upload/p.gif"},
        {"id": "e", "poster_image_url": "posters/local.webp"},
        {"id": "f", "poster_image_url": "https://x.supabase.co/p/2_orig.webp", "poster_placeholder": True},
    ]
    todo, held, bad = pt.plan(rows, set(BUSAN_PUBLIC))
    assert todo == {"https://x.supabase.co/p/1_orig.webp": ["a", "b"], "http://www.kopis.or.kr/upload/p.gif": ["d"]}
    assert (held, bad) == (1, 1)


def test_thumb_path_stable():
    assert pt.thumb_path("https://a/b.jpg") == pt.thumb_path("https://a/b.jpg")
    assert pt.thumb_path("https://a/b.jpg").startswith("thumbs/") and pt.thumb_path("https://a/b.jpg").endswith(".webp")
