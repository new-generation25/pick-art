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


def test_memo_section_targets():
    rows = [
        {"id": "m1", "kind": "memo", "raw_post_id": "p9", "event_id": "e9", "title": "C 공연"},
        {"id": "m2", "kind": "memo", "queue_id": "q8", "title": "D 전시"},
    ]
    p = nr.build_prompt(rows)
    assert "메모 바로 처리" in p and "요청 m1" in p and "대기함 글 p9" in p
    assert "요청 m2" in p and "대기열 q8" in p
    assert "review_notes.py --mark-read" in p and "note-done" in p
    assert "Business Suite 예약 등록" not in p and "카드 만들기 (kind=make)" not in p


def test_reschedule_section():
    rows = [{"id": "s1", "kind": "reschedule", "queue_id": "q5", "target_at": "2026-12-24T15:00:00+09:00", "title": "E 공연"}]
    p = nr.build_prompt(rows)
    assert "예약 수정" in p and "요청 s1" in p and "대기열 q5" in p and "2026-12-24T15:00:00+09:00" in p
    assert "reschedule-info" in p and "insta_queue.py rescheduled" in p
    assert "Business Suite 예약 등록 (kind=schedule)" not in p
