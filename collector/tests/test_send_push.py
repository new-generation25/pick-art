"""찜한 전시가 끝나기 7일 전(specs/035 FR-014), 찜한 공연이 끝난 다음 날(FR-016) 알림. DB 는 가짜. 실행(collector 폴더): python -m pytest tests/test_send_push.py -q"""
import os
import re
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from tools import send_push  # noqa: E402

TODAY = date(2027, 1, 4)   # 월요일(주말 요약이 끼지 않게)


class Query:
    def __init__(self, rows):
        self.rows = rows

    def select(self, *_):
        return self

    def range(self, a, b):
        self.rows = self.rows[a:b + 1]
        return self

    def execute(self):
        return type("R", (), {"data": self.rows})


class Fake:
    def __init__(self, **tables):
        self.t = tables
        self.read = set()

    def table(self, name):
        self.read.add(name)
        return Query(list(self.t.get(name, [])))


def run(event=None, sent=(), today=TODAY, **profile):
    e = {"id": "e1", "title": "겨울 전시", "venue": "미술관", "region": "김해", "category": "전시", "status": "PUBLISHED",
         "event_date_start": "2026-12-01", "event_date_end": "2027-01-11", **(event or {})}
    sb = Fake(profiles=[{"id": "u", "region": None, "push_favorites": True, **profile}], push_subscriptions=[{"user_id": "u"}],
              push_sent=[{"user_id": "u", "kind": k, "ref": "e1"} for k in sent], favorites=[{"user_id": "u", "event_id": "e1", "events": e}])
    return [(k, p["title"], p["body"]) for _, k, _, p in send_push.plan(sb, today)]


def test_seven_days_before():
    assert run() == [("favorite_ending", "7일 뒤 끝나요 «겨울 전시»", "미술관 · 찜한 전시가 1월 11일에 끝나요")]


def test_missed_day_is_caught_up_with_the_true_number():
    assert run(today=date(2027, 1, 6))[0][1].startswith("5일 뒤")
    assert run(today=date(2027, 1, 7)) == []
    assert run(today=date(2027, 1, 3)) == []


def test_once_per_event():
    assert run(sent=["favorite_ending"]) == []
    assert len(run(sent=["favorite_eve"])) == 1


def test_only_running_published_exhibitions():
    for bad in ({"category": "공연"}, {"status": "HIDDEN"}, {"event_date_start": "2027-01-06"}, {"event_date_end": None}, {"event_date_start": "미정"}):
        assert run(bad) == [], bad


def test_member_who_turned_favorites_off():
    assert run(push_favorites=False) == []


def test_eve_still_works():
    assert run({"event_date_start": "2027-01-05", "event_date_end": "2027-01-05", "category": "공연"})[0][0] == "favorite_eve"


# ── 찜한 공연이 끝난 다음 날 (FR-016)
def after(*shows, today=date(2027, 1, 4), sent=(), afternoon=True, faved="2027-01-02T03:00:00+00:00", **profile):
    """shows: (번호, 끝나는 날, 바꿀 값). 돌려주는 것: show_after 알림의 (행사 번호, 제목, 본문, 주소)"""
    favs = [{"user_id": "u", "event_id": i, "created_at": (o or {}).pop("faved", faved), "events": {
        "id": i, "title": f"연극 {i}", "venue": "소극장", "region": "부산", "category": "공연", "status": "PUBLISHED",
        "event_date_start": end, "event_date_end": end, **(o or {})}} for i, end, o in shows]
    sb = Fake(profiles=[{"id": "u", "region": None, "push_favorites": True, **profile}], push_subscriptions=[{"user_id": "u"}],
              push_sent=[{"user_id": "u", "kind": "show_after", "ref": r} for r in sent], favorites=favs)
    out = [(refs, p["title"], p["body"], p["url"]) for _, k, refs, p in send_push.plan(sb, today, afternoon=afternoon) if k == "show_after"]
    assert "stamps" not in sb.read   # 우표는 본인만 읽는다(FR-008)
    return out


def test_day_after_a_show():
    assert after(("a", "2027-01-03", None)) == [(["a"], "어제 공연 어땠어요?", "〈연극 a〉 · 보고 왔다면 우표첩에 남겨 보세요", "/events/a")]
    assert after(("a", "2027-01-02", None))[0][1] == "공연 어땠어요?"
    assert after(("a", "2027-01-01", {"faved": "2026-12-30T00:00:00+00:00"})) == []   # 사흘 뒤
    assert after(("a", "2027-01-04", None)) == []   # 오늘 끝나는 공연
    assert after(("a", "2027-01-03", None), afternoon=False) == []   # 오전 회차


