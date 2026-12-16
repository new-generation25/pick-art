"""now_requests.build_prompt — 요청 줄이 지시문에 빠짐없이 들어가는지."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import now_requests as nr  # noqa: E402


def test_make_and_schedule_sections():
    rows = [
        {"id": "r1", "kind": "make", "event_id": "e1", "raw_post_id": "p1", "title": "A 공연"},
        {"id": "r2", "kind": "schedule", "queue_id": "q2", "title": "B 전시"},
    ]
    p = nr.build_prompt(rows)
    assert "카드 만들기" in p and "요청 r1" in p and "행사 e1" in p
    assert "예약 등록" in p and "요청 r2" in p and "대기열 q2" in p
    assert "now_requests.py done" in p and "now_requests.py fail" in p


def test_only_make_has_no_browser_section():
    p = nr.build_prompt([{"id": "r1", "kind": "make", "event_id": "e1", "title": "A"}])
    assert "Business Suite 예약 등록" not in p
