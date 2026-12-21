"""tools/insta_queue.py 자동 배정 (specs/032, 운영자 12/5 «자동 배정, 바꿀 수 있게»). 실행: python -m pytest collector/tests -q"""
import os
import sys
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import insta_queue as iq  # noqa: E402

T = date(2026, 12, 5)
NOW = iq.datetime(2026, 12, 9, 15, 0, tzinfo=iq.KST)


def test_split_rows_time_goes_to_schedule_others_post_now():
    """그 시각(없으면 기본 11시)이 뒤면 Business Suite 예약(앞날도), 지났으면 오늘 것만 바로(운영자 12/9 «업로드 시간도 설정», «기본설정 오전11시»)"""
    rows = [r("a", status="approved", planned_date="2026-12-09"),                         # 시각 없음 → 11시 지남 → 바로(late)
            r("b", status="approved", planned_date="2026-12-09", planned_time="17:30"),   # 오늘 뒤 시각 → 예약
            r("c", status="approved", planned_date="2026-12-09", planned_time="12:00"),   # 지난 시각 → 바로(late)
            r("d", status="approved", planned_date="2026-12-10", planned_time="09:00"),   # 내일 시각 → 미리 예약
            r("e", status="approved", planned_date="2026-12-09", planned_time="15:10"),   # 20분 안 → 바로(late)
            r("f", status="approved", planned_date="2026-12-10")]                         # 내일·시각 없음 → 내일 11시 예약
    now_rows, sched = iq.split_rows(rows, NOW)
    assert [x["id"] for x in now_rows] == ["a", "c", "e"]
    assert [x["id"] for x in sched] == ["b", "d", "f"]   # 예약 시각 순
    assert all(x.get("late") for x in now_rows)


def test_no_time_before_11_is_scheduled_at_11():
    morning = iq.datetime(2026, 12, 9, 9, 50, tzinfo=iq.KST)
    now_rows, sched = iq.split_rows([r("a", status="approved", planned_date="2026-12-09")], morning)
    assert not now_rows and iq.planned_at(sched[0]).isoformat() == "2026-12-09T11:00:00+09:00"


def test_arrange_keeps_approval_when_moving_day():
    """제작 요청으로 바로 승인된 자동 배정 줄은 날을 옮겨도 승인이 풀리지 않는다(운영자 12/9)"""
    rows = [r("ok", status="approved", planned_date="2026-12-01")]   # 지난 날 → 다시 배정
    ch = dict(iq.arrange(rows, T, {"eok": ("2026-12-01", "2026-12-31")}))
    assert ch["ok"]["status"] == "approved" and ch["ok"]["planned_date"] == "2026-12-05"


def test_operator_request_flag_and_pick_why():
    assert iq.operator_requested(None, "e1", {"operator_request": "운영자 메모 12/9"}) == "운영자 메모 12/9"
    assert iq.operator_requested(None, "e1", {}, "운영자 선택(2026-12-09: 메모)").startswith("운영자 선택")


def test_planned_at_is_kst():
    at = iq.planned_at({"planned_date": "2026-12-10", "planned_time": "14:30"})
    assert at.isoformat() == "2026-12-10T14:30:00+09:00"
    assert iq.planned_at({"planned_date": "2026-12-10", "planned_time": None}).isoformat() == "2026-12-10T11:00:00+09:00"
    assert iq.planned_at({"planned_date": None}) is None


def r(i, src="@a", kind="feed", **kw):
    base = {"id": i, "event_id": "e" + i, "kind": kind, "status": "queued", "assigned_by": "auto",
            "source_account": src, "planned_date": None, "created_at": i}
    base.update(kw)
    return base


def got(changes):
    return {i: (u["planned_date"], u["slot"], u["status"]) for i, u in changes}


def test_daily_cap_8_moves_ninth_to_next_day():
    rows = [r(f"{n:02d}", src=f"@s{n}") for n in range(9)]
    ends = {x["event_id"]: ("2026-12-01", "2026-12-31") for x in rows}
    g = got(iq.arrange(rows, T, ends))
    days = sorted(v[0] for v in g.values())
    assert days.count("2026-12-05") == 8 and days.count("2026-12-06") == 1


