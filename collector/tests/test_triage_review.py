"""tools/triage_review.py 판정·적용·되돌리기 검사(가짜 DB). 실행: python -m pytest collector/tests -q"""
import json
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import triage_review as tr  # noqa: E402

TODAY = "2026-11-26"


class FakeStore:
    """triage_review.Store 와 같은 메서드. 줄은 메모리에만 있다."""

    def __init__(self, rows, events):
        self.rows = {r["id"]: json.loads(json.dumps(r)) for r in rows}
        self.ev = events
        self.writes = 0

    def review_rows(self):
        return [json.loads(json.dumps(r)) for r in self.rows.values() if r["status"] == "REVIEW"]

    def events(self):
        return list(self.ev)

    def get(self, rid):
        r = self.rows.get(rid)
        return json.loads(json.dumps(r)) if r else None

    def update(self, rid, expect_status, status, content):
        r = self.rows.get(rid)
        if not r or r["status"] != expect_status:
            return False
        r["status"], r["content"] = status, content
        self.writes += 1
        return True


def row(rid, title, start="", end="", role="official", venue="문화회관", image_only=False, account="", screened=True, **extra):
    """screened=True: Claude 판별(screen_review)을 거쳐 «행사»로 본 줄(무더기 규칙 3~5 시험용). False 면 갓 수집한 줄"""
    c = {"title": title, "ai_suggestion": {"date_start": start, "date_end": end, "role": role, "venue": venue,
                                           "region": "김해", "image_only": image_only, "account": account}}
    if screened:
        c["screen"] = {"decision": "event", "by": "claude:screen"}
    c.update(extra)
    return {"id": rid, "status": "REVIEW", "content": c}


