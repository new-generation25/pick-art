import hashlib
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import store_review_posters as srp  # noqa: E402


def row(i, status="REVIEW", images=None, poster="https://www.instagram.com/p/ABC/media/?size=l"):
    return {"id": i, "status": status, "image_urls": images, "content": {"ai_suggestion": {"poster_url": poster}}}


def test_targets_only_unstored_instagram_posters_in_waiting_states():
    rows = [
        row("a"),                                             # 대상
        row("b", status="COLLECTED"),                         # 대상(자동 공개 대기)
        row("c", images=["https://x.supabase.co/p.webp"]),    # 이미 저장됨
        row("d", status="PUBLISHED"),                         # 공개된 글은 공개 단계가 맡는다
        row("e", status="REJECTED"),
        row("f", poster="https://example.org/poster.jpg"),    # 인스타 주소가 아님
        row("g", poster=None),
        {"id": "h", "status": "REVIEW", "image_urls": [], "content": None},
        row("i", images=[]),                                  # 빈 배열도 대상
    ]
    assert [t[0] for t in srp.targets(rows)] == ["a", "b", "i"]
    assert srp.targets(rows)[1] == ("b", "COLLECTED", "https://www.instagram.com/p/ABC/media/?size=l")


def test_storage_key_matches_publish_step():
    pid = "00000000-0000-4000-8000-000000000201"
    assert srp.storage_key(pid) == "ig_" + hashlib.sha1(pid.encode()).hexdigest()[:12]
