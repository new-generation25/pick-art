"""public_data_api.py(공공데이터포털 부산·경남 문화 API 수집) 시험 — 가짜 세션·가짜 DB, 네트워크 없음.
실행: python -m pytest collector/tests -q"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import public_data_api as pda  # noqa: E402

TODAY = "2026-11-29"


def test_in_window():
    assert pda.in_window("2026-11-14", "2027-04-04", TODAY)          # 진행 중
    assert pda.in_window("2027-03-01", "2027-03-02", TODAY)          # 180일 안에 시작
    assert not pda.in_window("2027-07-01", "2027-07-02", TODAY)      # 너무 먼 미래
    assert not pda.in_window("2020-02-19", "2020-03-22", TODAY)      # 지난 행사
    assert not pda.in_window("0000-00-00", "0000-00-00", TODAY)      # 상설·날짜 없음


def test_items_shapes():
    busan = {"getBusanCultureExhibit": {"header": {"code": "00"}, "item": [{"res_no": "1"}], "totalCount": 4608}}
    gn = {"gyeongnamcultureList": {"header": {"resultCode": "00"},
                                   "body": {"items": {"item": [{"entid": 1}]}, "totalCount": 19367}}}
    assert pda._items(busan)[:2] == ([{"res_no": "1"}], 4608)
    assert pda._items(gn)[:2] == ([{"entid": 1}], 19367)


def test_busan_post_matches_dabom_shape():
    it = {"res_no": "2026110207", "title": "진격의 거인展 FINAL 부산", "op_st_dt": "2026-11-14", "op_ed_dt": "2027-04-04",
          "place_nm": "덕스(DUEX) 부산", "pay_at": "Y"}
    det = {"showtime": "11:00~18:00", "rating": "초등학생 이상", "price": "성인 26,000원",
           "dabom_url": "http://busandabom.net/play/view.nm?lang=ko&url=play&menuCd=8&res_no=2026110207"}
    p = pda.busan_post(it, det, "전시", "전시")
    assert p["source"] == "공공데이터(부산 문화)" and p["source_id"] == "dabom_2026110207"
    assert p["source_url"].startswith("https://busandabom.net/") and p["image_urls"] == []
    a = p["content"]["ai_suggestion"]
    assert a["date_start"] == "2026-11-14" and a["price"] == "성인 26,000원" and a["link_ok_at"] and a["region"] == "부산"
    free = pda.busan_post(dict(it, pay_at="N"), {}, "전시", "전시")
    assert free["content"]["ai_suggestion"]["price"] == "무료"


def test_gn_post_no_page_and_no_mobile():
    it = {"entid": 41843048, "title": "합천색소폰 정기연주회", "contents": "정기연주회", "sigungu": "합천군", "time": "17:00",
          "place": "합천군 문화예술회관 공연장", "manager": "합천색소폰동호회", "tel": "010-1234-5678",
          "start_date": "2026-12-03", "end_date": "2026-12-03"}
    p = pda.gn_post(it)
    a = p["content"]["ai_suggestion"]
    assert p["source_id"] == "gnculture_41843048" and a["no_page"] and a["region"] == "합천" and a["phone"] == ""
    assert pda.gn_region("창원시") == "창원" and pda.gn_region("거제시") == "거제"


class FakeDB:
    def __init__(self, have=()):
        self.have, self.saved = set(have), []

    def check_duplicate_source(self, source, sid):
        return sid in self.have

    def save_raw_post(self, post):
        self.saved.append(post)
        return True


def test_recent_reads_backwards_and_stops(monkeypatch):
    """마지막 쪽부터 거꾸로 읽고, 통째로 지난 쪽에서 멈춘다"""
    pages = {1: [{"op_st_dt": "2020-01-01", "op_ed_dt": "2020-02-01", "res_no": "a"}],
             2: [{"op_st_dt": "2021-01-01", "op_ed_dt": "2021-02-01", "res_no": "b"}],
             3: [{"op_st_dt": "2026-11-01", "op_ed_dt": "2026-12-31", "res_no": "c"},
                 {"op_st_dt": "2026-01-01", "op_ed_dt": "2026-02-01", "res_no": "d"}]}
    asked = []
    s = pda.PublicDataScraper(FakeDB())

    async def fake_get(_session, _url, pageNo, numOfRows, **_k):
        asked.append(pageNo)
        if numOfRows == 1:
            return {"x": {"header": {"code": "00"}, "item": [], "totalCount": 250}}
        return {"x": {"header": {"code": "00"}, "item": pages[pageNo], "totalCount": 250}}

    monkeypatch.setattr(s, "_get", fake_get)
    got = asyncio.run(s._recent(None, "u", TODAY, "op_st_dt", "op_ed_dt"))
    assert [i["res_no"] for i in got] == ["c"] and asked == [1, 3, 2]


def test_scrape_busan_skips_known_and_saves_new(monkeypatch):
    db = FakeDB(have={"dabom_old"})
    s = pda.PublicDataScraper(db)
    monkeypatch.setattr(pda, "BUSAN_GENRES", {"Exhibit": ("전시", "전시")})

    async def fake_recent(_session, _url, _today, _a, _b):
        return [{"res_no": "old", "title": "있던 전시", "op_st_dt": "2026-11-01", "op_ed_dt": "2026-12-31"},
                {"res_no": "new", "title": "새 전시", "op_st_dt": "2026-12-01", "op_ed_dt": "2026-12-31"}]

    async def fake_get(_session, _url, **_k):
        return {"x": {"item": [{"showtime": "10:00", "dabom_url": "http://busandabom.net/x?res_no=new"}], "totalCount": 1}}

    monkeypatch.setattr(s, "_recent", fake_recent)
    monkeypatch.setattr(s, "_get", fake_get)
    r = asyncio.run(s.scrape_busan(None, TODAY))
    assert r["new"] == 1 and r["dup"] == 1 and db.saved[0]["source_id"] == "dabom_new"
    assert db.saved[0]["content"]["ai_suggestion"]["time"] == "10:00"


def test_cultureinfo_xml_and_post():
    """문화포털(한국문화정보원) XML → 다봄 모양 행: 원문 주소·그림·지역(시군)·관람료, 휴대전화 제외, 주소 없으면 no_page"""
    xml = ("<response><body><items><item><serviceName>공연</serviceName><seq>406613</seq>"
           "<title>[거제] 두시 음악 살롱 &amp; 콰르텟</title><startDate>20261203</startDate><endDate>20261203</endDate>"
           "<place>거제문화예술회관 소극장</place><realmName>음악/콘서트</realmName><area>경남</area><sigungu>거제시</sigungu>"
           "<thumbnail>http://www.culture.go.kr/upload/a.jpg</thumbnail></item></items></body></response>")
    it = pda._xml_items(xml)[0]
    assert it["title"] == "[거제] 두시 음악 살롱 & 콰르텟" and pda._ymd(it["startDate"]) == "2026-12-03"
    det = {"url": "https://www.geojeart.or.kr/program/program_view.asp?group_id=2002485", "price": "전석 10,000원",
           "imgUrl": "http://www.culture.go.kr/upload/b.jpg", "phone": "거제시문화예술재단 055-680-1051",
           "placeAddr": "경상남도 거제시 장승로 145"}
    p = pda.ci_post(it, det)
    a = p["content"]["ai_suggestion"]
    assert p["source_id"] == "cultureinfo_406613" and p["source_url"].startswith("https://www.geojeart.or.kr/")
    assert a["region"] == "거제" and a["category"] == "공연" and a["price"] == "전석 10,000원" and "no_page" not in a
    assert p["image_urls"] == ["http://www.culture.go.kr/upload/b.jpg"] and a["phone"].endswith("055-680-1051")
    bare = pda.ci_post(dict(it, area="부산"), {"phone": "010-1234-5678"})
    assert bare["content"]["ai_suggestion"]["no_page"] and bare["content"]["ai_suggestion"]["region"] == "부산"
    assert bare["content"]["ai_suggestion"]["phone"] == ""


def test_cultureinfo_double_escaped_text():
    xml = "<item><title>개관 특별기획전 &amp;lt;주제&amp;gt; &amp;#39;나의&amp;#39; &amp;times; 비바프</title></item>"
    assert pda._xml_items(xml)[0]["title"] == "개관 특별기획전 <주제> '나의' × 비바프"