ROWS = [
    row("ended", "지난 공연", "2026-11-01", "2026-11-20"),
    row("ended_start_only", "시작만 지난", "2026-11-01", ""),
    row("today_end", "오늘 끝나는 전시", "2026-11-01", "2026-11-26", role="artist"),
    row("dup", "〈더 드레서〉", "2026-12-05", "2026-12-06"),
    row("dup_contains", "김해 겨울 음악회 앙코르", "2026-12-10", "2026-12-10", role="informant"),
    row("artist", "작가 개인전", "2026-12-01", "2026-12-20", role="artist"),
    row("group", "극단 정기공연", "2026-12-01", "2026-12-02", role="group", venue=""),
    row("official_ok", "기관 공연", "2026-12-01", "2026-12-02"),
    row("official_novenue", "기관 행사 공연", "2026-12-01", "2026-12-02", venue=""),
    row("official_placeholder", "기관 축제", "2026-12-01", "2026-12-02", venue="공연장소"),
    row("official_nodate", "기관 전시 날짜 없음", venue="문화회관"),
    row("informant", "제보 공연", "2026-12-01", "2026-12-02", role="informant"),
    row("image_only", "포스터만 있는 공연", "2026-12-01", "2026-12-02", role="official", venue="", image_only=True),
    row("kept", "사람이 고친 무더기 공연", "2026-12-01", "2026-12-02", role="artist",
        review_bucket="human", review_reason="manual"),
    row("kept_but_ended", "무더기 있는데 끝남", "2026-11-01", "2026-11-02", review_bucket="candidate"),
    row("empty_title", "", "2026-12-05", "2026-12-06"),
    # 2026-11-29 운영자 코멘트로 넣은 «다루지 않는 글»
    row("roundup", "한눈에 보는 12월 김해 축제·문화예술 행사 모음", "2026-12-05", "2026-12-26"),
    row("recruit", "2027 레지던시 입주작가 모집", "2026-12-01", "2026-12-10"),
    row("promo", "사천시립도서관 누적 이용자 50만 명 달성 기념!", "2026-12-12", "2026-12-12", venue="사천시립도서관 대강당"),
    row("lib_quiz", "[12월 행사] 1318 청소년 독서 챌린지", "2026-12-01", "2026-12-20", venue="2층 F존 북큐레이션", account="@masan_lib",
        review_bucket="candidate", review_reason="official_complete"),
    row("lib_book", "어른의 문장들", "2026-12-01", "2026-12-31", venue="1층 책마루",
        text="[12월 한 장의 행복] 어른의 문장들 도서 속 구절 필사"),
    row("approved_roundup", "12월 행사 모음", "2026-12-01", "2026-12-02", publish_approved_at="2026-11-29T10:00:00+09:00"),
    row("same_title_in_period", "차트", "2026-12-21", "2026-12-21", role="group", venue=""),
    row("exhibition_ok", "부림창작공예촌 입주예술인 박인자 개인전", "2026-12-01", "2026-12-31"),
    row("concert_with_recruit_line", "쇼스타코비치 -Jazz Waltz", "2026-12-23", "2026-12-23",
        description="#송년음악회\n2026.12.23(수)\n#챔버홀\n쇼스타코비치\n볼컴\n엘가\n\n2027 챔버오케스트라 단원 모집 중"),
]
EVENTS = [
    {"id": 1, "title": "연극 <더 드레서> [진주]", "event_date_start": "2026-12-05"},
    {"id": 2, "title": "김해 겨울 음악회", "event_date_start": "2026-12-10"},
    {"id": 3, "title": "다른 날 기관 공연", "event_date_start": "2026-12-02"},
    {"id": 4, "title": "차트", "event_date_start": "2026-12-17", "event_date_end": "2026-12-27", "venue": "일터 소극장"},
]
EXPECT = {
    "ended": ("ended", "EXPIRED"), "ended_start_only": ("ended", "EXPIRED"),
    "today_end": ("small_needs_consent", "consent"),
    "dup": ("published_same", "DUPLICATE"), "dup_contains": ("published_same", "DUPLICATE"),
    "artist": ("small_needs_consent", "consent"), "group": ("small_needs_consent", "consent"),
    "official_ok": ("official_complete", "candidate"),
    "official_novenue": ("no_venue", "human"), "official_placeholder": ("no_venue", "human"),
    "official_nodate": ("no_date", "human"), "informant": ("informant", "human"),
    "image_only": ("image_only", "human"), "kept": ("kept", None),
    "kept_but_ended": ("ended", "EXPIRED"), "empty_title": ("official_complete", "candidate"),
    "roundup": ("roundup", "REJECTED"), "recruit": ("recruit", "REJECTED"), "promo": ("promo", "REJECTED"),
    "lib_quiz": ("library_book", "REJECTED"), "lib_book": ("library_book", "REJECTED"),
    "approved_roundup": ("official_complete", "candidate"),
    "same_title_in_period": ("published_same", "DUPLICATE"),
    "exhibition_ok": ("official_complete", "candidate"),
    "concert_with_recruit_line": ("official_complete", "candidate"),
}


def test_rules():
    got = {d["id"]: (d["rule"], d["result"]) for d in tr.plan(FakeStore(ROWS, EVENTS).review_rows(), EVENTS, TODAY)}
    assert got == EXPECT


def test_dry_run_writes_nothing(tmp_path):
    s = FakeStore(ROWS, EVENTS)
    decisions, path = tr.dry_run(s, TODAY, log_dir=str(tmp_path))
    assert s.writes == 0
    assert all(r["status"] == "REVIEW" for r in s.rows.values())
    items = json.load(open(path, encoding="utf-8"))
    assert os.path.basename(path) == f"triage_{TODAY}.json"
    assert {i["id"] for i in items} == {r["id"] for r in ROWS}
    assert all(set(i) >= {"id", "title", "rule", "result"} for i in items)
    line = tr.summary(decisions)
    assert line == "✅ REVIEW 정리: 만료 3 · 중복 3 · 다루지 않음 5 · 동의 필요 3 · 공개 후보 5 · 사람 판단 6 · 판별 대기 0 (남은 REVIEW 14)"


