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


def test_same_show_other_source_2026_12_05():
    """운영자 12/5 «공개된 행사 중복 고쳐» — KOPIS·공연장 누리집·인스타가 다른 제목으로 실은 같은 공연"""
    from dedupe import same_event

    def ev(t, src, venue, s="2026-12-08", e=None, region="창원"):
        return {"title": t, "source": src, "venue": venue, "event_date_start": s, "event_date_end": e or s, "region": region}
    same = [
        (ev("창원시립합창단 제202회 정기연주회", "창원문화재단", "창원문화재단 성산아트홀 대극장"),
         ev("제202회 창원시립합창단 정기연주회: 헨델 오라토리오, 메시아", "KOPIS", "성산아트홀 (대극장)")),
        (ev("부산시립교향악단 제636회 정기연주회 <Per Ardua Ad Astra>", "부산문화회관·부산시민회관", "기타", region="부산"),
         ev("제636회 부산시립교향악단 정기연주회", "KOPIS", "부산콘서트홀 (콘서트홀)", region="부산")),
        (ev("음악이 주는 선물 기획공연, 세남자 이야기", "KOPIS", "음악이주는선물", region="김해"),
         ev("세 남자 이야기 Vol.3", "인스타그램", "음악이 주는 선물 (김해시 강동로 81 3층)", region="김해")),
        (ev("제29회 정기연주회 [베토벤교향곡 9번]", "김해문화의전당", "김해문화의전당", region="김해"),
         ev("베토벤 교향곡 제9번 ‘합창’", "인스타그램", "공연 장소", region="김해")),
        (ev("<파리나무십자가 소년합창단> 초청공연", "창원문화재단", "창원문화재단 진해아트홀 공연장"),
         ev("진해아트홀 개관기념, 파리나무십자가 소년합창단", "KOPIS", "진해아트홀 (진해아트홀)")),
    ]
    for a, b in same:
        assert same_event(a, b), (a["title"], b["title"])
    differ = [
        (ev("2026 부산국제아동도서전", "인스타그램", "벡스코 제1전시장"), ev("2026 부산국제아트페어 BIAF", "KOPIS", "벡스코 제2전시장")),
        (ev("신년음악회 부산시립교향악단", "KOPIS", "부산문화회관 대극장"), ev("신년음악회 김해시립합창단", "인스타그램", "부산문화회관 대극장")),
        (ev("창원시립합창단 제202회 정기연주회", "창원문화재단", "성산아트홀 대극장"),
         ev("창원시립합창단 찾아가는 음악회", "KOPIS", "3·15아트센터 대극장")),   # 장소가 다르면 다른 공연
        (ev("앙상블 자비에 송년 공연", "KOPIS", "부산문화회관 중극장", e="2026-12-09"),
         ev("앙상블 자비에 챔버 오케스트라 시리즈", "부산문화회관·부산시민회관", "부산문화회관 중극장", e="2026-12-10")),
    ]
    for a, b in differ:
        assert not same_event(a, b), (a["title"], b["title"])