def test_same_source_one_feed_per_7_days():
    rows = [r("1", src="@corner"), r("2", src="@corner")]
    ends = {"e1": (None, "2026-12-31"), "e2": (None, "2026-12-31")}
    g = got(iq.arrange(rows, T, ends))
    assert g["1"][0] == "2026-12-05" and g["2"][0] == "2026-12-12"


def test_history_blocks_source_and_ended_event_goes_to_hold():
    rows = [r("1", src="@corner"), r("2", src="@b")]
    ends = {"e1": (None, "2026-12-08"), "e2": (None, "2026-12-04")}
    g = dict(iq.arrange(rows, T, ends, history=[("2026-12-03", "@corner")]))
    assert g["1"]["status"] == "hold" and "같은 출처" in g["1"]["skipped_reason"]
    assert g["2"]["status"] == "hold"


def test_operator_assigned_rows_stay_and_take_slots():
    fixed = [r(f"m{n}", src=f"@m{n}", assigned_by="운영자", planned_date="2026-12-05", slot=n + 1) for n in range(8)]
    rows = fixed + [r("x", src="@x")]
    ends = {x["event_id"]: (None, "2026-12-31") for x in rows}
    ch = got(iq.arrange(rows, T, ends))
    assert set(ch) == {"x"} and ch["x"][0] == "2026-12-06"


def test_urgent_first_and_after_run_starts_tomorrow():
    rows = [r("late", src="@l", created_at="1"), r("soon", src="@s", created_at="2")]
    ends = {"elate": (None, "2026-12-31"), "esoon": (None, "2026-12-06")}
    ch = iq.arrange(rows, T, ends, start_day=date(2026, 12, 6))
    assert [i for i, _ in ch] == ["soon", "late"]
    assert all(u["planned_date"] == "2026-12-06" for _, u in ch)


def test_stories_cap_5_and_no_source_rule():
    rows = [r(f"s{n}", src="@same", kind="story") for n in range(6)]
    ends = {x["event_id"]: (None, "2026-12-31") for x in rows}
    days = [u["planned_date"] for _, u in iq.arrange(rows, T, ends)]
    assert days.count("2026-12-05") == 5 and days.count("2026-12-06") == 1


def test_consent_type_and_urgency_text():
    assert iq.consent_type("상시 동의 @corner_theater") == "standing"
    assert iq.consent_type("허락 @a (2026-12-05)") == "temporary"
    assert iq.consent_type("운영자 선택(2026-12-05: 올려)") == "operator_pick"
    assert iq.consent_type("운영자가 직접 등록한 행사") == "manual"
    assert iq.priority_info({"event_date_start": "2026-12-08"}, T)[0] == "시작 D-3"
    assert iq.priority_info({"event_date_start": "2026-12-01", "event_date_end": "2026-12-06"}, T)[0] == "진행 중 · 종료 D-1"


def test_posted_rows_fill_the_day():
    posted = [r(f"p{n}", src=f"@p{n}", status="posted", planned_date="2026-12-05", posted_at="2026-12-05T10:00:00+09:00") for n in range(9)]
    rows = posted + [r("new", src="@new")]
    ends = {x["event_id"]: (None, "2026-12-31") for x in rows}
    ch = got(iq.arrange(rows, T, ends))
    assert set(ch) == {"new"} and ch["new"][0] == "2026-12-06"


def test_auto_row_on_full_day_is_moved():
    posted = [r(f"p{n}", src=f"@p{n}", status="posted", planned_date="2026-12-05") for n in range(8)]
    rows = posted + [r("old", src="@o", planned_date="2026-12-05", slot=1)]
    ends = {x["event_id"]: (None, "2026-12-31") for x in rows}
    ch = got(iq.arrange(rows, T, ends))
    assert ch["old"][0] == "2026-12-06"


def test_auto_row_with_room_stays():
    rows = [r("a", src="@a", planned_date="2026-12-07", slot=1)]
    assert iq.arrange(rows, T, {"ea": (None, "2026-12-31")}) == []


# ---------- 피드 간격(운영자 12/21 «시간차를 두고 올려야지. 2시간 정도 기준») ----------
def _t1221(h, m=0):
    return iq.datetime(2026, 12, 21, h, m, tzinfo=iq.KST)


def _q(i, start, end=None, **kw):
    return r(i, src="@" + i, status="approved", planned_date="2026-12-21", planned_time="11:00", event_start=start, event_end=end or start, **kw)