def test_apply_then_undo(tmp_path):
    s = FakeStore(ROWS, EVENTS)
    before = json.loads(json.dumps(s.rows))
    decisions, path, failed = tr.apply(s, TODAY, now=datetime(2026, 11, 26, 9, 0, 0), log_dir=str(tmp_path))
    assert failed == 0
    assert os.path.basename(path) == "applied_2026-11-26_090000.json"
    assert s.rows["ended"]["status"] == "EXPIRED"
    assert s.rows["ended"]["content"]["review_reason"] == "ended"
    assert "review_bucket" not in s.rows["ended"]["content"]
    assert s.rows["dup"]["status"] == "DUPLICATE"
    assert s.rows["official_ok"]["content"]["review_bucket"] == "candidate"
    assert s.rows["official_ok"]["content"]["review_bucket_at"].startswith("2026-11-26T09:00")
    assert s.rows["informant"]["content"]["review_reason"] == "informant"
    # 사람이 정한 무더기는 덮어쓰지 않는다
    assert s.rows["kept"] == before["kept"]
    # 다른 칸(ai_suggestion 등)은 그대로
    assert s.rows["official_ok"]["content"]["ai_suggestion"] == before["official_ok"]["content"]["ai_suggestion"]
    # 적용 후 무더기 없는 REVIEW 0건
    assert not [r for r in s.rows.values() if r["status"] == "REVIEW" and not r["content"].get("review_bucket")]

    items = json.load(open(path, encoding="utf-8"))
    assert len(items) == len(ROWS) - 1  # kept 하나만 안 바뀜
    assert all(set(i) >= {"id", "prev_status", "prev_bucket", "new_status", "new_bucket"} for i in items)
    k = next(i for i in items if i["id"] == "kept_but_ended")
    assert (k["prev_status"], k["prev_bucket"], k["new_status"], k["new_bucket"]) == ("REVIEW", "candidate", "EXPIRED", "candidate")

    # 그사이 사람이 바꾼 줄 두 개: 상태를 바꾼 것, 무더기를 바꾼 것
    s.rows["artist"]["content"]["review_bucket"] = "human"
    s.rows["dup"]["status"] = "REVIEW"

    back, skipped, gone = tr.undo(s, path)
    assert (back, skipped, gone) == (len(items) - 2, 2, 0)
    for rid, r in s.rows.items():
        if rid in ("artist", "dup"):
            continue
        assert r == before[rid], rid
    assert s.rows["artist"]["content"]["review_bucket"] == "human"


def test_apply_twice_is_stable(tmp_path):
    s = FakeStore(ROWS, EVENTS)
    tr.apply(s, TODAY, now=datetime(2026, 11, 26, 9, 0, 0), log_dir=str(tmp_path))
    snap = json.loads(json.dumps(s.rows))
    decisions, path, failed = tr.apply(s, TODAY, now=datetime(2026, 11, 27, 9, 0, 0), log_dir=str(tmp_path))
    assert path == "" and failed == 0
    assert s.rows == snap
    assert tr.summary(decisions).endswith("(남은 REVIEW 14)")


def test_apply_skips_row_changed_meanwhile(tmp_path):
    s = FakeStore(ROWS, EVENTS)
    real_update = s.update

    def racing(rid, expect, status, content):
        if rid == "artist":  # 읽은 뒤 쓰기 전에 다른 세션이 공개함
            s.rows[rid]["status"] = "PUBLISHED"
        return real_update(rid, expect, status, content)
    s.update = racing
    decisions, path, failed = tr.apply(s, TODAY, now=datetime(2026, 11, 26, 9, 0, 0), log_dir=str(tmp_path))
    assert failed == 1
    assert s.rows["artist"]["status"] == "PUBLISHED"
    assert "artist" not in {i["id"] for i in json.load(open(path, encoding="utf-8"))}


