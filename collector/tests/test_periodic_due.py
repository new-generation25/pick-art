"""periodic_due: 요일·주·월 일의 차례를 놓치면 다음 날 메운다(2026-12-12 운영자)."""
import os
import sys
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import periodic_due as pd  # noqa: E402


def _j(out, key):
    return next(x for x in out if x["key"] == key)


def test_on_slot_day_due_not_catch_up():
    out = pd.due(date(2026, 12, 9), {"source_weekly": "2026-12-02"})   # 수요일
    w = _j(out, "source_weekly")
    assert w["due"] and not w["catch_up"] and w["slot"] == "2026-12-09"


def test_missed_thursday_caught_up_next_day():
    # 12/10(목) 회차가 건너뜀 → 12/11(금)에 릴스·계정 숫자를 메운다
    st = {"reels": "2026-12-07", "account_stats": "2026-12-07"}
    out = pd.due(date(2026, 12, 11), st)
    assert _j(out, "reels")["due"] and _j(out, "reels")["catch_up"] and _j(out, "reels")["slot"] == "2026-12-10"
    # 메운 뒤에는 다음 차례(12/14 월)까지 다시 나오지 않는다
    st.update(reels="2026-12-11", account_stats="2026-12-11")
    assert not _j(pd.due(date(2026, 12, 12), st), "reels")["due"]
    assert _j(pd.due(date(2026, 12, 14), st), "reels")["due"]


def test_monthly_missed_partner_check_from_visits():
    # 12/2 첫 수요일 협약 순회를 안 함(마지막 방문 11/29) → 12/12 에도 due
    out = pd.due(date(2026, 12, 12), {"source_monthly": "2026-12-02", "source_weekly": "2026-12-09"}, visits_at="2026-11-29")
    p = _j(out, "partner_check")
    assert p["due"] and p["catch_up"] and p["slot"] == "2026-12-02"
    assert not _j(out, "source_monthly")["due"] and not _j(out, "source_weekly")["due"]
    s = pd.summary(date(2026, 12, 12), out)
    assert s["monthly"] == "예" and s["source"] == "none" and any("협약" in c for c in s["catch_up"])


def test_second_wednesday_not_monthly():
    out = pd.due(date(2026, 12, 9), {"source_monthly": "2026-12-02", "partner_check": "2026-12-02"})
    assert not _j(out, "source_monthly")["due"] and not _j(out, "partner_check")["due"]
    assert pd.summary(date(2026, 12, 9), out)["source"] == "weekly"


def test_done_records_and_monthly_covers_weekly(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(pd, "STATE", str(tmp_path / "s.json"))
    monkeypatch.setattr(pd, "load_state", lambda path=None: pd.json.load(open(pd.STATE)) if os.path.exists(pd.STATE) else {})
    monkeypatch.setattr(pd, "save_state", lambda st, path=None: pd.json.dump(st, open(pd.STATE, "w")))
    assert pd.main(["done", "source_monthly", "--date", "2026-12-13"]) == 0
    st = pd.json.load(open(pd.STATE))
    assert st == {"source_monthly": "2026-12-13", "source_weekly": "2026-12-13"}
    assert pd.main(["done", "nope"]) == 1
