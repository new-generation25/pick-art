"""consent_sync: 확정 협약 계정은 출처에서 상시(standing)로 맞춘다(2026-12-12 운영자 «협약이 왜 24개 밖에 없어 30개 넘을텐데»)."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import consent_sync as cs  # noqa: E402


class _Q:
    def __init__(self, data): self.data_ = data
    def select(self, *_a): return self
    def eq(self, *_a): return self
    def execute(self):
        class R: pass
        r = R(); r.data = self.data_
        return r


class _SB:
    def __init__(self, agr): self.agr = agr
    def table(self, _n): return _Q(self.agr)


AGR = [
    {"id": "aaaaaaaa1", "org_name": "공간 태오", "insta_handle": None, "terms_version": "v1", "handled_at": "2026-12-01T00:00:00",
     "official_url": "https://www.instagram.com/space.teo.busan?evlk=x&utm_source=qr"},
    {"id": "bbbbbbbb2", "org_name": "은율", "insta_handle": "i__i_lxxe", "terms_version": "v1", "handled_at": None, "created_at": "2026-12-09",
     "official_url": "https://www.instagram.com/fxxking_script?x=1"},
    {"id": "cccccccc3", "org_name": "모퉁이극장", "insta_handle": None, "terms_version": "v1", "official_url": "https://blog.naver.com/x"},
    {"id": "dddddddd4", "org_name": "철회", "insta_handle": "gone_acc", "terms_version": "v1", "official_url": ""},
]


def test_handles_from_both_fields():
    assert cs.agreement_handles(AGR[1]) == ["i__i_lxxe", "fxxking_script"]
    assert cs.agreement_handles(AGR[0]) == ["space.teo.busan"]
    assert cs.agreement_handles(AGR[2]) == []


def test_partner_plan_upgrades_inserts_and_keeps_withdrawn():
    wl = {"space.teo.busan": {"id": "w1", "consent": "temporary"},
          "i__i_lxxe": {"id": "w2", "consent": "standing"},
          "gone_acc": {"id": "w3", "consent": "withdrawn"}}
    upd, ins, keep = cs.partner_plan(_SB(AGR), wl)
    assert [(i, h, p["consent"]) for i, h, p in upd] == [("w1", "space.teo.busan", "standing")]
    assert upd[0][2]["consent_evidence"].startswith("사이트 협약 신청 aaaaaaaa")
    assert [r["value"] for r in ins] == ["https://www.instagram.com/fxxking_script/"] and ins[0]["consent"] == "standing"
    assert sorted(keep) == [("gone_acc", "withdrawn"), ("i__i_lxxe", "standing")]