def test_standing_consent_goes_to_candidate():
    def acc(rid, account, **kw):
        r = row(rid, f"{rid} 공연", "2026-12-01", "2026-12-02", role=kw.pop("role", "artist"), **kw)
        r["content"]["ai_suggestion"]["account"] = account
        return r
    rows = [
        acc("st_new", "@Picka.Friend"),                       # 새 줄, 상시 동의 → 공개 후보
        acc("st_old", "picka.friend", review_bucket="consent", review_reason="small_needs_consent"),  # 규칙이 보낸 줄 → 옮김
        acc("st_human", "@picka.friend", review_bucket="consent", review_reason="admin"),  # 사람이 둔 줄 → 그대로
        acc("withdrawn", "@gone.group", role="group"),        # 철회(standing 에 없음) → 동의 필요
        acc("st_nodate", "@picka.friend", review_bucket="consent", review_reason="small_needs_consent"),
    ]
    rows[-1]["content"]["ai_suggestion"]["date_start"] = ""
    standing = {"@picka.friend"}
    got = {d["id"]: (d["rule"], d["bucket"], d.get("note")) for d in tr.plan(rows, [], TODAY, standing)}
    assert got["st_new"] == ("standing_consent", "candidate", "상시 동의 @picka.friend")
    assert got["st_old"][:2] == ("standing_consent", "candidate")
    assert got["st_human"][:2] == ("kept", "consent")
    assert got["withdrawn"][:2] == ("small_needs_consent", "consent")
    assert got["st_nodate"][:2] == ("kept", "consent")

    store = FakeStore(rows, [])
    store.standing_accounts = lambda: standing
    _, path, failed = tr.apply(store, TODAY, now=datetime(2026, 11, 26, 12, 0), log_dir=str(_tmp_dir()))
    assert failed == 0
    assert store.rows["st_new"]["content"]["review_note"] == "상시 동의 @picka.friend"
    # 두 번째 실행은 바꿀 것이 없다
    _, path2, _ = tr.apply(store, TODAY, now=datetime(2026, 11, 26, 12, 1), log_dir=str(_tmp_dir()))
    assert path2 == ""
    # 되돌리면 옮긴 줄이 동의 필요로, 메모는 사라진다
    tr.undo(store, path)
    c = store.rows["st_old"]["content"]
    assert c["review_bucket"] == "consent" and c["review_reason"] == "small_needs_consent" and "review_note" not in c


def _tmp_dir():
    import tempfile
    return tempfile.mkdtemp()


def test_acc_key():
    assert tr.acc_key("Foo.Bar") == "@foo.bar" and tr.acc_key("@X") == "@x" and tr.acc_key(None) == ""


# 제목이 달라도 같은 행사 (2026-11-29 운영자 «데이터 가져올때 중복 검사 안해?»)
def _row(rid, title, start, end, venue, url, desc=""):
    return {"id": rid, "status": "REVIEW", "source_url": url,
            "content": {"title": title, "description": desc, "ai_suggestion": {"date_start": start, "date_end": end, "venue": venue, "account": "x", "role": "group"}}}


EV2 = [{"id": "e1", "title": "정시네 개인전 〈시선이 머무는 곳〉", "event_date_start": "2026-11-26", "event_date_end": "2026-12-02",
        "venue": "18-1갤러리", "original_url": "https://www.instagram.com/p/Dfn_pHpj9fI/"},
       {"id": "e2", "title": "하우스 오픈", "event_date_start": "2026-12-26", "event_date_end": "2026-12-26",
        "venue": "백양문화예술회관 (공연장)", "original_url": "https://booking.naver.com/x"}]


def test_same_instagram_post_as_published_is_duplicate_even_without_dates():
    d = tr.plan([_row("r1", "《남구 그리고 기억》 전시를 마치고", "", "", "", "https://www.instagram.com/p/Dfn_pHpj9fI/")], EV2, TODAY)[0]
    assert d["result"] == "DUPLICATE" and d["dup_of"].startswith("정시네")


def test_same_venue_and_dates_with_event_name_in_text_is_duplicate():
    d = tr.plan([_row("r2", "부산의 빛! 우리 공연의 숨어 있는 존재!", "2026-12-26", "2026-12-26", "백양문화예술회관", "https://www.instagram.com/p/DgAdkHVt3aQ/",
                      "다시 돌아온! 하우스 오픈! 12월 26일 오후5시 백양문화예술회관")], EV2, TODAY)[0]
    assert d["result"] == "DUPLICATE" and d["dup_of"] == "하우스 오픈"


