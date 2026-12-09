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
