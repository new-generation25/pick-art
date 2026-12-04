"""같은 행사 판정 (중복 검수). publish_verified·dedupe_published·insta_state 가 같이 쓴다.

2026-11-26 보완(문화정보 수집 세션 요청, 사용자 «중복데이터가 없도록 검수절차 더 보완»):
- 예전 loose() 는 대괄호를 모두 [지역] 표기로 보고 지워서 「연극 [더 드레서]」가 빈 제목이 됐다 → 중복을 못 잡았다.
  이제 지역 이름이 든 대괄호만 지우고, 다른 대괄호는 기호만 지운다. 그래도 비면 원래 제목에서 기호만 뺀 값으로 본다.
- 묶음 축제(12/1~12/5)와 그 안의 일자별 공연(「(12.01)」 꼬리, 하루짜리)은 중복이 아니다.
"""
import re

# 대괄호 안에 오면 «지역 표기»로 보는 이름 (경남 18 시군·부산 16 구군·옛 시 이름·광역)
REGION_WORDS = {
    "경남", "부산", "창원", "마산", "진해", "진주", "통영", "사천", "김해", "밀양", "거제", "양산", "의령", "함안", "창녕",
    "고성", "남해", "하동", "산청", "함양", "거창", "합천", "중구", "서구", "동구", "영도", "영도구", "부산진", "부산진구",
    "동래", "동래구", "남구", "북구", "해운대", "해운대구", "사하", "사하구", "금정", "금정구", "강서", "강서구", "연제",
    "연제구", "수영", "수영구", "사상", "사상구", "기장", "기장군", "서울", "대구", "울산", "광주", "대전", "인천", "세종",
}
_DATE_TAIL = re.compile(r"\(\s*\d{1,2}\s*[./]\s*\d{1,2}\s*\)")


def norm(title: str) -> str:
    """중복 판정용 제목: [지역]·(괄호) 안을 빼고 한글·영문·숫자만 남긴다.
    출처마다 기호가 달라도(쉼표·×·⨉·＜＞·〈〉 등) 같은 제목으로 본다(2026-11-26 「콘서트누리, 플라워」 vs 「콘서트누리 ⨉ 플라워」)."""
    t = re.sub(r"\[[^\]]*\]|\([^)]*\)", "", title or "").lower()
    t = re.sub(r"[×⨉✕]", "x", t)
    t = re.sub(r"(?<=\s)x(?=\s)", " ", t)  # 「A x B」「A × B」처럼 띄어 쓴 x 는 기호로 본다
    return re.sub(r"[^0-9a-z가-힣]", "", t)


def _strip_region_brackets(title: str) -> str:
    """[지역] 대괄호만 지우고, 다른 대괄호는 괄호 기호만 지운다(안 글자는 남긴다)"""
    def repl(m):
        inner = m.group(1).strip()
        return " " if inner.replace(" ", "") in REGION_WORDS else f" {inner} "
    return re.sub(r"\[([^\]]*)\]", repl, title or "")


def loose(title: str) -> str:
    """이미 공개된 행사와 견줄 느슨한 제목: [지역]·연극/뮤지컬/오페라 접두·〈〉<> 기호·공백·연도를 뺀다(norm 위에).
    ×를 x로 본다(11/26 중복 「한화클래식 2026: …」 「A × B」)."""
    t = _strip_region_brackets(title).strip()
    t = re.sub(r"^(연극|뮤지컬|오페라)\s*", "", t)
    t = re.sub(r"(?<!\d)20\d\d(?!\d)", "", t).replace("×", "x")
    out = norm(t)
    if not out:  # 그래도 비면 원래 제목에서 기호만 뺀 값
        out = re.sub(r"[^0-9a-z가-힣]", "", (title or "").lower())
    return out


def similar(a: str, b: str) -> bool:
    """느슨한 제목이 같거나, 짧은 쪽(3글자 이상)이 긴 쪽에 들어 있으면 같은 행사로 본다"""
    if not a or not b:
        return False
    short, long_ = (a, b) if len(a) <= len(b) else (b, a)
    return short == long_ or (len(short) >= 3 and short in long_)


def words(title: str) -> frozenset:
    """제목 낱말 묶음(순서 무시): [지역]·(괄호)·기호를 빼고 띄어쓰기로 가른다.
    2026-11-26 「제82회 부산시립교향악단 기획음악회: 청소년 협주곡의 밤 [부산]」(KOPIS) vs
    「부산시립교향악단 기획음악회 제82회 청소년 협주곡의 밤」(부산문화회관) — 낱말 순서만 달라 similar 로 못 잡았다"""
    t = _strip_region_brackets(title)
    t = re.sub(r"\([^)]*\)", " ", t).lower()
    t = re.sub(r"(?<!\d)20\d\d(?!\d)", " ", t)
    return frozenset(w for w in (re.sub(r"[^0-9a-z가-힣]", "", x) for x in t.split()) if w)


