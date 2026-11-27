"""중복 검수 시험 (2026-11-26 실제 사례). collector 폴더에서: python -m pytest tests/test_dedupe.py -q"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dedupe import keep_rank, loose, same_event  # noqa: E402
from tools.dedupe_published import find_dupes  # noqa: E402


def ev(title, source, region, start, end, id_):
    return {"id": id_, "title": title, "source": source, "region": region, "event_date_start": start, "event_date_end": end}


def test_bracket_title_not_empty():
    # 예전 loose 는 「연극 [더 드레서]」를 빈 문자열로 만들었다
    assert loose("연극 [더 드레서]") == "더드레서"
    assert loose("더 드레서 [김해]") == "더드레서"
    assert loose("[김해]") != ""  # 지역만 있는 제목도 비지 않게(기호만 뺀 원래 제목)


def test_the_dresser_gimhae():
    kopis = ev("더 드레서 [김해]", "KOPIS", "김해", "2026-12-11", "2026-12-12", "415590c4")
    hall = ev("연극 [더 드레서]", "김해문화의전당", "김해", "2026-12-11", "2026-12-12", "a9d85809")
    assert same_event(kopis, hall)
    pairs = find_dupes([hall, kopis])
    assert [(k["id"], d["id"]) for k, d in pairs] == [("415590c4", "a9d85809")]  # KOPIS 를 남긴다


def test_la_traviata_haman():
    kopis = ev("라 트라비아타 [함안]", "KOPIS", "함안", "2026-11-20", "2026-11-20", "c0b953e4")
    hall = ev("오페라 라 트라비아타", "함안문화예술회관", "함안", "2026-11-20", "2026-11-20", "ec9fcc3a")
    other = ev("오페라 라 트라비아타", "창원문화재단", "창원", "2026-11-26", "2026-11-27", "bd1b32bb")  # 다른 지역·날짜
    assert same_event(kopis, hall)
    assert not same_event(kopis, other)
    assert [(k["id"], d["id"]) for k, d in find_dupes([kopis, hall, other])] == [("c0b953e4", "ec9fcc3a")]


def test_jazz_festival_bundle_not_duplicate():
    bundle = ev("2026 진주국제재즈페스티벌", "진주시 우리 지역 행사·축제", "진주", "2026-12-01", "2026-12-05", "64c75489")
    day = ev("제9회 진주국제재즈페스티벌 (12.01)", "KOPIS", "진주", "2026-12-01", "2026-12-01", "e23549b6")
    assert not same_event(bundle, day)
    assert find_dupes([bundle, day]) == []


def test_rank_prefers_kopis():
    assert keep_rank({"source": "KOPIS"}) < keep_rank({"source": "김해문화의전당"}) < keep_rank({"source": "인스타그램"})


def test_word_order_and_same_url_busan_youth_concerto():
    # 2026-11-26 부산 «청소년 협주곡의 밤»: KOPIS 와 부산문화회관 누리집이 같은 공연을 낱말 순서만 다르게 올렸다
    kopis = ev("제82회 부산시립교향악단 기획음악회: 청소년 협주곡의 밤 [부산]", "KOPIS", "부산", "2026-11-26", "2026-11-26", "5e9169b8")
    hall = ev("부산시립교향악단 기획음악회 제82회 청소년 협주곡의 밤", "부산문화회관·부산시민회관", "부산", "2026-11-26", "2026-11-26", "ece2ba4f")
    assert same_event(kopis, hall)
    assert [(k["id"], d["id"]) for k, d in find_dupes([hall, kopis])] == [("5e9169b8", "ece2ba4f")]
    # 제목이 아주 달라도 같은 원문 주소(http/https 차이)면 같은 행사
    a = dict(kopis, title="공연 A", original_url="http://www.bscc.or.kr/01_perfor/?mcode=0401010200&mode=2&no=26868")
    b = dict(hall, title="공연 B 다른 이름", original_url="https://www.bscc.or.kr/01_perfor/?mcode=0401010200&mode=2&no=26868")
    assert same_event(a, b)
    # 주소가 비었거나 날짜가 다르면 아니다
    assert not same_event(dict(a, original_url=""), dict(b, original_url=""))
    assert not same_event(a, dict(b, event_date_start="2026-11-27"))
    # 같은 출처(블로그 글 하나에 행사 여러 개)면 주소가 같아도 다른 행사
    blog1 = ev("제2회 김해시수도박물관 전국 어린이 사생대회", "김해시 블로그", "김해", "2026-10-17", "2026-10-17", "x1")
    blog2 = ev("노을 아래 대성동고분군 음악회 (3차)", "김해시 블로그", "김해", "2026-10-17", "2026-10-17", "x2")
    blog1["original_url"] = blog2["original_url"] = "https://blog.naver.com/gimhaecity/1"
    assert not same_event(blog1, blog2)
