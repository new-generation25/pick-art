"""누리집이 직접 내는 빈 목록 안내(정의의 empty_text) — 2026-11-29 의령군민문화회관.

공연이 없으면 목록에 «공연/전시가 없습니다.» 한 줄만 나온다. 이때는 정의 만료도, 「발견 0건」 경고도 아니다.
안내도 행도 없으면(개편) 정의 만료 의심으로 남는다."""
import asyncio
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import ops_log  # noqa: E402
import public_scraper  # noqa: E402
from source_loader import find_for_url  # noqa: E402

PAGE = open(os.path.join(HERE, "fixtures", "uiryeong_empty_2026-11-29.html"), encoding="utf-8").read()
URL = "https://culture.uiryeong.go.kr/performance/performance.html"


def scrape(html):
    s = public_scraper.PublicScraper(db=None)

    async def fake_fetch(session, url, d, board, headers=None):
        return html

    s._fetch_text = fake_fetch
    return asyncio.run(s._scrape_definition(None, find_for_url(URL), "의령군민문화회관"))


def test_empty_notice_is_success_not_expired():
    r = scrape(PAGE)
    assert r["status"] == "SUCCESS"
    assert "정의 만료 의심" not in r["summary"]
    assert ops_log.EMPTY_MARK in r["summary"] and "발견 0건" in r["summary"]


def test_no_notice_no_rows_is_still_expired():
    r = scrape("<html><body><p>개편된 화면</p></body></html>")
    assert r["status"] == "FAIL" and "정의 만료 의심" in r["summary"]


def test_empty_ok_rows_do_not_count_toward_zero_found():
    rules = ops_log.load_rules()
    summary = scrape(PAGE)["summary"]
    rows = []
    for t in ("2026-11-30T15:00:00+09:00", "2026-11-30T08:20:00+09:00", "2026-11-29T15:00:00+09:00"):
        rows += ops_log.to_rows([{"name": "의령군민문화회관", "status": "SUCCESS", "summary": summary}], t)
    assert all(r.get("empty_ok") for r in rows)
    assert not [a for a in ops_log.judge(rows, rules) if a["target"] == "의령군민문화회관"]
    # 안내 없는 0건이면 지금처럼 2회째에 경고한다
    plain = [dict(r, empty_ok=False) for r in rows]
    assert any(a["rule"] == "zero_found" for a in ops_log.judge(plain, rules))
