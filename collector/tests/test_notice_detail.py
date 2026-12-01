"""공지형 게시판: 목록에 행사 날짜가 없으면 상세 본문의 일시·장소 줄을 읽는다(specs/030).
본문에 날짜 줄이 없는 공지(휴관·모집)는 넣지 않고, 정의가 review 면 REVIEW 로 쌓는다."""
import asyncio
import os
import sys
from datetime import date, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import public_scraper  # noqa: E402
from source_loader import _validate  # noqa: E402

FUTURE = date.today() + timedelta(days=10)
LIST = """<ul class="bbs">
<li><a href="/view?no=3">하청도서관 연말 어린이 인형극 공연 안내</a><span class="d">2026-11-20</span></li>
<li><a href="/view?no=2">임시 휴관 안내</a><span class="d">2026-11-18</span></li>
<li><a href="/view?no=1">수양도서관 12월 원화전시 수강생 모집</a><span class="d">2026-11-06</span></li>
</ul>"""
DETAIL = {
    "3": f"<div class='view'><p>■ 일시: {FUTURE.year}. {FUTURE.month}. {FUTURE.day}.(토) 14:00</p><p>■ 장소: 하청도서관 2층 강당</p></div>",
    "2": "<div class='view'><p>시설 점검으로 휴관합니다.</p><p>휴관일 : 11월 30일</p></div>",
    "1": "<div class='view'><p>모집기간: 12월 1일 ~ 12월 5일</p></div>",
}
D = {"slug": "t_notice", "name": "테스트 도서관", "match": ["example.test"], "region": "거제", "venue": "거제시립도서관",
     "review": True, "boards": [{"url": "https://example.test/list", "category": "행사"}],
     "list": {"rows": "ul.bbs li", "title": "a", "link": "a@href", "id_regex": "no=([0-9]+)"},
     "detail": {"period": "div.view"}, "expect": {"min_rows": 1}}


class FakeDB:
    def __init__(self):
        self.saved = []

    def get_raw_post(self, source, sid):
        return None

    def save_raw_post(self, post):
        self.saved.append(post)
        return {"id": "x"}


def run():
    db = FakeDB()
    s = public_scraper.PublicScraper(db=db)
    fetched = []

    async def fake_fetch(session, url, d, board, headers=None):
        fetched.append(url)
        return LIST if url.endswith("/list") else DETAIL[url.rsplit("=", 1)[1]]

    async def fake_poster(*a, **k):
        return "https://store/poster.webp", None

    async def ok_link(session, url):
        return True, 200, None

    s._fetch_text = fake_fetch
    s._find_poster = fake_poster
    public_scraper.check_link = ok_link
    public_scraper.asyncio.sleep = _nosleep
    r = asyncio.run(s._scrape_definition(None, D, "테스트 도서관"))
    return r, db.saved, fetched


async def _nosleep(*a, **k):
    return None


def test_definition_without_list_period_is_valid():
    _validate(D, "t_notice.json")


def test_only_dated_notice_is_saved_as_review():
    r, saved, fetched = run()
    assert len(saved) == 1
    p = saved[0]
    a = p["content"]["ai_suggestion"]
    assert p["content"]["title"] == "하청도서관 연말 어린이 인형극 공연"
    assert a["date_start"] == a["date_end"] == FUTURE.isoformat()
    assert "하청도서관 2층 강당" in a["venue"]
    assert p["status"] == "REVIEW" and p["content"]["review_bucket"] == "candidate"
    assert "행사 아닌 공지 2" in r["summary"] and r["status"] == "SUCCESS"
    # 제목이 휴관·모집인 공지는 상세 페이지도 열지 않는다
    assert not any(f.endswith(("no=1", "no=2")) for f in fetched)
    assert not any("모집" in x["content"]["title"] or "휴관" in x["content"]["title"] for x in saved)