def test_same_venue_and_dates_without_event_name_waits_for_screen_not_human():
    # 2026-12-05 운영자 «중복검사를 먼저 해서 사람판단으로 오는거 아니야?»: 같은 장소·같은 기간이라는 이유만으로 사람 판단에 보내지 않는다
    d = tr.plan([_row("r4", "바람이 전하는 말", "2026-12-26", "2026-12-26", "백양문화예술회관", "https://www.instagram.com/p/Yyy/")], EV2, TODAY)[0]
    assert d["bucket"] != "human" and d["rule"] != "same_place_date"


def test_event_name_words_in_other_order_is_duplicate_2026_12_05():
    ev = [{"id": "e9", "title": "온기(溫氣)365 — 한옥에서 즐기는 미리 크리스마스", "event_date_start": "2026-12-25", "event_date_end": "2026-12-25",
           "venue": "김해한옥체험관 마당", "original_url": "https://example.org/1", "insta_post_url": None}]
    d = tr.plan([_row("r5", "한옥에서 즐기는 미리 크리스마스, 온기(溫氣)365", "2026-12-25", "2026-12-25", "김해한옥체험관 마당", "https://www.instagram.com/p/Aaa/")], ev, TODAY)[0]
    assert d["status"] == "DUPLICATE"
    # 장소가 달리 적혀도 이름의 낱말이 글에 다 있고 기간 안이면 중복
    d = tr.plan([_row("r6", "크리스마스엔 한옥에서 — 온기 365 미리 즐기는 날", "2026-12-25", "2026-12-25", "", "https://www.instagram.com/p/Bbb/")], ev, TODAY)[0]
    assert d["status"] == "DUPLICATE"
    # 낱말 하나만 겹치면(장소도 다름) 중복이 아니다
    d = tr.plan([_row("r7", "크리스마스 재즈의 밤", "2026-12-25", "2026-12-25", "부산 재즈클럽", "https://www.instagram.com/p/Ccc/")], ev, TODAY)[0]
    assert d["status"] != "DUPLICATE"


def test_same_venue_other_dates_is_not_duplicate():
    d = tr.plan([_row("r3", "다른 공연", "2026-12-27", "2026-12-27", "백양문화예술회관", "https://www.instagram.com/p/Zzz/")], EV2, TODAY)[0]
    assert d["result"] != "DUPLICATE"


# 2026-12-01 운영자 반려·코멘트로 더한 규칙 — 걸려야 할 것 / 공개한 글이라 걸리면 안 되는 것
def _ne(title, desc=""):
    return tr.not_event({"title": title, "description": desc}, {})


def test_not_event_rules_2026_12_01():
    hit = {
        "1️⃣7️⃣ 밀락 루체 페스타｜부산": "roundup",
        "추운 날, 아이랑 어디 갈까? ❄️": "roundup",
        "아이들과 방문하기 좋은 곳": "roundup",
        "❄️ 추운 겨울에도 따뜻하게 만나는 남해 이야기! 가볼만한 곳": "roundup",
        "✨제32회 동래읍성역사축제 하이라이트✨": "recap",
        "[12월 김해한글박물관 운영 일정 안내]": "notice",
        "산타마을 방문 전, 꼭 확인해야 할 FAQ!": "notice",
        "2026년 남구 구정업무 만족도 조사": "notice",
        "희망2027나눔캠페인": "campaign",
        "🎤 2026 제10회 보물섬남해 실버가요제 참가자 모집 🎶": "recruit",
        "내가 가장 가보고 싶은 '한우물가게' 추천 이벤트!": "promo",
    }
    for title, rule in hit.items():
        got = _ne(title)
        assert got and got[0] == rule, (title, got)
    assert _ne("울산 크리스마스 마켓", "🎄🔥 이번 주말 어디 갈까? ❄️ 12월 첫째 주 전국 축제 TOP 20 📅 2026.12.5")[0] == "roundup"
    assert _ne("발레축제", "#지난기록 2026 부산·경남발레축제")[0] == "recap"
    keep = [
        ("신카이 마코토 하이라이트 필름콘서트", ""),
        ("제11회 진주크리스마스트리 참빛문화축제", "12월 5일부터 진주성 일원"),
        ("극단 큰들 특별공연 〈하동 박치화〉", "관객 참가자 모집 중"),
        ("전시 《미물 Small Things》", "매주 월요일 휴관"),
    ]
    for title, desc in keep:
        assert _ne(title, desc) is None, (title, _ne(title, desc))


