"""venue_region.check — 서울이 확실한 장소는 사람 판단(not_found)이 아니라 out 으로 (운영자 2026-12-01).
네이버 검색·DB 는 가짜로 바꾼다. 실행(collector 폴더): python -m pytest tests/test_venue_region.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import venue_region as vr  # noqa: E402


def fake(results):
    def naver(q):
        return [dict(name=n, address=a, category="", lat=None, lng=None) for n, a in results]
    return naver


def run(monkeypatch, venue, results, text="", account=""):
    monkeypatch.setattr(vr, "naver", fake(results))
    monkeypatch.setattr(vr, "known_venue", lambda n: None)
    monkeypatch.setattr(vr, "account_region", lambda a: None)
    monkeypatch.setattr(vr.time, "sleep", lambda s: None)
    return vr.check(venue, text, account)


MEZ = [("메자닌 북가좌", "서울특별시 서대문구 응암로 118"), ("메자닌 삼성", "서울특별시 강남구 봉은사로68길 35-1")]


def test_kind_word_is_dropped_for_matching():
    assert vr.core_name("복합문화공간 메자닌") == "메자닌"
    assert vr.same_place("복합문화공간 메자닌", "메자닌 북가좌")
    assert vr.core_name("문화공간 숲") == "문화공간 숲"  # 떼면 너무 짧다 → 그대로
    assert not vr.same_place("복합문화공간 메자닌", "스페이스 다이브")


def test_seoul_only_is_out_not_human(monkeypatch):
    v = run(monkeypatch, "복합문화공간 메자닌", MEZ, text="Theatrical Music Concert")
    assert v["verdict"] == "out" and v["sido"] == ["서울"]


def test_seoul_search_but_busan_caption_stays_for_human(monkeypatch):
    v = run(monkeypatch, "복합문화공간 메자닌", MEZ, text="부산 공연")
    assert v["verdict"] == "ambiguous"


def test_busan_branch_is_in(monkeypatch):
    v = run(monkeypatch, "복합문화공간 메자닌", [("메자닌 전포", "부산광역시 부산진구 전포대로 1")])
    assert v["verdict"] == "in" and v["region"] == "부산"


def test_other_names_only_is_still_not_found(monkeypatch):
    v = run(monkeypatch, "MIDDLE MAN THRU", [("미들맨", "대구광역시 중구 어딘가 1")])
    assert v["verdict"] == "not_found"


def test_caption_address_decides_before_search():
    """운영자 12/1 «장소가 스페이스 장천인데 왜 다른 이름으로 검색해?» — 글에 주소가 있으면 검색 전에 그 주소로 정한다"""
    import venue_region as vr
    r = vr.check("스페이스 장천(화승 장천빌딩)", "▪ 주　소 : 부산 연제구 중앙대로 1079")
    assert r["verdict"] == "in" and r["region"] == "부산" and r["by"] == "글에 적힌 주소"
    assert vr.check("메자닌", "서울 마포구 와우산로 12 메자닌")["verdict"] == "out"
    assert vr.check("진주문화제작소", "경남 진주시 촉석로190번길 3")["region"] == "진주"
    # 순회: 서울 주소와 부산 주소가 함께 있으면 부산으로
    assert vr.address_in("서울 마포구 와우산로 12 / 부산 연제구 중앙대로 1079")[2] == "부산"
