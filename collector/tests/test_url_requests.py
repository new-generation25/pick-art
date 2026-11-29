"""tools/url_requests.py 대상 고르기·바로 닫기·검사·저장 (가짜 DB, 공개 단계는 가짜). 실행: python -m pytest collector/tests -q"""
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import url_requests as ur  # noqa: E402

TODAY = datetime.now(ur.KST).date()
F10 = (TODAY + timedelta(days=10)).isoformat()
F12 = (TODAY + timedelta(days=12)).isoformat()
F90 = (TODAY + timedelta(days=90)).isoformat()
PAST = (TODAY - timedelta(days=3)).isoformat()
NOW = datetime.now(timezone.utc)


def req(i, url, status="queued", due=-60, **kw):
    return {"id": f"r{i}", "url": url, "status": status, "due_at": (NOW + timedelta(seconds=due)).isoformat(), "created_at": f"2026-11-29T0{i}:00:00Z",
            "started_at": kw.pop("started_at", None), **kw}


class FakeStore:
    def __init__(self, reqs, events=None, raws=None, paused=()):
        self.reqs = {r["id"]: dict(r) for r in reqs}
        self.events = events or {}     # url → event
        self.raws = raws or {}         # url → raw
        self.paused = set(paused)
        self.reports, self.credits = [], []

    def stale_running(self, before):
        return [r for r in self.reqs.values() if r["status"] == "running" and (r.get("started_at") or "") < before]

    def due(self, now_iso, limit):
        return sorted([dict(r) for r in self.reqs.values() if r["status"] == "queued" and r["due_at"] <= now_iso], key=lambda r: r["created_at"])[:limit]

    def get(self, rid):
        return dict(self.reqs[rid]) if rid in self.reqs else None

    def set(self, rid, expect, fields):
        if rid not in self.reqs or self.reqs[rid]["status"] != expect:
            return False
        self.reqs[rid].update(fields); return True

    def published_by_url(self, url):
        return self.events.get(url)

    def raw_by_url(self, url):
        return self.raws.get(url)

    def paused_hosts(self):
        return self.paused

    def close_report(self, report_id, event_id, title):
        self.reports.append((report_id, event_id))

    def set_credit(self, event_id, credit):
        self.credits.append((event_id, credit))


EV = {"title": "겨울 음악회", "category": "공연", "region": "김해", "venue": "김해문화의전당 누리홀", "start": F10, "end": F12,
      "image": "https://www.gasc.or.kr/poster.jpg", "source": "김해문화의전당", "evidence": "공연 안내 페이지 본문·포스터"}


def test_pending_picks_due_only_and_closes_auto():
    s = FakeStore([
        req(1, "https://www.gasc.or.kr/a"),
        req(2, "https://www.gasc.or.kr/later", due=3600),                        # 아직 처리 시각 전
        req(3, "https://www.instagram.com/p/abc/"),                              # SNS → 보류
        req(4, "https://busandabom.net/play/view.nm?x=1"),                       # 쉬는 출처 → 보류
        req(5, "https://www.gasc.or.kr/old"),                                    # 이미 공개 → done
        req(6, "https://x.test/stale", status="running", started_at=(NOW - timedelta(hours=3)).isoformat()),
    ], events={"https://www.gasc.or.kr/old": {"id": "e1", "title": "있는 행사", "status": "PUBLISHED"}}, paused={"busandabom.net"})
    out = ur.pending(s, now=NOW)
    assert [i["id"] for i in out["items"]] == ["r1"]
    assert s.reqs["r1"]["status"] == "running" and s.reqs["r2"]["status"] == "queued"
    assert {a["id"]: a["status"] for a in out["auto"]} == {"r3": "held", "r4": "held", "r5": "done"}
    assert s.reqs["r5"]["result"]["event_id"] == "e1"
    assert s.reqs["r6"]["status"] == "failed"


def test_validate():
    today = TODAY.isoformat()
    assert ur.validate([{"id": "r1", "decision": "publish", "reason": "확인", "event": EV}], today) == []
    bad = ur.validate([
        {"id": "r1", "decision": "publish", "reason": "x", "event": {**EV, "region": "경남"}},
        {"id": "r2", "decision": "publish", "reason": "x", "event": {**EV, "start": PAST, "end": PAST}},
        {"id": "r3", "decision": "publish", "reason": "x", "event": {**EV, "image": ""}},
        {"id": "r4", "decision": "hold", "reason": ""},
        {"id": "r5", "decision": "approve", "reason": "x"},
    ], today)
    joined = " / ".join(bad)
    for frag in ["r1: region", "r2: 이미 끝난", "r3: event.image", "r4: reason", "r5: decision"]:
        assert frag in joined, frag


def test_save_publish_hold_and_report():
    url = "https://www.gasc.or.kr/a"
    s = FakeStore([req(1, url, status="running", report_id="rep1", tip_credit="김해러버"), req(2, "https://b.test/x", status="running")])
    ran = []

    def fake_pipeline(path, today):
        ran.append(path)
        s.events[url] = {"id": "e9", "title": "겨울 음악회", "status": "PUBLISHED"}   # 공개 단계가 행사를 만든 것으로
        return ["ok"]
    out = ur.save(s, [{"id": "r1", "decision": "publish", "reason": "누리집 확인", "event": EV},
                      {"id": "r2", "decision": "hold", "reason": "날짜가 원문에 없음"}], pipeline=fake_pipeline)
    assert out["ok"] and out["publish"] == 1 and out["held"] == 1
    assert ran and s.reqs["r1"]["status"] == "done" and s.reqs["r1"]["result"]["event_id"] == "e9"
    assert s.reports == [("rep1", "e9")] and s.credits == [("e9", "김해러버")]
    assert s.reqs["r2"]["status"] == "held" and s.reqs["r2"]["result"]["reason"] == "날짜가 원문에 없음"
    os.remove(ran[0])


def test_save_poster_hold_reason_and_not_running():
    url = "https://www.gasc.or.kr/a"
    s = FakeStore([req(1, url, status="running"), req(2, "https://b.test/y")])
    s.raws[url] = {"id": "raw1", "status": "COLLECTED", "content": {"publish_hold": {"reason": "no_poster"}}}
    out = ur.save(s, [{"id": "r2", "decision": "hold", "reason": "x"}], pipeline=lambda p, t: [])
    assert not out["ok"] and "running 이 아님" in out["errors"][0]
    paths = []
    out = ur.save(s, [{"id": "r1", "decision": "publish", "reason": "x", "event": EV}], pipeline=lambda p, t: paths.append(p) or [])
    assert s.reqs["r1"]["status"] == "held" and "포스터 없음" in s.reqs["r1"]["result"]["reason"]
    os.remove(paths[0])


def test_outcome_later_event_is_done():
    url = "https://www.gasc.or.kr/far"
    s = FakeStore([])
    s.raws[url] = {"id": "raw2", "status": "COLLECTED", "content": {}}
    o = ur.outcome(s, url, F90, TODAY.isoformat())
    assert o["status"] == "done" and "60일 뒤" in o["result"]["reason"]