def test_not_art_rules_2026_12_04():
    """운영자 12/4 «행사도 아닌 것들이 왜 이렇게 많이 올라오는거야» — 11/25~12/3 운영자 반려 글에서 고른 규칙.
    12/1 시험에서 남기던 원데이 클래스·트레킹·웰니스 프로그램은 세션 판단이었고, 운영자는 그 뒤 «원데이클래스 해당 아님»
    «교육은 대상 아님» «투어는 대상 아님»으로 반려했다."""
    hit = {
        ("함안박물관 성인 원데이 클래스 - 아라홍련 클레이 비누 만들기", ""): "not_art",
        ("객주, 장사의 시대 특별초청강연회", "강연 안내"): "not_art",
        ("2026 고려대장경 판각체험학교 판각전시회", ""): "not_art",
        ("2026 설천면주민자치센터 그림반 정기회원전", ""): "not_art",
        ("낙동강따라 가을명산 스탬프투어", ""): "not_art",
        ("2026 부림창작공예촌 입주예술인 모집", ""): "recruit",
        ("사뿐사뿐 성산산성 트레킹", "참가자 모집 · 끝나고 설문조사에 참여해 주세요"): "no_art",
        ("겨울철 안전위험요소, 안전신문고로!", ""): "not_art",
        ("사천에 4,400세대 신도시 들어선다?!", "사천선인 공공주택지구"): "no_art",
        ("❄️ 추운 겨울에도 따뜻하게 만나는 남해 이야기!", "바래길 인근 실내 여행지 3곳을 소개합니다"): "no_art",
        ("넘버리스트 공개", "뮤지컬 블라인디드 아일랜드는 총 20개의 넘버"): "teaser",
        ("블루: 만나다》 참여 작가님들의 작품을 소개드립니다💙", "블루아트 특별전"): "teaser",
        ("공연 및 프로그램을 소개합니다. 💜", "한형석 자유아동극장의 2027년 1~3월 공연"): "roundup",
        ("한글의 품 : 천갑녕", "전시 개막식 행사 진행으로 인해 아래와 같이 임시 휴관하오니"): "notice",
        ("그동안 웁스를 찾아와 주시고", "웁스 시즌 1, 막을 내렸습니다!"): "recap",
    }
    for (title, desc), rule in hit.items():
        got = _ne(title, desc)
        assert got and got[0] == rule, (title, got)
    # 운영자가 공개 승인한 글(12/1~12/3)은 걸리지 않는다
    keep = [
        ("베를린 천사의 시", "빔 벤더스의 걸작, 칸영화제 감독상 수상"),
        ("12월 가치봄 상영작", "한글자막CC로 만나는 한국영화"),
        ("Heritage Light Show’와 함께", "Light Show"),
        ("2026 통영예술포럼 및 컨퍼런스", "통영의 다음을 이야기하다"),
        ("버추얼팝업스페이스 12월 프로그램 오후의 필름레터×오리고 클래식", "클래식 공연"),
        ("차 없는 거리 축제 리을눈꽃페스타가", "일정 변경 안내"),
        ("광안리 M 드론 x 레이저쇼", ""),
        ("덕화 미식 아카데미", "셰프와 함께하는 공연"),
    ]
    for title, desc in keep:
        assert _ne(title, desc) is None, (title, _ne(title, desc))


def test_not_art_skips_rows_moved_by_admin():
    r = row("moved", "덕화 미식 모임", "2026-12-05", "2026-12-05", review_bucket="human",
            review_reason="admin_moved_from_candidate", review_moved_by="pick.art.pica@gmail.com")
    d = tr.classify(r, TODAY, tr.published_index([]))
    assert d["result"] is None and d["bucket"] == "human"
    r2 = row("auto", "덕화 미식 모임", "2026-12-05", "2026-12-05", screened=False)
    assert tr.classify(r2, TODAY, tr.published_index([]))["rule"] == "no_art"


