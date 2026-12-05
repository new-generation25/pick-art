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


def test_store_only_given_ids(monkeypatch):
    """--ids / store(only_ids=…): 세션이 손으로 넣은 글만 바로 옮긴다(운영자 2026-11-28 «수집할 때 바로 포스터도»)"""
    import asyncio
    import types
    calls, updates = [], []

    async def fake_upload(_sb, url, key):
        calls.append(key)
        return None, f"https://x.supabase.co/{key}.webp", None

    monkeypatch.setitem(sys.modules, "utils", types.SimpleNamespace(process_and_upload_image=fake_upload))
    monkeypatch.setattr(srp, "read_rows", lambda sb: [row("a"), row("b"), row("c")])
    async def no_sleep(_s):
        return None

    monkeypatch.setattr(srp.asyncio, "sleep", no_sleep)

    class Q:
        def __init__(self): self.f = {}
        def update(self, v): self.v = v; return self
        def eq(self, k, v): self.f[k] = v; return self
        def execute(self):
            updates.append((self.f.get("id"), self.v))
            return types.SimpleNamespace(data=[{"id": self.f.get("id")}])

    sb = types.SimpleNamespace(table=lambda name: Q())
    saved, failed, skipped, left = asyncio.run(srp.store(sb, limit=200, only_ids=["b"], slides=False))
    assert (saved, failed, skipped, left) == (1, 0, 0, 0)
    assert calls == [srp.storage_key("b")] and updates[0][0] == "b"
