"""memo_sweep: 메모가 남는 자리를 시간 기준으로 훑는다(2026-12-15 운영자 «시간 기준으로 새로 추가된 메모를 모두 확인»)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import memo_sweep as ms  # noqa: E402


def test_ts_mixed_formats_compare():
    # 2회차 시작 17:21 KST 뒤 17:28 KST(=08:28Z) 메모는 «뒤»
    assert ms._after("2026-12-15T08:28:45.417Z", "2026-12-15T17:21:00+09:00")
    assert not ms._after("2026-12-15T04:06:52Z", "2026-12-15T17:21:00+09:00")
    assert ms._after("2026-12-14 14:05:30.797+00", "2026-12-14T23:00:00+09:00")


def test_review_items_only_operator_unread():
    rows = [{"id": "r1", "status": "COLLECTED", "source": "김해", "source_url": "", "content": {"title": "교향악단", "admin_notes": [
        {"at": "2026-12-15T08:28:45Z", "by": "op", "text": "포스터 없음"},
        {"at": "2026-12-15T08:42:00Z", "by": "세션: x", "text": "[처리] 처리됨"}]}}]
    got = ms.review_items(rows, {}, "2026-12-15T17:21:00+09:00")
    assert [(g["text"], g["new"]) for g in got] == [("포스터 없음", True)]
    assert ms.review_items(rows, {"r1|2026-12-15T08:28:45Z": {}}, None) == []


def test_queue_and_since_items():
    q = [{"id": "q1", "title": "t", "note": "반려: 포스터", "updated_at": "2026-12-15T09:00:00+00:00", "kind": "feed", "status": "rejected"},
         {"id": "q2", "title": "t", "note": "x → [처리됨 12/15] y", "updated_at": "2026-12-15T09:00:00+00:00"}]
    assert [i["id"] for i in ms.queue_items(q, None)] == ["q1"]
    orgs = [{"org_id": "o1", "note": "2026-12-14 협약 신청 835bd55d 확인(v)", "updated_at": "2026-12-15T09:00:00+00:00"},
            {"org_id": "o2", "note": "대표 연락처 바뀜", "updated_at": "2026-12-15T09:00:00+00:00"},
            {"org_id": "o3", "note": "옛 메모", "updated_at": "2026-12-01T09:00:00+00:00"}]
    got = ms.since_items("단체 메모", orgs, "note", ["updated_at"], "2026-12-15T10:00:00+09:00", ms.AUTO_ORG)
    assert [g["id"] for g in got] == ["o2"]
