"""insta_queue.reschedule_check — 예약 완료 줄의 예약 시각을 바꿀 수 있는지(운영자 2026-12-23 «예약 수정버튼도 만들어»)."""
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import insta_queue as iq  # noqa: E402

KST = timezone(timedelta(hours=9))
NOW = datetime(2026, 12, 23, 9, 0, tzinfo=KST)
ROW = {"status": "posted", "scheduled_at": "2026-12-22T20:00:00+09:00", "posted_url": None, "posted_at": "2026-12-23T13:00:00+09:00"}


def at(h, d=23):
    return datetime(2026, 12, d, h, 0, tzinfo=KST)


def test_ok():
    assert iq.reschedule_check(ROW, at(15), NOW) is None


def test_not_scheduled_rows():
    assert iq.reschedule_check(dict(ROW, status="approved"), at(15), NOW)
    assert iq.reschedule_check(dict(ROW, posted_url="https://x"), at(15), NOW)
    assert iq.reschedule_check(dict(ROW, scheduled_at=None), at(15), NOW)


def test_old_time_too_close():
    assert iq.reschedule_check(dict(ROW, posted_at="2026-12-23T09:10:00+09:00"), at(15), NOW)


def test_target_rules():
    assert iq.reschedule_check(ROW, NOW + timedelta(minutes=10), NOW)   # 20분 안
    assert iq.reschedule_check(ROW, at(22), NOW)                        # 21시 넘음
    assert iq.reschedule_check(ROW, at(13), NOW)                        # 같은 시각
    assert iq.reschedule_check(ROW, at(10, 24), NOW) is None            # 다음 날 10시
