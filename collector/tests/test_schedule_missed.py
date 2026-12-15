"""schedule_due.due_or_missed: 놓친 차례(PC가 꺼져 있던 날)는 다음 회차가 메운다(2026-12-12)."""
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from schedule_due import KST, due_or_missed, mark_read  # noqa: E402


def at(y, m, d, h=10):
    return datetime(y, m, d, h, tzinfo=KST)


def test_missed_thursday_is_read_on_friday(tmp_path):
    p = str(tmp_path / "k.txt")
    mark_read("k", at(2026, 12, 7), mark_path=p)                    # 월요일에 읽음
    assert due_or_missed("mon,thu", "k", at(2026, 12, 11), p)        # 목(12/10)을 놓침 → 금요일에 읽는다
    mark_read("k", at(2026, 12, 11), mark_path=p)
    assert not due_or_missed("mon,thu", "k", at(2026, 12, 12), p)    # 토: 놓친 것 없음 → 쉼
    assert due_or_missed("mon,thu", "k", at(2026, 12, 14), p)        # 월: 차례


def test_no_mark_falls_back_to_weekday(tmp_path):
    p = str(tmp_path / "none.txt")
    assert not due_or_missed("mon,thu", "k", at(2026, 12, 12), p)
    assert due_or_missed("mon,thu", "k", at(2026, 12, 10), p)


def test_insta_fallback_only_for_insta_covered(tmp_path):
    from schedule_due import covered_by_insta, insta_session_down
    p = tmp_path / "s.txt"
    assert not insta_session_down(str(p))            # 기록 없음 → 쉬던 대로
    p.write_text("fail 2026-12-15T17:18", encoding="utf-8")
    assert insta_session_down(str(p))
    p.write_text("ok 2026-12-15T17:18", encoding="utf-8")
    assert not insta_session_down(str(p))
    assert covered_by_insta({"value": "https://x.go.kr", "paused_reason": "12/1 재선별 탈락: 같은 단체가 이미 출처에 있음(인스타 진주시)"})
    assert not covered_by_insta({"value": "https://x.go.kr", "paused_reason": "12/1 재선별 탈락: 같은 단체가 이미 출처에 있음(인스타·웹 사천문화재단)"})
    assert not covered_by_insta({"value": "https://x.busan.go.kr", "paused_reason": "부산 공공 기관 누리집 접속 금지"})
