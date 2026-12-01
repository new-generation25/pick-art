"""«동의 필요» DM 목록에서 «이미 물음»으로 빼는 기준 (2026-12-01 운영자 «'동의 필요' 6건 정도는 왜 dm 안보냈어?»)"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import insta_state as S  # noqa: E402


def test_comment_only_ask_is_not_asked():
    dm = [
        {"channel": "comment", "status": "sent", "post_url": "https://www.instagram.com/p/AAA/"},      # 댓글만, 답 없음 → 다시 DM
        {"channel": "comment", "status": "yes", "post_url": "https://www.instagram.com/p/BBB/"},       # 댓글로 허락 받음
        {"channel": "DM", "status": "sent", "post_url": "https://www.instagram.com/p/CCC/"},           # DM 보냄
        {"channel": "DM(앞선 대화로 갈음)", "status": "covered", "post_url": "https://www.instagram.com/p/DDD/"},
    ]
    assert S._asked_codes(dm) == {"BBB", "CCC", "DDD"}
