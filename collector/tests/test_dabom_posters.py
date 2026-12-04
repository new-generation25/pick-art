"""tools/dabom_posters.py 와 blocked_sites 다봄 포스터 예외 검사(가짜 DB·가짜 요청). 실행: python -m pytest collector/tests -q"""
import json
import os
import sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "tools"))
import blocked_sites  # noqa: E402
import dabom_posters as dp  # noqa: E402

NOW = datetime(2026, 12, 5, 3, 0, tzinfo=timezone.utc)   # KST 12:00
FIX = os.path.join(HERE, "tests", "fixtures", "dabom_detail_2026110201.html")


def row(i, start="2026-12-10", end="2026-12-20", img=None, status="COLLECTED", **c):
    content = {"title": f"글{i}", "ai_suggestion": {"date_start": start, "date_end": end}}
    content.update(c)
    return {"id": f"id{i}", "status": status, "image_urls": img or [],
            "source_url": f"https://busandabom.net/play/view.nm?lang=ko&url=play&menuCd=8&res_no=20261200{i:02d}",
            "content": content}


class FakeStore:
    def __init__(self, rows):
        self.r = {x["id"]: json.loads(json.dumps(x)) for x in rows}

    def rows(self):
        return [json.loads(json.dumps(x)) for x in self.r.values()]

    def update(self, rid, image_urls, content):
        if image_urls is not None:
            self.r[rid]["image_urls"] = image_urls
        self.r[rid]["content"] = json.loads(json.dumps(content))


PAGE = '<html>' + 'x' * 30000 + '<img src="/images/contents/play_img_123.jpg"> <img src="/images/contents/play_img_123_detail_1.jpg"></html>'


def fetcher(page=PAGE, img_status=200, page_status=200, block_at=None):
    calls = []

    def fetch(url, referer):
        calls.append(url)
        if block_at is not None and len(calls) - 1 == block_at:
            return 429, "text/html", b"too many"
        if "/images/" in url:
            return img_status, "image/jpeg", b"\xff" * 5000
        return page_status, "text/html; charset=utf-8", page.encode()
    return fetch, calls


def test_poster_url_picks_main_image_from_real_page():
    assert dp.poster_url(open(FIX, encoding="utf-8").read()) == "https://busandabom.net/images/contents/play_img_11975.jpg"
    assert dp.poster_url("<img src='/images/contents/noimg3.jpg'>") is None


def test_targets_filter_and_order():
    rows = [row(1, start="2026-12-20", end="2026-12-30"), row(2, start="2026-12-08"),
            row(3, img=["https://x/y.webp"]), row(4, end="2026-12-01"), row(5, start="2027-03-01", end="2027-03-02"),
            row(6, poster_fetch={"at": "2026-12-04T00:00:00+00:00"}), row(7, poster_fetch={"at": "2026-11-30T00:00:00+00:00"}),
            row(8, status="REVIEW")]
    got = [r["id"] for r in dp.targets(rows, NOW.date(), NOW, 10)]
    assert got == ["id2", "id7", "id1"]   # 시작일 12-08, 12-10, 12-20
    assert [r["id"] for r in dp.targets(rows, NOW.date(), NOW, 1)] == ["id2"]


def test_apply_attaches_posters_with_gaps(tmp_path):
    s = FakeStore([row(1), row(2), row(3, img=["https://x/y.webp"])])
    fetch, calls = fetcher()
    sleeps = []
    up = lambda no, data: f"https://store/dabom_{no}_orig.webp"
    line, log = dp.run(s, fetch, up, NOW, apply=True, sleep=sleeps.append, state_path=str(tmp_path / "st.json"))
    assert "붙임 2" in line and len(calls) == 4 and sleeps == [dp.GAP] * 3
    r = s.r["id1"]
    assert r["image_urls"] == ["https://store/dabom_2026120001_orig.webp"]
    assert r["content"]["ai_suggestion"]["poster_url"] == r["image_urls"][0]
    assert r["content"]["poster_source"]["from"].endswith("play_img_123.jpg")


def test_preview_sends_no_request(tmp_path):
    fetch, calls = fetcher()
    line, _ = dp.run(FakeStore([row(1)]), fetch, None, NOW, apply=False, state_path=str(tmp_path / "st.json"))
    assert calls == [] and "받을 글 1건" in line


def test_no_image_marks_and_skips_next_time(tmp_path):
    s = FakeStore([row(1)])
    fetch, _ = fetcher(page="<html>" + "y" * 30000 + "</html>")
    line, _ = dp.run(s, fetch, None, NOW, apply=True, sleep=lambda x: None, state_path=str(tmp_path / "st.json"))
    assert "그림 없음 1" in line and s.r["id1"]["content"]["poster_fetch"]["result"].startswith("no_image")
    assert dp.targets(s.rows(), NOW.date(), NOW, 10) == []


def test_block_stops_and_pauses(tmp_path):
    st = str(tmp_path / "st.json")
    s = FakeStore([row(1), row(2)])
    fetch, calls = fetcher(block_at=2)     # 두 번째 글의 상세 페이지에서 429
    line, _ = dp.run(s, fetch, lambda no, d: "https://store/a.webp", NOW, apply=True, sleep=lambda x: None, state_path=st)
    assert "차단 응답" in line and "붙임 1" in line and len(calls) == 3
    assert json.load(open(st, encoding="utf-8"))["paused_until"] > NOW.isoformat()
    fetch2, calls2 = fetcher()
    line, _ = dp.run(s, fetch2, None, NOW, apply=True, state_path=st)
    assert "쉬는 중" in line and calls2 == []


def test_guard_allows_only_dabom_poster_paths(monkeypatch):
    monkeypatch.setattr(blocked_sites, "_ALLOW_DABOM_POSTERS", False)
    page = "https://busandabom.net/play/view.nm?res_no=1"
    assert blocked_sites.guard_blocks(page)
    assert not blocked_sites.guard_blocks("https://example.com/")
    monkeypatch.setattr(blocked_sites, "_ALLOW_DABOM_POSTERS", True)
    assert not blocked_sites.guard_blocks(page)
    assert not blocked_sites.guard_blocks("https://busandabom.net/images/contents/play_img_1.jpg")
    assert blocked_sites.guard_blocks("https://busandabom.net/cltrcal/playlist.nm")   # 목록은 그대로 막는다
    assert blocked_sites.guard_blocks("https://www.busan.go.kr/index")
    assert blocked_sites.guard_blocks("https://bscc.or.kr/images/contents/a.jpg")
