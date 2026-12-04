"""운영자 12/5 «검증에서 멈춤은.. 왜 멈춰만 있는거야? 사람판단으로 공개승인도 못하게 되어있고» — 쉬는 출처 글의 운영자 승인"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def test_admin_ok_and_held_poster():
    import publish_verified as pv
    row = {"status": "COLLECTED", "image_urls": [], "content": {"publish_approved_at": "2026-12-05T00:00:00Z",
                                                               "ai_suggestion": {"poster_url": "https://www.cwcf.or.kr/a.jpg"}}}
    assert pv.admin_ok(row)
    assert pv.held_poster(row) == "https://www.cwcf.or.kr/a.jpg"
    assert not pv.admin_ok({**row, "status": "REVIEW"})            # 인스타 승인 후보는 따로(publish_approved)
    assert not pv.admin_ok({"status": "COLLECTED", "content": {}})
    assert pv.held_poster({"image_urls": [], "content": {"ai_suggestion": {}}}) is None