def test_shows_are_bundled():
    out = after(("a", "2027-01-03", None), ("b", "2027-01-03", None))
    assert out == [(["a", "b"], "어제 공연 어땠어요?", "〈연극 a〉 외 1편 · 보고 왔다면 우표첩에 남겨 보세요", "/me#saved")]
    assert after(("a", "2027-01-02", None), ("b", "2027-01-03", None))[0][1:3] == ("공연 어땠어요?", "〈연극 b〉 외 1편 · 보고 왔다면 우표첩에 남겨 보세요")


def test_after_only_once_and_only_who_should_get_it():
    assert after(("a", "2027-01-03", None), sent=["a"]) == []
    assert after(("a", "2027-01-03", None), push_favorites=False) == []
    for bad in ({"category": "전시"}, {"category": "축제"}, {"status": "HIDDEN"}, {"event_date_end": "미정"},
                {"faved": "2027-01-03T15:30:00+00:00"},   # 한국 시각 1/4 00:30, 끝난 뒤에 찜함
                {"faved": None}):
        assert after(("a", "2027-01-03", bad)) == [], bad
    assert len(after(("a", "2027-01-03", {"faved": "2027-01-03T14:30:00.12345+00:00"}))) == 1   # 끝나는 날 밤 11시 반


def test_after_starts_when_stamps_are_kept_in_the_account():
    show = ("a", "2026-12-30", {"faved": "2026-12-20T00:00:00+00:00"})
    assert after(show, today=date(2026, 12, 31)) == []
    assert len(after(("a", "2026-12-31", {"faved": "2026-12-20T00:00:00+00:00"}), today=date(2027, 1, 1))) == 1
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    with open(os.path.join(root, "frontend", "src", "lib", "privacyVersion.ts"), encoding="utf-8") as f:
        assert re.search(r'STAMPS_EFFECTIVE = "([\d-]+)"', f.read()).group(1) == send_push.SHOW_AFTER_FROM.isoformat()
    with open(send_push.__file__, encoding="utf-8") as f:
        assert not re.search(r'table\(\s*["\']stamps', f.read())


class SentDb:
    """push_sent 에 적고 지우는 것만 흉내 낸다"""
    def __init__(self, users):
        self.sent, self.subs, self.f, self.name, self.op = set(), [{"id": u, "user_id": u, "endpoint": u, "p256dh": "x", "auth": "x", "fail_count": 0} for u in users], {}, "", ""

    def table(self, name):
        self.name, self.op, self.f = name, "", {}
        return self

    def select(self, *_): return self
    def range(self, a, b): return self
    def update(self, _): return self
    def delete(self): self.op = "delete"; return self
    def eq(self, k, v): self.f[k] = v; return self
    def in_(self, k, v): self.f[k] = v; return self

    def upsert(self, rows):
        self.sent |= {(r["user_id"], r["kind"], r["ref"]) for r in rows}
        return self

    def execute(self):
        if self.op == "delete" and self.name == "push_sent":
            self.sent -= {(self.f["user_id"], self.f["kind"], r) for r in self.f["ref"]}
        return type("R", (), {"data": self.subs if self.name == "push_subscriptions" else []})


def test_broken_connection_does_not_stop_others(monkeypatch):
    """진짜 연결로: 연결을 거절하면 다시 보낼 수 있게 기록을 지우고, 받은 뒤 답 없이 끊거나 늦으면 기록을 남긴다(두 번 보내지 않게)"""
    import socket
    import threading

    import pywebpush
    import requests

    srv = socket.create_server(("127.0.0.1", 0))   # 받고 나서 답 없이 끊는다
    closed = socket.create_server(("127.0.0.1", 0)); refused = closed.getsockname()[1]; closed.close()

    def take():
        c, _ = srv.accept()
        c.recv(65536)
        c.close()
    threading.Thread(target=take, daemon=True).start()

    def webpush(subscription_info, timeout=None, **_):
        assert timeout   # 답이 없는 서버에서 멈추지 않는다
        who = subscription_info["endpoint"]
        if who == "slow":
            raise requests.ReadTimeout("늦음")
        if who != "fine":
            requests.post(f"http://127.0.0.1:{refused if who == 'refused' else srv.getsockname()[1]}/", data=b"x", timeout=5)
    monkeypatch.setattr(pywebpush, "webpush", webpush)
    monkeypatch.setenv("VAPID_PRIVATE_KEY", "x")
    who = ["refused", "cut", "slow", "fine"]
    db = SentDb(who)
    assert send_push.send(db, [(w, "show_after", ["a"], {"title": "t", "body": "b"}) for w in who], dry=False) == (1, 3, 0)
    assert {u for u, _, _ in db.sent} == {"cut", "slow", "fine"}
    srv.close()
