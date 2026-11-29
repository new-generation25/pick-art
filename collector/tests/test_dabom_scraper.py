"""다봄 문화달력 수집기: 상세 페이지 읽기와 raw_posts 한 줄 만들기 (2026-11-28 운영자 「문화달력으로 붙여」)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import dabom_scraper as m  # noqa: E402

FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "dabom_detail_2026110201.html")
ITEM = {"res_no": "2026110201", "prg_cd": "140", "title": "​파괴의 숭고 : 뚫린 표면", "poster": "/images/contents/play_img_11975.jpg",
        "op_st_dt": "2026-11-14", "op_ed_dt": "2026-12-26", "place_nm": "어컴퍼니 (accompany)", "status": "0"}


def det():
    return m.parse_detail(open(FIX, encoding="utf-8").read())


def test_detail_fields_price_address_homepage():
    d = det()
    assert d["fields"]["시간"] == "수 - 토 12:00 - 18:30"
    assert d["fields"]["참여작가"].startswith("도미니크 드 비어")
    assert d["price"] == "무료관람"
    assert d["address"] == "부산광역시 해운대구 좌동순환로433번길 38.15 2층"
    assert d["homepage"] == "https://www.ac-company.co.kr/"


def test_post_row_for_exhibition():
    p = m.to_post(ITEM, det())
    a = p["content"]["ai_suggestion"]
    assert p["source"] == "부산문화포털 다봄" and p["source_id"] == "dabom_2026110201" and p["status"] == "COLLECTED"
    assert p["content"]["title"] == "파괴의 숭고 : 뚫린 표면"          # 보이지 않는 공백(​)을 뺀다
    assert (a["category"], a["region"], a["date_start"], a["date_end"]) == ("전시", "부산", "2026-11-14", "2026-12-26")
    assert p["image_urls"] == ["https://busandabom.net/images/contents/play_img_11975.jpg"]
    assert a["phone"] == ""                                              # 개인 휴대전화(010)는 받지 않는다
    assert p["content"]["description"].startswith("2026 연중 기획 시리즈")


def test_category_mapping_and_detail_url():
    assert m.PRG["110"][0] == "공연" and m.PRG["140"][0] == "전시" and m.PRG["277"][0] == "행사"
    assert "/event/view.nm" in m.detail_url("1", "210") and "/play/view.nm" in m.detail_url("1", "130")


def test_missing_venue_falls_back_to_detail_place():
    p = m.to_post(dict(ITEM, place_nm="--선택해주세요--"), det())
    assert p["content"]["ai_suggestion"]["venue"] == "어컴퍼니 accompany"


# 차단 막기 (2026-11-28 첫 수집 뒤 다봄이 이 회선을 막음)
def test_throttle_settings():
    assert m.DELAY >= 2.0 and m.MAX_NEW <= 60


def test_blocked_host_in_local_state_is_paused(tmp_path, monkeypatch):
    import blocked_sites as bs

    class DB:
        class supabase:
            @staticmethod
            def table(_):
                class Q:
                    def select(self, *_): return self
                    @property
                    def not_(self): return self
                    def is_(self, *_): return self
                    def execute(self):
                        class R: data = []
                        return R()
                return Q()
    monkeypatch.setattr(bs, "STATE", str(tmp_path / "b.json"))
    # 다봄은 부산 공공 기관 누리집이라 늘 막는다(2026-11-29). 막힘 기록이 풀리는 동작은 부산 밖 주소로 본다
    assert "busandabom.net" in bs.paused_hosts(DB)
    assert "slow.example.kr" not in bs.paused_hosts(DB)
    bs.record(DB, "https://slow.example.kr/x", True, "timeout")
    assert "slow.example.kr" in bs.paused_hosts(DB)
    bs.record(DB, "https://slow.example.kr/x", False)
    assert "slow.example.kr" not in bs.paused_hosts(DB)