def test_not_art_keeps_concerts_and_exhibitions_2026_12_04():
    """12/4 대기함 dry-run 에서 잘못 걸린 글"""
    for title, desc in [
        ("2026 김뜻돌 클럽 투어 [하나에게]", "라이브"),
        ("바이올리니스트 이진클래스연주회", ""),
        ("여성작가살이 부산전 《맨살의 우리》", "이번 전시는 … 참여 작가들은 ‘왜 나는 나인가?’라는 질문을"),
        ("loading 하중", "2026 홍티아트센터 오픈라운지 《우연의 접점》 입주작가들의 작업 이야기와 스튜디오 공간을 공개합니다"),
    ]:
        assert _ne(title, desc) is None, (title, _ne(title, desc))
    assert _ne("「객주, 장사의 시대」 어린이 전시해설 프로그램", "")[0] == "not_art"


def test_new_rows_wait_for_claude_screen_2026_12_04():
    """운영자 12/4 «키워드만 가지고 하면 안되고 네가(클로드앱)이 한번 더 해서 대기열로 넣어야지»"""
    idx = tr.published_index([])
    new = row("new", "극단 정기공연", "2026-12-05", "2026-12-06", screened=False)
    assert (tr.classify(new, TODAY, idx)["rule"], tr.classify(new, TODAY, idx)["bucket"]) == ("needs_screen", "screen")
    # 판별 대기 줄도 끝난 것·다루지 않는 글은 먼저 걸러진다
    assert tr.classify(row("old", "지난 공연", "2026-11-01", "2026-11-02", screened=False), TODAY, idx)["result"] == "EXPIRED"
    assert tr.classify(row("edu", "어린이 교육 프로그램", "2026-12-05", "2026-12-05", screened=False), TODAY, idx)["rule"] == "not_art"
    # 이미 판별 대기에 있는 줄은 그대로(판별이 끝나야 무더기를 단다)
    wait = row("wait", "극단 정기공연", "2026-12-05", "2026-12-06", screened=False, review_bucket="screen", review_reason="needs_screen")
    assert tr.classify(wait, TODAY, idx)["rule"] == "kept"
    # Claude 가 행사로 본 줄은 낱말 규칙(not_art)이 다시 빼지 않는다
    ok = row("ok", "창작 판소리 체험 공연", "2026-12-05", "2026-12-06")
    assert tr.classify(ok, TODAY, idx)["rule"] == "official_complete"
    # 무더기가 이미 있던 줄(판별 전에 들어온 줄)은 옮기지 않는다
    old = row("oldb", "극단 정기공연", "2026-12-05", "2026-12-06", screened=False, review_bucket="human", review_reason="no_venue")
    assert tr.classify(old, TODAY, idx)["rule"] == "kept"


def test_web_not_event_2026_12_05():
    """누리집 수집분 제목 거름(운영자 12/5 «둘 다 고쳐» — 회원전·대회)"""
    hit = {
        "창원시수석인연합회 제 40회 회원전": "not_art",
        "제41회 Aplus 전국학생미술대회": "contest",
        "제 8회 김해시 주민자치센터 교양강좌 경진대회": "not_art",
        "김주석미술상 제5회 자유상상화 전국미술공모전": "contest",
        "제2회 김해시수도박물관 전국 어린이 사생대회": "contest",
        "2026 꿈의 무용단 사천 결과발표회": "not_art",
    }
    for t, rule in hit.items():
        got = tr.web_not_event(t)
        assert got and got[0] == rule, (t, got)
    for t in ["안전기지 Safe Base", "콘크리트 심포니 이혜빈 작곡 발표회", "제49회 경상남도미술대전 입상작 전시",
              "진성쑈", "솔향의 8050", "창원시립교향악단 제381회 정기연주회", "「꽃을 사랑한 화가, 미셸 앙리」展"]:
        assert tr.web_not_event(t) is None, (t, tr.web_not_event(t))