def _space(rows, now):
    return {i: (u["planned_date"][8:], u["planned_time"]) for i, u in iq.space_feed(rows, now, {})}


REAL = [_q("raik", "2026-12-28"), _q("annyeong", "2026-12-31"), _q("junkies", "2027-01-16"), _q("sijeol", "2026-12-19", "2027-02-21"),
        _q("cinema", "2026-12-24"), _q("cineflu", "2026-12-01", "2026-12-26")]
NOKID = r("nokid", src="@nokid", status="posted", planned_date="2026-12-21", posted_at="2026-12-21T05:00:00+00:00")   # 14:00 예약


def test_1221_late_cards_do_not_go_up_at_once():
    """12/21 실제: 11:00 카드 6건을 12:43 에 게시 회차가 집었다(14:00 예약 하나) → 지금 올리는 것 없이 2시간 간격, 넘치면 다음 날"""
    assert _space(REAL + [NOKID], _t1221(12, 43)) == {
        "cinema": ("21", "16:00"), "cineflu": ("21", "18:00"), "raik": ("21", "20:00"),
        "annyeong": ("22", "10:00"), "junkies": ("22", "12:00"), "sijeol": ("22", "14:00")}


def test_late_card_is_never_posted_now():
    """운영자 12/21 «원래 프로세스는 예약을 등록하는 거잖아» — 시각이 지난 카드는 하나뿐이어도 새 시각으로 예약한다"""
    assert _space(REAL[:3], _t1221(12, 43)) == {"raik": ("21", "14:00"), "annyeong": ("21", "16:00"), "junkies": ("21", "18:00")}
    # 어제 못 올린 승인 줄도 오늘 새 시각을 잡는다. 행사가 끝났으면 그대로(올리지 않음)
    assert _space([dict(REAL[0], planned_date="2026-12-20")], _t1221(12, 43)) == {"raik": ("21", "14:00")}
    assert _space([dict(_q("old", "2026-12-20"), planned_date="2026-12-20")], _t1221(12, 43)) == {}


class _FakeQ:
    def __init__(self, db, table): self.db, self.t, self.f, self.u = db, table, [], None
    def select(self, *a): return self
    def limit(self, *a): return self
    def order(self, *a, **k): return self
    @property
    def not_(self): return self
    def update(self, u): self.u = u; return self
    def _w(self, fn): self.f.append(fn); return self
    def eq(self, c, v): return self._w(lambda x: x.get(c) == v)
    def neq(self, c, v): return self._w(lambda x: x.get(c) != v)
    def gt(self, c, v): return self._w(lambda x: (x.get(c) or "") > v)
    def lte(self, c, v): return self._w(lambda x: False)
    def is_(self, *a): return self
    def in_(self, c, v): return self._w(lambda x: x.get(c) in v)
    def execute(self):
        rows = [x for x in self.db.get(self.t, []) if all(f(x) for f in self.f)]
        if self.u:
            for x in rows: x.update(self.u)
        return type("R", (), {"data": [dict(x) for x in rows]})()


class _FakeSb:
    def __init__(self, rows, asked=None):
        ids = [x["id"] for x in rows] if asked is None else asked
        reqs = [i if isinstance(i, dict) else {"queue_id": i, "status": "pending"} for i in ids]
        self.db = {iq.TABLE: rows, "insta_now_requests": [dict(q, kind="schedule") for q in reqs]}
    def table(self, t): return _FakeQ(self.db, t)


def test_today_gives_only_schedule_and_prepare_never_says_now(monkeypatch):
    rows = [dict(x) for x in REAL + [NOKID]]
    sb = _FakeSb(rows)
    out = iq.today_rows(sb, now=_t1221(12, 43))
    assert out["feed"] == [] and out["story"] == [] and out["no_slot"] == []
    assert [(x["id"], x["schedule_at"][8:16]) for x in out["schedule"]] == [
        ("cinema", "21T16:00"), ("cineflu", "21T18:00"), ("raik", "21T20:00"), ("annyeong", "22T10:00"), ("junkies", "22T12:00"), ("sijeol", "22T14:00")]
    assert len(out["respaced"]) == 6
    # 행사가 이미 끝나 잡을 시각이 없는 줄: prepare 는 ok:false (바로 올리라고 하지 않는다)
    gone = _FakeSb([dict(_q("gone", "2020-01-01"), planned_date="2020-01-01")])
    assert iq.prepare(gone, "gone")["ok"] is False


