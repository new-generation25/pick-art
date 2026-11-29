"""tools/auto_judge.py 대상 고르기·검사·저장·되돌리기 (가짜 DB). 실행: python -m pytest collector/tests -q"""
import json
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import auto_judge as aj  # noqa: E402

FUTURE = (datetime.now(aj.KST).date() + timedelta(days=10)).isoformat()
FUTURE2 = (datetime.now(aj.KST).date() + timedelta(days=12)).isoformat()
PAST = (datetime.now(aj.KST).date() - timedelta(days=3)).isoformat()


def uid(n):
    return f"00000000-0000-0000-0000-{n:012d}"


class FakeStore:
    def __init__(self, rows, reqs=None, events=None):
        self.rows = {r["id"]: json.loads(json.dumps(r)) for r in rows}
        self.reqs = {q["id"]: dict(q) for q in (reqs or [])}
        self.ev = events or []

    def open_requests(self):
        return sorted([dict(q) for q in self.reqs.values() if q["status"] in ("queued", "running")], key=lambda q: q["requested_at"])

    def request(self, rid):
        return dict(self.reqs[rid]) if rid in self.reqs else None

    def set_request(self, rid, expect, fields):
        q = self.reqs.get(rid)
        if not q or q["status"] != expect:
            return False
        q.update(fields)
        return True

    def review_rows(self):
        return [json.loads(json.dumps(r)) for r in self.rows.values() if r["status"] == "REVIEW"]

    def events(self):
        return list(self.ev)

    def placeholder_shas(self):
        return {"badsha"}

    def get(self, rid):
        r = self.rows.get(rid)
        return json.loads(json.dumps(r)) if r else None

    def update(self, rid, expect, status, content):
        r = self.rows.get(rid)
        if not r or r["status"] != expect:
            return False
        r["status"], r["content"] = status, content
        return True


def row(n, bucket, start=FUTURE, end=FUTURE2, status="REVIEW", **c):
    return {"id": uid(n), "status": status, "source": "instagram", "source_url": f"https://www.instagram.com/p/{n}/",
            "image_urls": [f"https://x/{n}.webp"], "collected_at": f"2026-11-2{n % 10}",
            "content": {"title": f"행사 {n}", "review_bucket": bucket, "description": "본문",
                        "ai_suggestion": {"date_start": start, "date_end": end, "region": "창원"}, **c}}


REQ = {"id": "11111111-1111-1111-1111-111111111111", "status": "queued", "requested_at": "2026-11-29T00:00:00+00:00"}
no_fetch = lambda rid, urls: (None, None)  # noqa: E731


def test_pending_picks_request_and_targets():
    rows = [row(1, "candidate"), row(2, "human"), row(3, "consent"),
            row(4, "candidate", publish_approved_at="2026-11-29T01:00:00+00:00"),  # 승인 대기 → 대상 아님
            row(5, "human", status="REJECTED")]
    s = FakeStore(rows, [REQ])
    out, line = aj.cmd_pending(s, fetch=no_fetch)
    assert s.reqs[REQ["id"]]["status"] == "running"
    assert [i["id"] for i in out["items"]] == [uid(1), uid(2), uid(3)]
    assert out["request"]["total_targets"] == 3
    assert "대상 3건" in line


def test_pending_none_and_stale():
    s = FakeStore([row(1, "candidate")])
    out, line = aj.cmd_pending(s, fetch=no_fetch)
    assert out == {"request": None} and "요청 없음" in line
    old = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
    s = FakeStore([row(1, "candidate")], [{**REQ, "status": "running", "started_at": old},
                                          {"id": uid(99), "status": "queued", "requested_at": "2026-11-29T02:00:00+00:00"}])
    out, _ = aj.cmd_pending(s, fetch=no_fetch)
    assert s.reqs[REQ["id"]]["status"] == "failed"
    assert out["request"]["id"] == uid(99)


def test_pending_busy_when_running():
    started = datetime.now(timezone.utc).isoformat()
    s = FakeStore([row(1, "candidate")], [{**REQ, "status": "running", "started_at": started}])
    out, line = aj.cmd_pending(s, fetch=no_fetch)
    assert out["request"] is None and "진행 중" in line


def test_checks_ended_dup_placeholder():
    ev = [{"id": "e1", "title": "연극 <행사 1>", "event_date_start": FUTURE, "event_date_end": FUTURE2}]
    it = aj.item_of(row(1, "human", start=PAST, end=PAST), ev, {"badsha"}, fetch=lambda rid, u: ("p.jpg", "badsha"))
    assert it["checks"]["ended"] and it["checks"]["placeholder_poster"] and it["checks"]["has_poster"]
    it = aj.item_of(row(1, "human"), ev, set(), fetch=no_fetch)
    assert it["checks"]["dup_candidates"][0]["id"] == "e1" and not it["checks"]["has_poster"]


def test_validate():
    ok = [{"id": uid(1), "decision": "hold", "reason": "날짜 불명"}]
    assert aj.validate(ok) == []
    bad = [{"id": "x", "decision": "maybe", "reason": "", "foo": 1, "date_start": "2026-12-01"}]
    errs = " ".join(aj.validate(bad))
    for part in ("uuid", "decision", "reason", "모르는 키", "함께", "evidence"):
        assert part in errs
    assert aj.validate([]) and aj.validate([ok[0], ok[0]])


def run_save(rows, decisions):
    s = FakeStore(rows, [{**REQ, "status": "running"}])
    ok, line = aj.cmd_save(s, REQ["id"], decisions)
    return s, ok, line


