"""insta_queue.push: 승인한 줄에 카드를 다시 올리면 승인을 풀어 «승인 기다림»으로 돌린다
(2026-12-07 운영자 «포스터가 전혀 다른건데 … 내가 수락한게 아닌것 같은데» — 15:10 승인 뒤 23:01 카드 교체)."""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import insta_queue as iq  # noqa: E402
import insta_state as st  # noqa: E402


class _Q:
    def __init__(self, db, table):
        self.db, self.table, self.op, self.payload, self.filters = db, table, "select", None, {}

    def select(self, *_a, **_k): return self
    def neq(self, *_a): return self
    def limit(self, *_a): return self
    def in_(self, *_a): return self

    def eq(self, k, v):
        self.filters[k] = v
        return self

    def update(self, row):
        self.op, self.payload = "update", row
        return self

    def insert(self, row):
        self.op, self.payload = "insert", row
        return self

    def execute(self):
        class R: pass
        r = R()
        if self.table == "events":
            r.data = [{}]
        elif self.op == "select":
            r.data = self.db["rows"]
        else:
            self.db["writes"].append((self.op, self.filters.get("id"), self.payload))
            r.data = []
        return r


class _SB:
    def __init__(self, rows):
        self.db = {"rows": rows, "writes": []}

    def table(self, name):
        return _Q(self.db, name)


def _run(tmp_path, monkeypatch, old):
    day = tmp_path / "2026-12-07"
    day.mkdir()
    qf = day / "queue.json"
    qf.write_text(json.dumps([{"event_id": "ev1", "title": "연극", "slug": "n2_x", "feed_files": ["a.jpg"]}]), encoding="utf-8")
    monkeypatch.setattr(st, "load", lambda name: [])
    monkeypatch.setattr(st, "post_permission", lambda eid, sb: {"ok": True, "why": "허락"})
    monkeypatch.setattr(iq, "upload_cards", lambda sb, files, d, s: ["https://x/01.jpg"])
    monkeypatch.setattr(iq, "run_arrange", lambda sb: {})
    sb = _SB([old])
    res = iq.push(sb, str(qf))
    return res, sb.db["writes"]


def test_repush_releases_approval(tmp_path, monkeypatch):
    old = {"id": "q1", "event_id": "ev1", "kind": "feed", "status": "approved", "assigned_by": "운영자",
           "card_urls": ["https://x/01.jpg"], "note": None}
    res, writes = _run(tmp_path, monkeypatch, old)
    (op, rid, row), = writes
    assert op == "update" and rid == "q1"
    assert row["status"] == "queued" and "승인 풀림" in row["note"]
    assert res["unapproved"] == ["연극"]


def test_repush_queued_keeps_status(tmp_path, monkeypatch):
    old = {"id": "q1", "event_id": "ev1", "kind": "feed", "status": "queued", "assigned_by": "auto", "card_urls": []}
    _res, writes = _run(tmp_path, monkeypatch, old)
    (_op, _rid, row), = writes
    assert "status" not in row


def test_story_refused_when_feed_already_posted(tmp_path, monkeypatch):
    """피드로 이미 올린 행사의 스토리 줄은 새로 넣지 않는다(2026-12-12 운영자 «이미 콘텐츠 올라갔는데»).
    posted.json 에 그 게시가 없어도 대기열 «게시함» 피드 줄로 막는다."""
    day = tmp_path / "2026-12-12"
    day.mkdir()
    qf = day / "queue.json"
    qf.write_text(json.dumps([{"event_id": "ev1", "title": "스케이트", "slug": "s", "format": "story",
                               "feed_files": ["a.jpg"]}]), encoding="utf-8")
    monkeypatch.setattr(st, "load", lambda name: [])
    monkeypatch.setattr(st, "post_permission", lambda eid, sb: {"ok": True, "why": "허락"})
    monkeypatch.setattr(iq, "upload_cards", lambda sb, files, d, s: ["https://x/01.jpg"])
    monkeypatch.setattr(iq, "run_arrange", lambda sb: {})
    sb = _SB([{"id": "q0", "event_id": "ev1", "kind": "feed", "status": "posted"}])
    res = iq.push(sb, str(qf))
    assert sb.db["writes"] == []
    assert res["refused"] and "이미 게시함" in res["refused"][0]["why"]
