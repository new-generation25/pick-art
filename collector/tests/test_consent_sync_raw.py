"""consent_sync.raw_plan — dm.json 허락(yes)을 대기함 글(raw_posts.content.consent_ask)에 맞추는 목록 (2026-12-06)"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import consent_sync as cs  # noqa: E402


class Q:
    def __init__(self, rows):
        self.rows = rows

    def select(self, *_):
        return self

    def eq(self, k, v):
        return Q([r for r in self.rows if r.get(k) == v])

    def in_(self, k, vs):
        return Q([r for r in self.rows if r.get(k) in vs])

    def ilike(self, k, pat):
        return Q([r for r in self.rows if pat.strip("%") in (r.get(k) or "")])

    def execute(self):
        return self

    @property
    def data(self):
        return self.rows


class SB:
    def __init__(self, tables):
        self.t = tables

    def table(self, name):
        return Q(self.t[name])


def test_raw_plan(monkeypatch):
    monkeypatch.setattr(cs.st, "_withdrawn_accounts", lambda dm: ["@gone"])
    sb = SB({
        "events": [{"id": "ev1", "raw_post_id": "r1"}],
        "raw_posts": [
            {"id": "r1", "status": "PUBLISHED", "source_url": "https://www.instagram.com/p/AAA/", "content": {"title": "가"}},
            {"id": "r2", "status": "REVIEW", "source_url": "https://www.instagram.com/p/BBB/", "content": {"consent_ask": {"status": "sent", "first_at": "2026-12-01"}}},
            {"id": "r3", "status": "REVIEW", "source_url": "https://www.instagram.com/p/CCC/", "content": {"consent_ask": {"status": "yes"}}},
            {"id": "r4", "status": "REJECTED", "source_url": "https://www.instagram.com/p/DDD/", "content": {}},
            {"id": "r5", "status": "REVIEW", "source_url": "https://www.instagram.com/p/EEE/", "content": {}},
            {"id": "r6", "status": "REVIEW", "source_url": "https://www.instagram.com/p/FFF/", "content": {}},
        ],
    })
    dm = [
        {"account": "@a", "status": "yes", "event_id": "ev1", "post_url": "https://www.instagram.com/p/ZZZ/", "date": "2026-12-06", "at": "2026-12-06T12:00:00+09:00"},
        {"account": "b", "status": "yes", "post_url": "https://www.instagram.com/p/BBB/", "date": "2026-12-02", "channel": "comment"},
        {"account": "@c", "status": "yes", "post_url": "https://www.instagram.com/p/CCC/"},   # 이미 yes
        {"account": "@d", "status": "yes", "post_url": "https://www.instagram.com/p/DDD/"},   # 닫힌 글
        {"account": "@gone", "status": "yes", "post_url": "https://www.instagram.com/p/EEE/"},  # 철회
        {"account": "@f", "status": "yes", "post_url": "https://www.instagram.com/p/FFF/", "posted_url": "x"},  # 이미 올림
        {"account": "@g", "status": "sent", "post_url": "https://www.instagram.com/p/EEE/"},  # 허락 아님
    ]
    got = {x["id"]: a for x, a in cs.raw_plan(sb, dm)}
    assert sorted(got) == ["r1", "r2"]
    assert got["r1"]["status"] == "yes" and got["r1"]["account"] == "@a" and got["r1"]["at"].startswith("2026-12-06")
    assert got["r2"]["channel"] == "comment" and got["r2"]["first_at"] == "2026-12-01"
    assert [x["id"] for x, _ in cs.raw_plan(sb, dm, only="b")] == ["r2"]
