"""캡션 끝 피카 한 줄 (2026-12-08 운영자 «캡션 끝에도 피카 한 줄 넣어»)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))

from make_insta_cards import PICA_SIGNOFFS, caption_text, pica_signoff  # noqa: E402


def _facts(title="연극 〈테스트〉"):
    return {
        "hashtags": ["#부산연극", "#테스트극단", "#테스트"], "hashtags_pool": [],
        "caption_lead": "이번 주말 작은 무대", "hook": "이번 주말", "title": title,
        "date_label": "12.13(토)", "time": "15:00", "venue": "테스트홀", "address": "",
        "price": "무료", "notice": "", "how": [], "mentions": ["@test_group"],
        "source_name": "테스트극단", "source_url": "https://www.instagram.com/p/x/",
    }


def test_signoff_sits_right_before_hashtags():
    lines = caption_text(_facts(), "@picka.news").split("\n")
    tag_i = next(i for i, l in enumerate(lines) if l.startswith("#"))
    assert lines[tag_i - 1] == ""
    assert lines[tag_i - 2] in PICA_SIGNOFFS
    assert "피카🐦" in lines[tag_i - 2]


def test_same_title_same_line_and_short():
    assert pica_signoff("A") == pica_signoff("A")
    for s in PICA_SIGNOFFS:
        assert "깍깍" not in s and "피카피카" not in s
        assert len(s) <= 25
