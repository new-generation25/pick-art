"""tools/screen_review.py 검사(가짜 DB). 실행: python -m pytest collector/tests -q"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import screen_review as sr  # noqa: E402

IDS = {k: f"00000000-0000-4000-8000-00000000000{i}" for i, k in enumerate(["ev", "rej", "dup", "art", "noscreen", "old"], 1)}
EV_ID = "11111111-1111-4111-8111-111111111111"


def row(key, title, start="2026-12-20", end="2026-12-21", role="official", venue="문화회관", bucket="screen", **extra):
    c = {"title": title, "description": "본문", "review_bucket": bucket, "review_reason": "needs_screen",
         "ai_suggestion": {"date_start": start, "date_end": end, "role": role, "venue": venue, "region": "김해", "account": "@x"}}
    c.update(extra)
    return {"id": IDS[key], "status": "REVIEW", "source": "인스타그램", "source_url": f"https://www.instagram.com/p/{key}/",
            "content": c, "image_urls": [], "collected_at": f"2026-12-04T0{len(key)}:00:00Z"}


class FakeStore:
    def __init__(self, rows, events=()):
        self.rows = {r["id"]: json.loads(json.dumps(r)) for r in rows}
        self.ev = list(events)

    def review_rows(self):
        return [json.loads(json.dumps(r)) for r in self.rows.values() if r["status"] == "REVIEW"]

    def events(self):
        return list(self.ev)

    def standing_accounts(self):
        return set()

    def get(self, rid):
        r = self.rows.get(rid)
        return json.loads(json.dumps(r)) if r else None

    def update(self, rid, expect, status, content):
        r = self.rows.get(rid)
        if not r or r["status"] != expect:
            return False
        r["status"], r["content"] = status, json.loads(json.dumps(content))
        return True


def rows():
    return [
        row("ev", "기관 공연", venue=""),
        row("rej", "구청 소식"),
        row("dup", "겨울 음악회"),
        row("art", "작가 개인전", role="artist"),
        row("noscreen", "사람 판단 글", bucket="human"),
        row("old", "지난 공연", start="", end=""),
    ]


def test_pending_only_screen_bucket():
    s = FakeStore(rows())
    out, line = sr.cmd_pending(s, fetch=lambda rid, urls: (None, None))
    got = {it["id"] for it in out["items"]}
    assert IDS["noscreen"] not in got and len(got) == 5 and out["total"] == 5
    assert all("poster_file" in it and "checks" in it for it in out["items"])


def test_validate_rejects_bad_input():
    assert sr.validate([])
    bad = [{"id": IDS["ev"], "decision": "publish", "reason": "x"},
           {"id": IDS["rej"], "decision": "reject", "reason": "x"},
           {"id": IDS["dup"], "decision": "duplicate", "reason": "x"},
           {"id": IDS["art"], "decision": "event", "reason": "x", "date_start": "2026-12-05"},
           {"id": IDS["old"], "decision": "event", "reason": "x", "venue": "어딘가"}]
    errs = " ".join(sr.validate(bad))
    for want in ("event·reject·duplicate", "code(", "dup_of", "함께 넣는다", "evidence"):
        assert want in errs, want


def test_save_moves_rows_and_undo(tmp_path, monkeypatch):
    monkeypatch.setattr(sr, "LOG_DIR", str(tmp_path))
    s = FakeStore(rows())
    decisions = [
        {"id": IDS["ev"], "decision": "event", "reason": "기관 정기공연", "venue": "김해문화의전당 마루홀",
         "title": "기관 정기 공연 〈겨울〉", "evidence": "📍 김해문화의전당 마루홀"},
        {"id": IDS["rej"], "decision": "reject", "code": "not_event", "reason": "구청 행정 소식"},
        {"id": IDS["dup"], "decision": "duplicate", "dup_of": EV_ID, "reason": "이미 공개된 겨울 음악회"},
        {"id": IDS["art"], "decision": "event", "reason": "작가 개인전"},
        {"id": IDS["old"], "decision": "event", "reason": "포스터 날짜", "date_start": "2026-11-01", "date_end": "2026-11-02",
         "evidence": "포스터 11.1~11.2"},
        {"id": IDS["noscreen"], "decision": "reject", "code": "other", "reason": "판별 대기가 아닌 줄"},
    ]
    ok, line = sr.cmd_save(s, "run1", decisions)
    assert ok, line
    r = s.rows
    assert r[IDS["ev"]]["status"] == "REVIEW" and r[IDS["ev"]]["content"]["review_bucket"] == "candidate"
    assert r[IDS["ev"]]["content"]["title"] == "기관 정기 공연 〈겨울〉"
    assert r[IDS["ev"]]["content"]["screen"]["changed"]["venue"] == ["", "김해문화의전당 마루홀"]
    assert r[IDS["rej"]]["status"] == "REJECTED" and r[IDS["rej"]]["content"]["rejected_reason_code"] == "not_event"
    assert r[IDS["rej"]]["content"]["rejected_by"] == "claude:screen"
    assert r[IDS["dup"]]["status"] == "DUPLICATE" and r[IDS["dup"]]["content"]["dup_of"] == EV_ID
    assert r[IDS["art"]]["content"]["review_bucket"] == "consent"
    assert r[IDS["old"]]["status"] == "EXPIRED"
    assert r[IDS["noscreen"]]["status"] == "REVIEW"   # 판별 대기가 아니면 건드리지 않는다
    assert "남은 판별 대기 0" in line
    log = sorted(os.listdir(tmp_path))[0]
    ok, line = sr.cmd_undo(s, os.path.join(tmp_path, log))
    assert ok and "되돌림 5" in line
    assert all(s.rows[IDS[k]]["status"] == "REVIEW" and s.rows[IDS[k]]["content"]["review_bucket"] == "screen"
               for k in ("ev", "rej", "dup", "art", "old"))


def test_validate_error_saves_nothing(tmp_path, monkeypatch):
    monkeypatch.setattr(sr, "LOG_DIR", str(tmp_path))
    s = FakeStore(rows())
    ok, line = sr.cmd_save(s, "run2", [{"id": IDS["ev"], "decision": "event", "reason": "x"},
                                       {"id": IDS["rej"], "decision": "reject", "reason": "코드 없음"}])
    assert not ok and s.rows[IDS["ev"]]["content"]["review_bucket"] == "screen"


def test_requeue_and_parts(tmp_path, monkeypatch):
    monkeypatch.setattr(sr, "LOG_DIR", str(tmp_path))
    rs = [row("ev", "a", bucket="human"), row("rej", "b", bucket="consent"),
          row("dup", "c", bucket="consent", consent_ask={"status": "sent"}),
          row("art", "d", bucket="candidate", publish_approved_at="2026-12-04T00:00:00Z"),
          row("noscreen", "e", bucket="human", review_moved_by="op", review_reason="admin_moved_from_candidate"),
          row("old", "f", bucket="human", screen={"decision": "event"})]
    s = FakeStore(rs)
    ok, line = sr.cmd_requeue(s)
    assert "2건" in line and all(r["content"]["review_bucket"] != "screen" for r in s.rows.values())
    ok, line = sr.cmd_requeue(s, apply=True)
    moved = {k for k in IDS if s.rows[IDS[k]]["content"]["review_bucket"] == "screen"}
    assert moved == {"ev", "rej"}
    parts = [sr.targets(s.review_rows(), (k, 2)) for k in (1, 2)]
    assert sorted(r["id"] for p in parts for r in p) == sorted([IDS["ev"], IDS["rej"]])
    log = [f for f in os.listdir(tmp_path) if f.startswith("requeue_")][0]
    ok, line = sr.cmd_undo(s, os.path.join(tmp_path, log))
    assert "되돌림 2" in line and s.rows[IDS["ev"]]["content"]["review_bucket"] == "human"


def test_informant_with_small_performer_goes_to_consent(tmp_path, monkeypatch):
    """2026-12-06 운영자 «사람판단도 1차적으로 선별이 되서 올라와야지 … 동의필요로 보내고 dm을 보내야지»"""
    monkeypatch.setattr(sr, "LOG_DIR", str(tmp_path))
    s = FakeStore([row("ev", "밴드 쇼케이스", role="informant"), row("rej", "누가 하는지 모름", role="informant")])
    bad = sr.validate([{"id": IDS["ev"], "decision": "event", "reason": "x", "performer": "pandagetdummy"},
                       {"id": IDS["rej"], "decision": "reject", "code": "other", "reason": "x", "performer": "@a", "performer_role": "group"}])
    errs = " ".join(bad)
    assert "«@계정»" in errs and "performer_role" in errs and "event 일 때만" in errs
    ok, line = sr.cmd_save(s, "run3", [
        {"id": IDS["ev"], "decision": "event", "reason": "pandagetdummy 정규앨범 발매 공연", "performer": "@pandagetdummy",
         "performer_role": "group"},
        {"id": IDS["rej"], "decision": "event", "reason": "공연자 계정이 글에 없음"}])
    assert ok, line
    c = s.rows[IDS["ev"]]["content"]
    assert c["review_bucket"] == "consent" and c["review_reason"] == "informant_needs_consent"
    assert c["ai_suggestion"]["performer"] == "@pandagetdummy" and c["ai_suggestion"]["account"] == "@x"
    assert s.rows[IDS["rej"]]["content"]["review_bucket"] == "human"
