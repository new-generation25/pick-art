"""post_permission: 손 수집(add_curated) 줄은 근거 문구의 @계정으로 상시 동의를 찾는다(2026-12-12 수월경화가 카드 후보에서 빠짐)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import insta_state as st  # noqa: E402


class _Q:
    def __init__(self, data): self.d = data
    def select(self, *_a): return self
    def eq(self, *_a): return self
    def execute(self):
        class R: pass
        r = R(); r.data = self.d
        return r


class _SB:
    def __init__(self, ai):
        self.ai = ai
    def table(self, name):
        if name == "events":
            return _Q([{"id": "ev1", "title": "Script Band 〈수월경화〉", "source": "인스타그램", "raw_post_id": "r1",
                        "original_url": "https://www.instagram.com/p/DgpTehvEnNX/"}])
        return _Q([{"source_url": "https://www.instagram.com/p/DgpTehvEnNX/", "content": {"ai_suggestion": self.ai}}])


def _run(monkeypatch, ai):
    monkeypatch.setattr(st, "load", lambda name: [])
    monkeypatch.setattr(st, "_db_standing", lambda: {"@fxxking_script"})
    monkeypatch.setattr(st.os.path, "exists", lambda p: False)
    return st.post_permission("ev1", _SB(ai))


def test_curated_evidence_account_is_standing(monkeypatch):
    r = _run(monkeypatch, {"extracted_by": "curated", "evidence": "협약(상시 동의) 계정 @fxxking_script 게시물 https://…"})
    assert r["ok"] and r["account"] == "@fxxking_script"


def test_non_curated_without_account_still_refused(monkeypatch):
    r = _run(monkeypatch, {"extracted_by": "ai", "evidence": "@fxxking_script"})
    assert not r["ok"]
