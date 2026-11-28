"""글자 사이를 띄운 표지(«기 간 :», «장 소 :»)도 날짜·장소 줄로 읽는다
(2026-11-28 운영자 코멘트 «시작날짜 끝나는 날짜 있는데 왜 없다고해?» — @nangman.lab 〈복덕명당〉)."""
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import insta_browser_scraper as m  # noqa: E402

CAP = ("🧧전시명 : 복덕명당\n🧧작 가 : 장두루\n🧧기 간 : 2026.11.28- 12.13\n🧧시 간 : 오전 10시30분 - 오후 6시30분\n"
       "🧧장 소 : 낭만시간연구소 (부산 동구 초량로 79-6)\n\n장두루 작가의 작품을 보고 있노라면 항상 웃음이 납니다.\n#복덕명당")


def test_spaced_labels_are_joined():
    lines = m.caption_lines(CAP)
    assert "🧧기간 : 2026.11.28- 12.13" in lines and "🧧장소 : 낭만시간연구소 (부산 동구 초량로 79-6)" in lines
    assert not any(ln.startswith("#") for ln in lines)


def test_spaced_label_post_gets_dates_and_venue():
    (e,) = m.extract_post_event(m.caption_lines(CAP), date(2026, 11, 27), "u")
    assert (e["title"], e["start"], e["end"]) == ("복덕명당", "2026-11-28", "2026-12-13")
    assert e["venue"].startswith("낭만시간연구소")


def test_ordinary_sentence_with_spaces_is_untouched():
    assert m.caption_lines("오늘 공연 : 아주 좋았다") == ["오늘 공연 : 아주 좋았다"]
