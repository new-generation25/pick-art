"""블로그 낱개 행사 글·공지 본문에서 행사 하나 읽기(specs/030). 2026-12-01 실제 글의 줄을 그대로 썼다."""
from datetime import date

from naver_blog_scraper import clean_post_title, extract_single_event

TODAY = date(2026, 12, 1)


def test_uiryeong_nongak():
    lines = ["🥁 2026년 12월 10일, 의령에서 만나는 전통의 울림!", "이번 공연은 전국 농악경연대회 대통령상 수상을 기념하는 무대",
             "📅 일시: 2026년 12월 10일(목) 오후 7시", "📍 장소: 의령군민회관", "주최·주관: 의령집돌금농악보존회"]
    ev = extract_single_event("2026년 12월 10일, 의령에서 만나는 전통의 울림! 의령집돌금농악과 1978 사물놀이", lines, date(2026, 11, 17), TODAY)
    assert ev["start"] == ev["end"] == "2026-12-10"
    assert ev["venue"] == "의령군민회관"
    assert ev["category"] == "공연"


def test_bullet_and_semicolon():
    lines = ["작곡가 전욱용 마당극오페라 말뚝이 가라사대 in 통영", "• 일시 : 2026. 12. 05(토) 17 : 00 pm", "• 장소 : 통영시민문화회관 대강당"]
    ev = extract_single_event("작곡가 전욱용 오페라 말뚝이가라사대 in 통영", lines, date(2026, 11, 29), TODAY)
    assert ev["start"] == "2026-12-05" and ev["venue"] == "통영시민문화회관 대강당"
    ev2 = extract_single_event("2026 창원시여성합창단_정기연주회", ["일시 : 2026. 12. 03(목) PM 7시30분", "장소 ; 성산아트홀 소극장"],
                               date(2026, 11, 23), TODAY)
    assert ev2["start"] == "2026-12-03" and ev2["venue"] == "성산아트홀 소극장"


def test_year_from_post_date():
    lines = ["김연수 작가님의 소설집 <눈 내리는 삼일포> 북토크로 만나요.", "일시 : 12월 5일 토요일 오후 2시", "장소 : 주책방", "참가비 : 25,000원"]
    ev = extract_single_event("창원 주책방 <눈 내리는 삼일포> 김연수 작가 북토크", lines, date(2026, 11, 14), TODAY)
    assert ev["start"] == "2026-12-05" and ev["venue"] == "주책방"


def test_exhibition_period_and_title_tail():
    lines = ["[진해 사진가 초대전]", "개최 안내드립니다.", "- 전시기간: 2026. 12. 1.(화) ~ 12. 15.(화)",
             "- 관람시간: 평일 9:00 ~ 17:00", "- 전시장소: 진해문화원 2층 기획전시실"]
    ev = extract_single_event("진해 사진가 초대전 개최 안내", lines, date(2026, 11, 30), TODAY)
    assert (ev["start"], ev["end"]) == ("2026-12-01", "2026-12-15")
    assert ev["venue"] == "진해문화원 2층 기획전시실"
    assert ev["title"] == "진해 사진가 초대전"
    assert ev["category"] == "전시"


def test_recruit_and_apply_lines_are_not_events():
    # 제목이 모집이면 글 전체를 건너뛴다
    assert extract_single_event("진해문화원 부설 '연도여자상여소리전통상례보존회' 회원 모집",
                                ["- 모집기간: 2026. 12. 11.(월)까지"], date(2026, 11, 13), TODAY) is None
    # 신청·접수 기간 줄은 행사 날짜가 아니다(그 뒤의 일시 줄을 쓴다)
    lines = ["신청기간: 2026. 12. 1. ~ 12. 5.", "접수기간 : 12월 1일", "일시: 2026. 12. 20.(일) 14:00", "장소: 거제시립도서관"]
    ev = extract_single_event("겨울 인형극 공연", lines, date(2026, 11, 28), TODAY)
    assert ev["start"] == "2026-12-20"


def test_past_event_and_no_date_line():
    assert extract_single_event("10월 정기공연", ["일시: 2026. 10. 21.(수) 19:30", "장소: 3·15아트센터"], date(2026, 10, 1), TODAY) is None
    # 상영시간표처럼 «일시/기간» 표지가 없는 글은 행사로 보지 않는다
    assert extract_single_event("씨네아트리좀) 2026년 12월 02일(수) ~ 12월 08일(화) 상영시간표",
                                ["2026년 12월 02일(수) ~ 12월 08일(화) 상영시간표", "<영화관람료 안내>"], date(2026, 11, 29), TODAY) is None
    # 지금 열리고 있는 행사(끝나는 날이 오늘 이후)는 넣는다
    ev = extract_single_event("2026 제8회 창원국제민주영화제", ["📅 2026. 11. 26. – 12. 2.", "📍 씨네아트리좀"], date(2026, 11, 5), TODAY)
    assert (ev["start"], ev["end"], ev["venue"]) == ("2026-11-26", "2026-12-02", "씨네아트리좀")


def test_clean_title():
    assert clean_post_title("[공지] 연말 음악회에 초대합니다!") == "연말 음악회"
    assert clean_post_title("2026 진해문화원 제29기 문화학교 합동수료식&전시발표회 개최 안내") == "2026 진해문화원 제29기 문화학교 합동수료식&전시발표회"


def test_nfd_hangul_from_iphone():
    import unicodedata
    nfd = lambda s: unicodedata.normalize("NFD", s)
    ev = extract_single_event(nfd("김연수 작가 북토크"), [nfd("일시 : 12월 5일 토요일 오후 2시"), nfd("장소 : 주책방")], date(2026, 11, 14), TODAY)
    assert ev["start"] == "2026-12-05" and ev["venue"] == "주책방"


def test_course_running_since_before_post_is_not_event():
    lines = ["1. 모집기간 : 2026. 8. 26.(수) ~ 9. 16.(수)", "※ 운영기간 :", "2026.9.18.(금)~12.4.(금)", "운영기간: 2026.9.18.(금)~12.4.(금)"]
    assert extract_single_event("창원시립마산음악관 제12기 음악교양대학 특강", lines, date(2026, 10, 28), TODAY) is None


def test_clean_title_decorations():
    assert clean_post_title("[공지] ★★대성동고분박물관 12월 교육프로그램 안내★★") == "대성동고분박물관 12월 교육프로그램"


def test_course_exhibition_is_not_event():
    # 운영자 12/1 반려: «행사 아님 — 강좌 작품전시회는 해당없음»
    lines = ["- 전시기간: 2026. 12. 1.(화) ~ 12. 15.(화)", "- 전시장소: 진해문화원 2층 기획전시실"]
    assert extract_single_event("2026년 일반강좌 작품 전시회 개최 안내", lines, date(2026, 11, 30), TODAY) is None
    assert extract_single_event("2026 진해문화원 제29기 문화학교 합동수료식&전시발표회 개최 안내",
                                ["- 전시기간: 2026. 12. 2.(수) ~ 12. 4.(금)"], date(2026, 11, 30), TODAY) is None


def test_loose_title_match():
    from naver_blog_scraper import _norm_loose
    assert _norm_loose("2026 창원시여성합창단_정기연주회") == _norm_loose("창원시여성합창단 2026년 정기연주회")