def test_queue_rows_about_same_event_keep_one_2026_12_05():
    rows = [_row("q1", "바늘 그림 40년 — 김희숙 자수 개인전", "2026-12-14", "2026-12-25", "갤러리 봉선화", "https://www.instagram.com/p/Q1/"),
            _row("q2", "바늘 그림 40년", "2026-12-14", "2026-12-25", "갤러리 봉선화", "https://www.instagram.com/p/Q2/", desc="김희숙 작가의 자수 전시가 열립니다"),
            _row("q3", "김희숙 자수 개인전 〈바늘 그림 40년〉", "", "", "갤러리 봉선화", "https://www.instagram.com/p/Q3/"),   # 날짜를 못 읽은 글
            _row("q4", "A LITTLE PEACE 전시", "2026-12-14", "2026-12-25", "갤러리 봉선화", "https://www.instagram.com/p/Q4/")]   # 같은 곳의 다른 전시
    for r in rows:
        r["content"]["review_bucket"] = "consent"
    ds = {d["id"]: d for d in tr.plan(rows, [], TODAY)}
    closed = sorted(k for k, d in ds.items() if d["status"] == "DUPLICATE")
    # 세 글 가운데 하나만 남는다(날짜가 있고 본문이 긴 글). 날짜 없는 q3 는 남기지 않는다
    assert len(closed) == 2 and "q3" in closed and "q4" not in closed
    assert all(ds[k]["rule"] == "queue_same" and "대기함의 같은 행사" in ds[k]["note"] for k in closed)
    assert ds["q4"]["status"] == "REVIEW"


def test_queue_same_keeps_official_candidate_over_consent_row():
    a = _row("c1", "2026 초량천 버스킹 〈초스킹〉", "2026-12-04", "2026-12-05", "초량천 중앙다리 일대", "https://www.instagram.com/p/C1/")
    b = _row("c2", "2026 초량천 버스킹 「초스킹」", "2026-12-04", "2026-12-05", "초량천 중앙광장", "https://www.instagram.com/p/C2/")
    a["content"]["review_bucket"] = "consent"; a["content"]["ai_suggestion"]["account"] = "fill.the.jeongdogi"
    b["content"]["review_bucket"] = "candidate"; b["content"]["ai_suggestion"]["account"] = "busan_donggu"
    ds = {d["id"]: d for d in tr.plan([a, b], [], TODAY)}
    assert ds["c1"]["status"] == "DUPLICATE" and ds["c2"]["status"] == "REVIEW"


def test_informant_small_performer_goes_to_consent():
    """2026-12-06 운영자 «사람판단도 1차적으로 선별이 되서 올라와야지 … 동의필요로 보내고 dm을 보내야지»"""
    rows = [
        row("inf_band", "밴드 쇼케이스", "2026-12-19", "2026-12-19", role="informant", account="busan_indie"),
        row("inf_official", "시립 공연", "2026-12-19", "2026-12-19", role="informant", account="busan_indie"),
        row("inf_none", "누가 하는지 모름", "2026-12-19", "2026-12-19", role="informant", account="busan_indie"),
        row("inf_standing", "상시 동의 팀 공연", "2026-12-20", "2026-12-20", role="informant", account="busan_indie"),
    ]
    perf = {"inf_band": ("@pandagetdummy", "group"), "inf_official": ("@city_hall", "official"),
            "inf_standing": ("@corner_theater", "artist")}
    for r in rows:
        if r["id"] in perf:
            r["content"]["ai_suggestion"]["performer"], r["content"]["ai_suggestion"]["performer_role"] = perf[r["id"]]
    got = {d["id"]: (d["rule"], d["result"], d.get("note")) for d in tr.plan(rows, [], TODAY, frozenset({"@corner_theater"}))}
    assert got["inf_band"] == ("informant_needs_consent", "consent", "공연자 @pandagetdummy 허락 필요(제보 계정 글)")
    assert got["inf_official"][:2] == ("informant", "human")
    assert got["inf_none"][:2] == ("informant", "human")
    assert got["inf_standing"][:2] == ("standing_consent", "candidate")
