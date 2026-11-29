"""수집 주기(schedule_due.py) 판정 시험 — 2026-11-29 «적용해»."""
import os
import sys
import tempfile
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from schedule_due import KST, is_due, mark_web_done, web_run_due  # noqa: E402

MON = datetime(2026, 11, 30, 10, 0, tzinfo=KST)    # 월요일
FIRST_WED = datetime(2026, 12, 2, 10, 0, tzinfo=KST)
SECOND_WED = datetime(2026, 12, 9, 10, 0, tzinfo=KST)


def test_values():
    assert is_due("daily", MON) and is_due("", MON) and is_due(None, MON) and is_due("이상한값", MON)
    assert not is_due("off", MON)
    assert is_due("mon,thu", MON) and not is_due("tue,fri", MON) and is_due("MON", MON)
    assert is_due("monthly", FIRST_WED) and not is_due("monthly", SECOND_WED) and not is_due("monthly", MON)


def test_web_run():
    d = tempfile.mkdtemp()
    m = os.path.join(d, "web.txt")
    assert web_run_due(MON, m)                                  # 오전은 늘
    pm = MON.replace(hour=16)
    assert web_run_due(pm, m)                                   # 오전 기록 없으면 오후가 대신
    mark_web_done(MON, m)
    assert not web_run_due(pm, m)                               # 오전에 읽었으면 오후는 건너뜀


if __name__ == "__main__":
    test_values(); test_web_run(); print("ok")