def test_only_cards_with_schedule_request_are_booked():
    """운영자 12/21 «승인하고 넘기구 시간을 수정하려고 했지 … 시간 수정, 예약 등록 후에 올리는 거잖아»"""
    # 승인만 한 6건: 예약할 것 없음, 시각도 그대로
    sb = _FakeSb([dict(x) for x in REAL + [NOKID]], asked=[])
    out = iq.today_rows(sb, now=_t1221(12, 43))
    assert out["schedule"] == [] and out["respaced"] == [] and out["no_slot"] == []
    assert len(out["not_requested"]) == 6
    assert all(x["planned_time"] == "11:00" for x in sb.db[iq.TABLE] if x["id"] != "nokid")
    p = iq.prepare(sb, "cinema")
    assert p["ok"] is False and "예약 등록하기" in p["reason"]
    # 하나만 누르면 그것만. 처리 중(running)·끝난(done)·그냥 실패한 요청은 회차가 하지 않고, 로그인이 풀려 넘긴 것은 한다
    sb = _FakeSb([dict(x) for x in REAL + [NOKID]], asked=[
        {"queue_id": "cinema", "status": "pending"}, {"queue_id": "raik", "status": "running"}, {"queue_id": "sijeol", "status": "done"},
        {"queue_id": "junkies", "status": "failed", "result": "작업이 차단됨"}, {"queue_id": "cineflu", "status": "failed", "result": "로그인이 풀려 … 다음 회차(10:00·16:00)가 대신 처리"}])
    out = iq.today_rows(sb, now=_t1221(12, 43))
    assert [x["id"] for x in out["schedule"]] == ["cinema", "cineflu"]
    assert {x["id"] for x in out["not_requested"]} == {"annyeong", "junkies", "sijeol"}


def test_same_time_cards_spread_and_result_is_stable():
    """10시 회차: 모두 11:00 이면 하나만 11:00, 나머지는 13시부터. 다시 돌려도 바뀌지 않는다"""
    rows = [dict(x) for x in REAL[:4]]
    first = iq.space_feed(rows, _t1221(10, 5), {})
    assert {i: u["planned_time"] for i, u in first} == {"annyeong": "13:00", "junkies": "15:00", "sijeol": "17:00"}
    for i, u in first:
        next(x for x in rows if x["id"] == i).update(u)
    assert iq.space_feed(rows, _t1221(10, 6), {}) == []


def test_operator_times_an_hour_apart_are_kept():
    rows = [dict(REAL[0], planned_time="18:00"), dict(REAL[1], planned_time="19:00")]
    assert iq.space_feed(rows, _t1221(12, 0), {}) == []


def test_moving_day_respects_event_end_cap_and_same_source():
    last = _q("today", "2026-12-21")                      # 오늘 끝나는 행사 → 다음 날로 못 감
    busy = [r(f"p{h}", src=f"@p{h}", status="posted", planned_date="2026-12-21", posted_at=f"2026-12-21T{h - 9:02d}:00:00+00:00") for h in (17, 19)]
    assert _space([last] + busy, _t1221(17, 40)) == {"today": ("21", "21:00")}
    assert _space([last] + busy, _t1221(17, 20)) == {"today": ("21", "21:00")}
    more = busy + [r("p21", src="@p21", status="posted", planned_date="2026-12-21", posted_at="2026-12-21T12:00:00+00:00")]
    assert _space([last] + more, _t1221(17, 20)) == {"today": ("21", "18:00")}   # 2시간 자리가 없으면 한 시간 간격이라도 오늘
    same = r("s", src="@raik", status="posted", planned_date="2026-12-23", posted_at="2026-12-23T02:00:00+00:00")
    assert _space([REAL[0], same], _t1221(22, 0)) == {}   # 같은 출처가 막아 옮길 날이 행사 전까지 없음 → 그대로
    assert _space([REAL[0]], _t1221(22, 0)) == {"raik": ("22", "10:00")}


def test_stories_and_unapproved_are_untouched():
    assert iq.space_feed([dict(REAL[0], kind="story"), dict(REAL[1], status="queued")], _t1221(12, 43), {}) == []
