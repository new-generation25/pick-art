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
