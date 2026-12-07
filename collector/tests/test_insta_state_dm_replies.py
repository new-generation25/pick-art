"""insta_state.py dm-replies: DM 답 여러 건을 한 번에 기록(2026-12-08 운영자 «왜 이렇게 오래걸려?»).
DB 를 쓰지 않는 경우(상태 no·게시물 주소 없음, set 만)만 본다. 실행: python -m pytest collector/tests -q"""
import json
import os
import subprocess
import sys

TOOL = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools", "insta_state.py")


def test_dm_replies_records_many_and_keeps_going(tmp_path):
    rows = [{"date": "2026-12-01", "channel": "DM", "account": "testa", "post_url": "https://www.instagram.com/p/AAA/", "status": "sent"},
            {"date": "2026-12-01", "channel": "DM", "account": "testb", "status": "sent"}]
    (tmp_path / "dm.json").write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    recs = [{"account": "@testb", "status": "no", "reply": "이번엔 어려워요"},
            {"account": "@nobody", "status": "no"},
            {"account": "@testa", "post_url": "https://www.instagram.com/p/AAA/", "set": {"partners_ask": "2026-12-08"}}]
    p = subprocess.run([sys.executable, TOOL, "dm-replies", json.dumps(recs, ensure_ascii=False)], capture_output=True, text=True,
                       encoding="utf-8", env={**os.environ, "INSTA_DIR": str(tmp_path), "PYTHONIOENCODING": "utf-8"})
    res = json.loads(p.stdout.strip().splitlines()[-1])
    assert res["n"] == 3 and res["ok"] is False  # @nobody 는 맞는 줄이 없다 — 그래도 나머지는 기록
    got = {r["account"]: r for r in json.loads((tmp_path / "dm.json").read_text(encoding="utf-8"))}
    assert got["testb"]["status"] == "no" and got["testb"]["reply"] == "이번엔 어려워요" and got["testb"]["replied_at"]
    assert got["testa"]["partners_ask"] == "2026-12-08" and got["testa"]["status"] == "sent"


def test_highlight_name_region_and_field():
    """하이라이트는 피카란? · 부산 공연 · 부산 전시 · 경남 공연 · 경남 전시 (2026-12-08 운영자). 행사·축제·체험은 넣지 않는다"""
    sys.path.insert(0, os.path.dirname(TOOL))
    import insta_state as st
    assert st.highlight_name({"region": "부산", "category": "공연", "subcategory": "클래식·오페라"}) == "부산 공연"
    assert st.highlight_name({"region": "김해", "category": "공연", "subcategory": "연극"}) == "경남 공연"
    assert st.highlight_name({"region": "창원", "category": "전시"}) == "경남 전시"
    assert st.highlight_name({"region": "부산", "category": "전시"}) == "부산 전시"
    assert st.highlight_name({"region": "부산", "category": "축제"}) is None
    assert st.highlight_name({"region": "부산", "category": "행사"}) is None