def test_save_publish_reject_hold(tmp_path, monkeypatch):
    monkeypatch.setattr(aj, "LOG_DIR", str(tmp_path))
    rows = [row(1, "candidate"), row(2, "human", start="", end=""), row(3, "human")]
    s, ok, line = run_save(rows, [
        {"id": uid(1), "decision": "publish", "reason": "공식 계정·날짜·장소·포스터 확인", "official_url": "https://kopis.or.kr/x"},
        {"id": uid(2), "decision": "publish", "reason": "포스터에 날짜", "date_start": FUTURE, "date_end": FUTURE2, "evidence": "12.9(수)~12.11"},
        {"id": uid(3), "decision": "reject", "reason": "행사 안내가 아닌 후기 글"},
    ])
    assert ok, line
    c1 = s.rows[uid(1)]["content"]
    assert c1["publish_approved_by"] == aj.BY and c1["auto_judge"]["decision"] == "publish" and c1["auto_judge"]["official_url"]
    c2 = s.rows[uid(2)]["content"]
    assert c2["ai_suggestion"]["date_start"] == FUTURE and c2["dates_set_by_claude"]["evidence"]
    assert s.rows[uid(3)]["status"] == "REJECTED" and s.rows[uid(3)]["content"]["rejected_reason"].startswith(aj.PREFIX)
    q = s.reqs[REQ["id"]]
    assert q["status"] == "done" and q["summary"]["publish"] == 2 and q["summary"]["reject"] == 1


def test_save_guards(tmp_path, monkeypatch):
    monkeypatch.setattr(aj, "LOG_DIR", str(tmp_path))
    rows = [row(1, "consent"), row(2, "human", start="", end=""), row(3, "candidate", start=PAST, end=PAST),
            row(4, "candidate", status="REJECTED"), row(5, "human", publish_approved_at="2026-11-29T01:00:00+00:00")]
    s, ok, line = run_save(rows, [{"id": uid(i), "decision": "publish", "reason": "r"} for i in range(1, 6)])
    assert ok, line
    c1 = s.rows[uid(1)]["content"]
    assert c1["auto_judge"]["decision"] == "hold" and "동의" in c1["auto_judge"]["note"] and "publish_approved_at" not in c1
    assert s.rows[uid(2)]["content"]["auto_judge"]["decision"] == "hold"
    assert s.rows[uid(3)]["status"] == "REJECTED"
    assert s.rows[uid(4)]["status"] == "REJECTED" and "auto_judge" not in s.rows[uid(4)]["content"]
    assert "auto_judge" not in s.rows[uid(5)]["content"]
    assert s.reqs[REQ["id"]]["summary"]["skipped"] == 2


def test_save_refuses_bad_or_closed():
    s, ok, line = run_save([row(1, "candidate")], [{"id": uid(1), "decision": "publish"}])
    assert not ok and "검사 실패" in line and s.reqs[REQ["id"]]["status"] == "running"
    s = FakeStore([row(1, "candidate")], [{**REQ, "status": "done"}])
    ok, line = aj.cmd_save(s, REQ["id"], [{"id": uid(1), "decision": "hold", "reason": "r"}])
    assert not ok and "저장 안 함" in line


def test_undo(tmp_path, monkeypatch):
    monkeypatch.setattr(aj, "LOG_DIR", str(tmp_path))
    s, ok, _ = run_save([row(1, "candidate"), row(2, "human")], [
        {"id": uid(1), "decision": "reject", "reason": "경남 밖"},
        {"id": uid(2), "decision": "hold", "reason": "확인 필요"}])
    log = next(tmp_path.iterdir())
    ok, line = aj.cmd_undo(s, str(log))
    assert ok and "되돌림 2" in line
    assert s.rows[uid(1)]["status"] == "REVIEW" and "auto_judge" not in s.rows[uid(1)]["content"]
    assert "auto_judge" not in s.rows[uid(2)]["content"]


def test_publish_without_region_holds(tmp_path, monkeypatch):
    monkeypatch.setattr(aj, "LOG_DIR", str(tmp_path))
    r = row(1, "candidate")
    r["content"]["ai_suggestion"].pop("region")
    s, ok, _ = run_save([r], [{"id": uid(1), "decision": "publish", "reason": "r"}])
    c = s.rows[uid(1)]["content"]
    assert ok and c["auto_judge"]["decision"] == "hold" and "경남" in c["auto_judge"]["note"] and "publish_approved_at" not in c


def test_item_carries_operator_comments_only():
    """자동판단은 운영자 코멘트를 먼저 읽는다(2026-11-29) — 세션·자동판단 처리 기록은 빼고 넘긴다"""
    notes = [{"at": "2026-11-29T08:45", "by": "pick.art.pica@gmail.com", "text": "행사모음은 우리가 다루지 않음"},
             {"at": "2026-11-29T09:00", "by": "세션: 피카 데이터", "text": "[처리] 다루지 않음으로 뺌"},
             {"at": "2026-11-29T09:10", "by": "claude:auto_judge", "text": "보류: 포스터 없음"},
             {"at": "2026-11-29T09:20", "by": "pick.art.pica@gmail.com", "text": "  "}]
    it = aj.item_of(row(1, "candidate", admin_notes=notes), [], set(), fetch=no_fetch)
    assert it["operator_comments"] == [{"at": "2026-11-29T08:45", "text": "행사모음은 우리가 다루지 않음"}]
    assert aj.item_of(row(2, "candidate"), [], set(), fetch=no_fetch)["operator_comments"] == []