def same_url(a: str, b: str) -> bool:
    """원문 주소가 같은가: http/https·www·끝 / 차이는 무시한다(같은 기관 글을 KOPIS 와 기관 누리집이 함께 가리킨 경우)"""
    def n(u):
        u = (u or "").strip().lower()
        u = re.sub(r"^https?://(www\.)?", "", u)
        return u.rstrip("/")
    return bool(n(a)) and n(a) == n(b)


def is_bundle_and_day(a: dict, b: dict) -> bool:
    """묶음 축제와 그 안의 일자별 공연: 끝나는 날이 다르고, 한쪽 제목에 「(12.01)」 같은 날짜 꼬리가 있다"""
    if (a.get("event_date_end") or "") == (b.get("event_date_end") or ""):
        return False
    return bool(_DATE_TAIL.search(a.get("title") or "") or _DATE_TAIL.search(b.get("title") or ""))


def same_event(a: dict, b: dict) -> bool:
    """두 events 행이 같은 행사인가: 시작일·지역이 같고, 느슨한 제목이 비슷하고, 묶음/일자별 관계가 아니다"""
    if (a.get("event_date_start") or "") != (b.get("event_date_start") or ""):
        return False
    if (a.get("region") or "") != (b.get("region") or ""):
        return False
    if is_bundle_and_day(a, b):
        return False
    if similar(loose(a.get("title")), loose(b.get("title"))):
        return True
    # 낱말 순서만 다른 제목(낱말 3개 이상이 모두 같음)
    wa, wb = words(a.get("title")), words(b.get("title"))
    if len(wa) >= 3 and wa == wb:
        return True
    # 출처가 다른 두 행이 같은 원문 주소를 가리킴(KOPIS 와 기관 누리집). 같은 출처끼리는 보지 않는다 —
    # 인스타·블로그 글 하나에 행사 여러 개가 실리면 주소가 같아도 다른 행사다(11/26 미리보기에서 확인)
    if (a.get("source") or "") != (b.get("source") or ""):
        return same_url(a.get("original_url"), b.get("original_url")) or same_show_other_source(a, b)
    return False


# 2026-12-05 운영자 «공개된 행사 중복 … 고쳐»: KOPIS 와 공연장 누리집·인스타가 같은 공연을 다른 제목으로 실어
# («창원시립합창단 제202회 정기연주회» / «제202회 창원시립합창단 정기연주회: 헨델 오라토리오, 메시아») 둘 다 공개돼 있었다(14쌍).
# 출처가 다르고 시작·끝나는 날·장소가 같으면, 제목에 6글자 넘게 겹치는 부분(일반 말 빼고)이 있을 때 같은 공연으로 본다.
_GENERIC = {"정기연주회", "정기공연", "송년음악회", "신년음악회", "크리스마스", "기획공연", "초청공연", "부산국제", "음악회", "콘서트",
            "특별공연", "갈라콘서트", "송년콘서트", "신년콘서트", "브런치콘서트"}
_VENUE_NOISE = re.compile(r"\(재\)|재단법인|창원문화재단|문화재단|[^0-9a-z가-힣]")
_VENUE_UNKNOWN = {"", "기타", "공연장소", "장소", "미정"}


def _venue_key(v: str) -> str:
    return _VENUE_NOISE.sub("", (v or "").lower())


def same_venue(a: str, b: str) -> bool:
    """장소가 같은가(한쪽이 비었거나 «기타»면 같다고 본다): 기호·«(재)»·«창원문화재단» 을 빼고 한쪽이 다른 쪽을 품거나 앞 4글자가 같다"""
    ka, kb = _venue_key(a), _venue_key(b)
    if ka in _VENUE_UNKNOWN or kb in _VENUE_UNKNOWN:
        return True
    return ka in kb or kb in ka or (len(ka) >= 4 and len(kb) >= 4 and ka[:4] == kb[:4])


def same_show_other_source(a: dict, b: dict) -> bool:
    from difflib import SequenceMatcher
    if (a.get("event_date_end") or a.get("event_date_start")) != (b.get("event_date_end") or b.get("event_date_start")):
        return False
    if not same_venue(a.get("venue"), b.get("venue")):
        return False
    la, lb = loose(a.get("title")), loose(b.get("title"))
    m = SequenceMatcher(None, la, lb, autojunk=False).find_longest_match(0, len(la), 0, len(lb))
    common = la[m.a:m.a + m.size]
    return m.size >= 6 and common not in _GENERIC


def keep_rank(row: dict) -> int:
    """중복 중 남길 쪽(작을수록 남김): KOPIS → 기관 누리집 등 → 인스타그램 → 웹검색"""
    s = row.get("source") or ""
    if s == "KOPIS":
        return 0
    if s == "인스타그램":
        return 2
    if s == "웹검색":
        return 3
    return 1
