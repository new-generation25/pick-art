"""tools/screen_remote.py — 수집 직후 판별을 서버에 맡기는 PC 쪽(가짜 DB·가짜 서버). 실행: python -m pytest collector/tests -q"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
_cwd = os.getcwd()
import screen_remote as rm  # noqa: E402
os.chdir(_cwd)
from test_screen_review import EV_ID, IDS, FakeStore, rows  # noqa: E402


def test_no_secret_skips_without_sending():
    s, sent = FakeStore(rows()), []
    ok, line = rm.run(s, "https://x.test/api", "", send=lambda *a: sent.append(a))
    assert ok and "건너뜀" in line and "SCREEN_SHARED_SECRET" in line and not sent
    assert all(r["status"] == "REVIEW" for r in s.rows.values())


def test_server_missing_or_wrong_secret_skips_and_run_continues():
    for code, word in ((404, "배포 전"), (401, "비밀값"), (503, "서버에"), (0, "연결")):
        s, calls = FakeStore(rows()), []

        def send(url, secret, body, code=code, calls=calls):
            calls.append(len(body["items"]))
            return code, None, "연결 실패: X" if code == 0 else f"HTTP {code}"
        ok, line = rm.run(s, "https://x.test/api", "sec", send=send)
        assert ok and "건너뜀" in line and word in line
        assert len(calls) == 1          # 첫 묶음에서 멈추고 더 보내지 않는다
        assert all(r["status"] == "REVIEW" for r in s.rows.values())


def test_saves_valid_decisions_and_drops_bad_ones(tmp_path, monkeypatch):
    monkeypatch.setattr(rm.sr, "LOG_DIR", str(tmp_path))
    s, bodies = FakeStore(rows()), []
    answers = {
        IDS["ev"]: {"decision": "event", "reason": "기관 정기공연", "venue": "김해문화의전당 마루홀", "evidence": "본문: 김해문화의전당 마루홀"},
        IDS["rej"]: {"decision": "reject", "reason": "구청 행정 소식"},                       # code 가 없어 저장 검사에 걸린다
        IDS["dup"]: {"decision": "duplicate", "dup_of": EV_ID, "reason": "이미 공개된 겨울 음악회"},
        IDS["art"]: {"decision": "event", "reason": "작가 개인전"},
        IDS["old"]: {"decision": "reject", "code": "no_date_venue", "reason": "날짜를 알 수 없음"},
    }

    def send(url, secret, body):
        bodies.append(body)
        assert secret == "sec" and len(body["items"]) <= rm.BATCH and body["today"]
        return 200, {"results": [{"id": it["id"], **answers[it["id"]]} for it in body["items"]], "errors": []}, ""
    ok, line = rm.run(s, "https://x.test/api", "sec", send=send)
    assert ok and "수집 직후 판별(서버)" in line and "검사에 걸려 뺀 판정 1" in line
    assert sum(len(b["items"]) for b in bodies) == 5 and len(bodies) == 2
    st = {k: s.rows[v]["status"] for k, v in IDS.items()}
    assert st["dup"] == "DUPLICATE" and st["old"] == "REJECTED"
    assert st["rej"] == "REVIEW" and s.rows[IDS["rej"]]["content"]["review_bucket"] == "screen"   # 걸린 판정은 그대로 판별 대기
    assert s.rows[IDS["ev"]]["content"]["review_bucket"] == "candidate"
    assert s.rows[IDS["art"]]["content"]["review_bucket"] == "consent"
    assert st["noscreen"] == "REVIEW"


def test_payload_item_carries_poster_as_base64(tmp_path):
    f = tmp_path / "p.jpg"
    f.write_bytes(b"\xff\xd8poster")
    it = rm.to_payload_item({"id": "a", "title": "t", "text": "x", "poster_file": str(f), "checks": {"has_poster": True}})
    assert it["poster_b64"] and "poster_file" not in it and it["checks"]["has_poster"]
    assert rm.to_payload_item({"id": "b"})["poster_b64"] is None
