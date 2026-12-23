"""계정별 DM 기록(dm_contacts) — 관리자 «동의 필요» 표시 (2026-12-23 운영자 «이전에 dm을 보냈는데 왜 보낸걸로 표시가 안돼»)"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import insta_state as S  # noqa: E402


def row(acc, code, status, date="2026-12-05", channel="DM", **kw):
    return {"account": acc, "post_url": f"https://www.instagram.com/p/{code}/", "status": status, "date": date, "channel": channel, "event": "행사", **kw}


def test_state_per_account():
    got = S.dm_contacts([
        row("@wait", "A1", "sent"), row("@wait", "A2", "sent", "2026-12-09", reply="감사합니다"),
        row("@ok", "B1", "yes"), row("@ok", "B2", "sent", "2026-12-10"),
        row("@blocked", "C1", "failed"), row("@said_no", "D1", "no"),
        row("@gone", "E1", "no", withdrawn="2026-12-01"),
        row("@comment_only", "F1", "sent", channel="comment"),
        row("@Upper", "G1", "sent", no_dm=True),
    ])
    assert {k: v["state"] for k, v in got.items()} == {
        "wait": "waiting", "ok": "ok", "blocked": "failed", "said_no": "no", "gone": "withdrawn", "comment_only": None, "upper": "waiting"}
    assert got["wait"]["at"] == "2026-12-09" and got["wait"]["replied"]
    assert got["ok"]["asked"] == {"B1": "yes", "B2": "sent"}
    assert got["comment_only"]["asked"] == {}  # 댓글로만 물은 글은 다시 DM 으로 묻는다
    assert got["upper"]["no_dm"]


def test_survey_is_kept_apart():
    got = S.dm_contacts([], [{"account": "@space", "date": "2026-12-19"}])
    assert got["space"] == {"asked": {}, "state": None, "survey_at": "2026-12-19"}


def test_not_published_from_a_copy(monkeypatch):
    monkeypatch.setenv("INSTA_DIR", "x")
    assert S.publish_contacts() is None


def test_empty_record_does_not_overwrite(monkeypatch):
    monkeypatch.delenv("INSTA_DIR", raising=False)
    monkeypatch.setattr(S, "load", lambda name: [])
    monkeypatch.setattr(S, "_sb", lambda: (_ for _ in ()).throw(AssertionError("DB 에 쓰면 안 된다")))
    assert "error" in S.publish_contacts()
