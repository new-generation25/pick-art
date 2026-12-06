"""tools/ig_slides.py · store_review_posters 사진 장 고르기 (2026-12-05 드리운 스튜디오: 첫 장 관람후기가 포스터로 들어감).
실행: python -m pytest collector/tests -q"""
import asyncio
import os
import sys
import types

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
_cwd = os.getcwd()
import ig_slides as ig  # noqa: E402
import store_review_posters as srp  # noqa: E402
os.chdir(_cwd)


def _imgs(tmp_path, n):
    from PIL import Image
    out = []
    for i in range(n):
        f = tmp_path / f"s{i + 1}.jpg"
        Image.new("RGB", (600, 800), (i * 30, 0, 0)).save(f)
        out.append(str(f))
    return out


def test_single_slide_used_without_server(tmp_path):
    p = _imgs(tmp_path, 1)
    called = []
    assert ig.choose(p, "r", send=lambda *a: called.append(a)) == (p[0], 1, "한 장짜리 글") and not called


def test_server_picks_second_slide(tmp_path):
    p = _imgs(tmp_path, 3)
    sent = []

    def send(url, secret, body):
        sent.append(body)
        return 200, {"results": [{"id": "r", "poster_index": 1, "reason": "공연 포스터(제목·날짜·장소)"}]}
    path, slide, note = ig.choose(p, "r", "드리운 연말 공연", url="https://x.test", secret="s", send=send)
    assert (path, slide) == (p[1], 2) and note.startswith("2번째 장")
    assert len(sent[0]["items"][0]["slides_b64"]) == 3


def test_server_says_no_poster(tmp_path):
    p = _imgs(tmp_path, 2)
    out = ig.choose(p, "r", secret="s", url="https://x.test",
                    send=lambda *a: (200, {"results": [{"id": "r", "poster_index": None, "reason": "후기·사진뿐"}]}))
    assert out[0] is None and out[2].startswith("포스터 장 없음")


def test_server_missing_falls_back_to_first_unchecked(tmp_path):
    p = _imgs(tmp_path, 2)
    for code in (0, 401, 404, 503):
        path, slide, note = ig.choose(p, "r", secret="s", url="https://x.test", send=lambda *a, c=code: (c, None))
        assert (path, slide) == (p[0], 1) and note.startswith("확인 안 함")
    assert ig.choose(p, "r", secret="", send=lambda *a: 1 / 0)[2].startswith("확인 안 함")


def _fake_sb(updates):
    class Q:
        def __init__(self, name): self.name, self.f, self.v = name, {}, None
        def update(self, v): self.v = v; return self
        def select(self, *_): return self
        def limit(self, *_): return self
        def eq(self, k, v): self.f[k] = v; return self
        def execute(self):
            if self.v is None:
                return types.SimpleNamespace(data=[{"content": {"ai_suggestion": {}}}])
            updates.append((self.name, self.f.get("id"), self.v))
            return types.SimpleNamespace(data=[{"id": self.f.get("id")}])
    return types.SimpleNamespace(table=lambda name: Q(name))


def _row(i):
    return {"id": i, "status": "REVIEW", "image_urls": [],
            "content": {"ai_suggestion": {"poster_url": f"https://www.instagram.com/p/{i}/media/?size=l"}, "title": "t", "description": ""}}


def test_store_uses_picked_slide_and_skips_no_poster(monkeypatch):
    uploads, updates = [], []

    async def fake_upload(_sb, src, key):
        uploads.append((src, key))
        return None, f"https://x.supabase.co/{key}.webp", None
    monkeypatch.setitem(sys.modules, "utils", types.SimpleNamespace(process_and_upload_image=fake_upload))
    monkeypatch.setattr(srp, "read_rows", lambda sb: [_row("a"), _row("b")])

    async def no_sleep(_s):
        return None
    monkeypatch.setattr(srp.asyncio, "sleep", no_sleep)

    async def slider(pid, url, title, text):
        return ("/tmp/a_s2.jpg", 2, "2번째 장: 포스터") if pid == "a" else (None, None, "포스터 장 없음: 후기뿐")
    saved, failed, skipped, left = asyncio.run(srp.store(_fake_sb(updates), slider=slider))
    assert (saved, failed, skipped, left) == (1, 0, 1, 0)
    assert uploads == [("/tmp/a_s2.jpg", srp.storage_key("a") + "_s2")]
    picks = {u[1]: u[2]["content"]["ai_suggestion"] for u in updates if u[0] == "raw_posts" and "content" in u[2]}
    assert picks["a"]["poster_slide"] == 2 and picks["a"]["poster_pick"] == "checked"
    assert picks["b"]["poster_pick"] == "none"


def test_publish_does_not_fall_back_to_first_slide_when_none():
    import publish_verified as pv
    row = {"image_urls": [], "content": {"ai_suggestion": {"poster_pick": "none", "poster_pick_note": "포스터 장 없음: 후기뿐",
                                                           "poster_url": "https://www.instagram.com/p/X/media/?size=l"}}}
    assert asyncio.run(pv.find_poster(None, row, set())) is None
    assert row["_poster_hold"][0] == "no_poster"


class _Resp:
    def __init__(self, status, body):
        self.status, self._b = status, body

    async def body(self):
        return self._b


class _Page:
    """영상(릴스) 글: 본문 그림 없음 + 영상 있음(2026-12-06 @busan_indie pandagetdummy 쇼케이스 글)"""
    def __init__(self, shot_ok=True):
        self.shot_ok = shot_ok

    async def goto(self, url, wait_until=None):
        return _Resp(200, b"")

    async def wait_for_timeout(self, ms):
        return None

    async def evaluate(self, js):
        return {"imgs": [], "video": True}

    async def query_selector(self, sel):
        if sel == "main video" and self.shot_ok:
            class V:
                async def screenshot(self, path, type=None, quality=None):
                    open(path, "wb").write(b"\xff\xd8\xff shot")
            return V()
        return None


class _Ctx:
    def __init__(self, status, body):
        self.request = types.SimpleNamespace(get=self._get)
        self.urls, self.status, self.body = [], status, body

    async def _get(self, url):
        self.urls.append(url)
        return _Resp(self.status, self.body)


def test_video_post_uses_cover_not_other_posts(tmp_path):
    ctx = _Ctx(200, b"\xff\xd8\xff cover")
    paths = asyncio.run(ig.fetch_slides(ctx, _Page(), "DgZq7hbNDT_", out_dir=str(tmp_path)))
    assert ctx.urls == ["https://www.instagram.com/p/DgZq7hbNDT_/media/?size=l"]
    assert len(paths) == 1 and open(paths[0], "rb").read() == b"\xff\xd8\xff cover"


def test_video_cover_falls_back_to_screenshot(tmp_path):
    paths = asyncio.run(ig.fetch_slides(_Ctx(200, b"<html>login</html>"), _Page(), "X", out_dir=str(tmp_path)))
    assert len(paths) == 1 and open(paths[0], "rb").read() == b"\xff\xd8\xff shot"
    assert asyncio.run(ig.fetch_slides(_Ctx(404, b""), _Page(shot_ok=False), "Y", out_dir=str(tmp_path / "y"))) == []


def test_slide_js_skips_images_linking_to_other_posts():
    assert "includes('/p/')" in ig.SLIDE_JS and "video" in ig.SLIDE_JS
