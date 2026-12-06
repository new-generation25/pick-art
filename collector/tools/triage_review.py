"""인스타 후보(raw_posts.status='REVIEW') 정리: 끝난 것·이미 공개된 것은 상태를 바꾸고, 남은 것에는 무더기를 단다.

계약: specs/003-ops-automation/contracts/review-triage.md
규칙(위에서부터 처음 맞는 것)
  1. 끝나는 날(없으면 시작일) < 오늘(KST)             → status EXPIRED      review_reason ended
  2. 공개된 행사와 같음(시작일 같고 제목 한쪽이 다른 쪽을 포함,
     review_instagram.py --export 와 같은 판정)        → status DUPLICATE    review_reason published_same
     (+ 같은 인스타 게시물 · 같은 장소·기간 · 같은 제목이고 시작일이 공개 행사 기간 안)
  2-1. 피카가 다루지 않는 글(NOT_EVENT: 행사 모음 · 모집·공모 · 홍보·기념 이벤트 · 도서관 책·독서 이벤트
       · 지난 행사 기록·후기 · 운영 안내·조사 · 캠페인·기부 · 예고·작가 소개
       · 제목이 교육·강연·체험·모집 등(not_art) · 문화예술 낱말이 하나도 없음(no_art))
                                                        → status REJECTED     review_reason roundup·recruit·promo·library_book·recap·notice·campaign
                                                                              ·teaser·not_art·no_art
     (2026-11-29·12-01·12-04 운영자 코멘트·반려. 공개 승인된 글은 건너뜀. 이미 무더기가 있는 줄에도 적용.
      같은 규칙을 수집(insta_browser_scraper.collect_account)에서도 써서 처음부터 대기함에 올리지 않는다)
  2-1b. 대기함 글끼리 같은 행사(같은 날짜 + 이름 낱말이 겹침) → 하나만 남기고 status DUPLICATE   queue_same
  2-2. 무더기가 없고 Claude 판별(content.screen)을 아직 안 받은 새 글 → bucket screen   needs_screen
       (2026-12-04 운영자 «키워드만 가지고 하면 안되고 네가(클로드앱)이 한번 더 해서 대기열로 넣어야지».
        관리자 대기함에는 보이지 않는다. tools/screen_review.py 가 Claude 판별 결과로 3~5 를 단다)
  3. role artist·group                                 → bucket consent      small_needs_consent
     단, 출처 계정이 상시 동의(whitelist.score_detail 「상시동의:」 꼬리, 철회 계정 제외)이고 날짜가 있으면
                                                        → bucket candidate    standing_consent (review_note «상시 동의 @계정»)
     (2026-11-26 사용자 «앞으로의 정보제공 항목에 동의 체크해놔». 이미 small_needs_consent 로 동의 필요에 간 줄도 옮긴다)
  4. role official + 날짜 + 장소                        → bucket candidate    official_complete
  5. 그 밖                                             → bucket human        informant · no_date · image_only · no_venue
  이미 review_bucket 이 있는 줄은 1·2만 다시 본다(사람이 바꾼 무더기를 덮어쓰지 않는다). 지우지 않는다.

사용 (collector 폴더에서. 마지막 줄이 한 줄 요약)
  python tools/triage_review.py --dry-run          바꾸지 않고 logs/triage/triage_<날짜>.json 에 줄마다 {id,title,rule,result}
  python tools/triage_review.py --apply            적용. 바꾼 줄을 logs/triage/applied_<날짜시각>.json 에 남긴다
  python tools/triage_review.py --undo <목록 파일>  그 적용에서 바꾼 줄을 이전 상태·무더기로 되돌린다(그사이 바뀐 줄은 건너뜀)
"""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from naver_blog_scraper import _norm  # noqa: E402  review_instagram.py 의 중복 판정이 쓰는 제목 정리

KST = timezone(timedelta(hours=9))
ISO = re.compile(r"^20\d\d-\d\d-\d\d$")
LOG_DIR = os.path.join(HERE, "logs", "triage")
PAGE = 1000
# 장소 칸에 장소 대신 들어간 빈 이름표(추출이 칸 이름만 가져온 것)는 장소 없음으로 본다
VENUE_PLACEHOLDERS = {"공연장소", "장소", "행사장소", "전시장소", "미정", "장소미정", "추후공지", "추후안내"}
LABEL = {"EXPIRED": "만료", "DUPLICATE": "중복", "REJECTED": "다루지 않음", "consent": "동의 필요", "candidate": "공개 후보",
         "human": "사람 판단", "screen": "판별 대기"}

# 피카가 다루지 않는 글 (2026-11-29 운영자가 «공개 후보»에 남긴 코멘트: «모집홍보 제외» «책소개는 제외»
# «(도서관 퀴즈·챌린지) 행사는 제외» «이런 홍보성 게시물 왜 들어온거야» «행사모음은 우리가 다루지 않음»).
# 운영자가 이미 공개 승인(publish_approved_at)한 글에는 쓰지 않는다. 걸리면 REJECTED + review_reason(규칙 이름).
NOT_EVENT = [
    ("roundup", "행사 모음", re.compile(
        r"(행사|축제|공연|전시|문화예술|문화)\s*(·\s*\S+\s*)?모음|한눈에\s*보는|이달의\s*(행사|공연|전시|문화)"
        r"|\d{1,2}\s*월\s*(의\s*)?(문화|축제)?\s*행사\s*(안내|모음|일정|소식)")),
    ("recruit", "모집·공모", re.compile(
        r"(입주|레지던시|작가|예술인|단원|강사|직원|자원\s*봉사|봉사자|서포터즈|기자단|도슨트|출연진|배우)\S{0,6}\s*(모집|공모)"
        r"|공모전|공모\s*(안내|요강|공고)|모집\s*(공고|요강)")),
    ("promo", "홍보·기념 이벤트", re.compile(
        r"달성\s*기념|이용자\s*\d+\s*만|(댓글|팔로우|인증|경품|공유|리그램)\s*이벤트")),
    # 2026-12-01 운영자 반려·코멘트(«종합정보 반려», «묶음 콘텐츠 취급 안함», «가볼만한곳은 취급 안함», «참가자 모집은 행사가 아님»,
    # «이벤트는 문화예술 정보가 아님», «단순홍보, 휴관, 이벤트 안내 등은 피카가 취급하는 정보가 아님»)과 같은 날 대기 글 재검증 74건.
    # 공개된 인스타 글(PUBLISHED)에 하나도 걸리지 않는 것만 넣었다 — 원데이 클래스·교육 프로그램·참가자 모집이 본문에 있는 글은
    # 운영자가 공개한 것이 있어 넣지 않았고(제목에 «참가자 모집»이 있을 때만), 조사는 제목에서만 본다(공개 행사 본문의 «설문조사»).
    ("roundup", "행사 모음", re.compile(r"TOP\s*\d+(?=\s|$|📅|✨)", re.I)),
    ("recap", "지난 행사 기록·후기", re.compile(
        r"#?지난\s*기록|현장\s*스케치|(행사|공연|축제|전시)\s*후기|축제\s*하이라이트|하이라이트\s*영상"
        r"|(공연|행사|전시|축제)[을를]?\s*(성공적으로\s*)?마쳤|함께\s*(즐긴|했던)\s*하루|생생한\s*순간|📸\s*REVIEW|체험\s*후기|수업\s*후기")),
    ("notice", "운영 안내·조사", re.compile(r"운영\s*(일정|시간)\s*안내|휴관일?\s*안내|이전\s*안내")),
    ("campaign", "캠페인·기부", re.compile(r"나눔\s*캠페인|기부\s*(방법|안내)|성금|모금")),
    ("promo", "홍보·기념 이벤트", re.compile(r"(추천|퀴즈|응모|증정|선착순)\s*이벤트|선착순\s*증정")),
]
# 제목에서만 보는 것(본문에 나오면 공개한 행사도 걸린다)
NOT_EVENT_TITLE = [
    ("roundup", "행사 모음", re.compile(
        r"^\s*(?:\d️?⃣)+|어디\s*갈까|가볼\s*만한\s*곳|가볼만한|아이(랑|와|들과)\s*(어디|방문하기|가기)"
        r"|방문하기\s*좋은\s*곳|나들이\s*(코스|명소|추천)")),
    ("recruit", "모집·공모", re.compile(r"(참가|참여)자\s*모집|체인저\s*모집")),
    ("notice", "운영 안내·조사", re.compile(r"FAQ|만족도\s*조사|설문\s*조사", re.I)),
]
# 2026-12-04 운영자 «행사도 아닌 것들이 왜 이렇게 많이 올라오는거야. 최초에 가져올때 걸러져야 할것들이 대부분».
# 11/25~12/3 운영자가 «행사 아님·기타»로 반려한 인스타 글 90건과 운영자가 공개 승인한 글(11/20 뒤 56건, 전체 기간 50건·허락 DM 18건)을
# 나란히 놓고 고른 규칙. 운영자가 승인한 글에는 하나도 걸리지 않고, 반려 90건 중 55건이 걸린다(12/4 DB 대조).
# 걸리는 공개 글은 자동 공개(155건 중 44)·세션 대리 승인(70건 중 24)뿐이었다(교육·클래스·체험·빛거리 등).
# 운영자 반려 코멘트: «강연제외» «교육은 대상 아님» «투어는 대상 아님» «팝업 제외» «단독 플리마켓 대상 아님» «원데이클래스 해당 아님»
# «정식 공연이 아닌 체험에 가까움» «교양강좌 전시회임» «체험 전시회임» «모집은 대상 아님» «문화예술 행사 아님» «종합정보는 반영 안함»
NOT_EVENT += [
    ("teaser", "같은 행사 예고·작가 소개", re.compile(r"넘버\s*리스트|메이킹\s*(영상|필름)|캐스팅\s*공개")),
    ("roundup", "행사 모음", re.compile(
        r"공연\s*일정\s*안내|\d{1,2}\s*월\s*(공연|전시|프로그램)\s*(일정|안내|소개)|프로그램을\s*소개|(공연|전시)\s*및\s*프로그램")),
    ("notice", "운영 안내·조사", re.compile(r"임시\s*휴관|이용\s*동선|동선\s*안내|시설\s*이용\s*안내")),
    ("recap", "지난 행사 기록·후기", re.compile(r"막을\s*내렸|가게\s*된\s*전시|다녀왔")),
]
# 이미 연 전시의 작가·작품 소개 글(제목에서만 본다. 전시 안내 본문에도 «참여 작가»가 나온다)
NOT_EVENT_TITLE.append(("teaser", "같은 행사 예고·작가 소개", re.compile(r"작품을?\s*소개(해|드)|작가\s*소개|참여\s*작가")))
# 제목에 이 말이 있으면 문화예술 공연·전시가 아니라 교육·강연·체험·모집·행정 소식이다.
# «투어»는 스탬프·도보·역사·해설 투어만(«클럽 투어»는 공연). 제목에 연주회·음악회처럼 분명한 공연 말이 있으면 쓰지 않는다(«이진클래스연주회»)
NOT_ART_TITLE = re.compile(
    r"강연|강의|특강|강좌|학술\s*대회|세미나|설명회|공유회|교육|교실|(결과|성과|수료|학습|학예)\s*발표회|(스탬프|도보|역사|건축|시티|해설|야간|문화)\s*투어|스탬프"
    r"|전시\s*해설|챌린지|팝업\s*(스토어|오픈|매장|마켓)"
    r"|플리\s*마켓|원데이|클래스|만들기|체험|서포터즈|모집|이벤트|EVENT|박람회|상담|봉사|캠페인|안전\s*(교육|점검|수칙|신고|위험|관리)|안전신문고|예방|신고\s*(대상|센터|안내)|휴관|홍보대사"
    r"|수료전|회원전|컨설팅|채용|장터|공청회|간담회|개소|준공|착공|개통", re.I)
# 제목·본문 앞부분(400자)에 이런 말이 하나도 없으면 문화예술 행사 글이 아니다(구청 소식·관광 소개·안전 안내 등).
# 운영자가 승인한 글은 모두 이 중 하나가 있었다(«2026 통영예술포럼»은 «예술 포럼»으로 들어온다)
ART_WORD = re.compile(
    r"공연|음악회|콘서트|연주|리사이틀|독주회|독창회|오페라|뮤지컬|연극|극단|무용|발레|댄스|국악|판소리|창극|마당극|인형극|합창"
    r"|오케스트라|교향|앙상블|재즈|밴드|힙합|라이브|버스킹|DJ|전시|개인전|단체전|초대전|기획전|특별전|展|아트페어|비엔날레|갤러리|미술관"
    r"|상영|영화|시네마|GV|다큐|페스티벌|페스타|축제|문화제|야행|북토크|낭독|마술|서커스|퍼포먼스|무대|쇼|드론|미디어\s*아트|레이저"
    r"|예술\s*포럼|오픈\s*(스튜디오|라운지)|concert|exhibition|festival|live|film|screening|show|gig", re.I)
# 누리집·블로그 수집분(인스타 아님)에 쓰는 제목 거름(2026-12-05 운영자 «둘 다 고쳐» — 회원전·대회 글을 거른다).
# 본문은 출처마다 모양이 달라 보지 않고, «문화예술 낱말 없음»(no_art)도 쓰지 않는다(공연장 누리집 제목은 «진성쑈»처럼 짧다).
# «미술대전 입상작 전시»처럼 관람하는 전시는 거르지 않는다
CONTEST_TITLE = re.compile(r"미술\s*대회|사생\s*대회|실기\s*대회|경진\s*대회|학생\s*미술|공모전(?!\s*입상)")


def web_not_event(title):
    """누리집 수집분 제목이 다루지 않는 글이면 (규칙, 설명), 아니면 None"""
    t = str(title or "")
    for rule, label, rx in NOT_EVENT_TITLE:
        m = rx.search(t)
        if m:
            return rule, f"{label}: «{m.group(0).strip() or t[:20]}»"
    m = NOT_ART_TITLE.search(t)
    if m and not SHOW_TITLE.search(t):
        return "not_art", f"공연·전시가 아님(교육·강연·체험·모집·회원전 등): «{m.group(0).strip()}»"
    m = CONTEST_TITLE.search(t)
    if m:
        return "contest", f"대회·공모전: «{m.group(0).strip()}»"
    return None


SHOW_TITLE = re.compile(r"연주회|음악회|콘서트|리사이틀|독주회|독창회|오페라|뮤지컬|연극")
LIBRARY = re.compile(r"도서관|자료실|책마루|북카페|lib(rary)?\b|_lib|lib_", re.I)
LIBRARY_BOOK = re.compile(r"독서\s*(퀴즈|챌린지|마라톤|릴레이|진흥)|퀴즈|챌린지|필사|북\s*큐레이션|대출|추천\s*도서"
                          r"|이달의\s*(책|도서)|(책|도서|그림책)\s*소개|한\s*장의\s*행복")


def not_event(c, a):
    """다루지 않는 글이면 (규칙 이름, 설명), 아니면 None"""
    # 제목과 본문 첫 3줄만 본다: 공연 글 끝에 붙은 «단원 모집 중» 한 줄로 공연을 빼지 않게(11/29 쇼스타코비치 송년음악회)
    body = str(c.get("text") or c.get("description") or a.get("description") or "")
    head = " ".join([l.strip() for l in body.splitlines() if l.strip()][:3])
    text = f"{c.get('title') or ''} {head}"
    for rule, label, rx in NOT_EVENT:
        m = rx.search(text)
        if m:
            return rule, f"{label}: «{m.group(0).strip()}»"
    title = str(c.get("title") or "")
    for rule, label, rx in NOT_EVENT_TITLE:
        m = rx.search(title)
        if m:
            return rule, f"{label}: «{m.group(0).strip() or title[:20]}»"
    where = " ".join(str(x or "") for x in (a.get("account"), a.get("venue"), a.get("name"), c.get("title")))
    if LIBRARY.search(where):
        m = LIBRARY_BOOK.search(text)
        if m:
            return "library_book", f"도서관 책·독서 이벤트: «{m.group(0).strip()}»"
    m = NOT_ART_TITLE.search(title)
    if m and not SHOW_TITLE.search(title):
        return "not_art", f"공연·전시가 아님(교육·강연·체험·모집 등): «{m.group(0).strip()}»"
    # 글자가 하나도 없는 줄(포스터만)은 판단하지 않는다
    if (title.strip() or body.strip()) and not ART_WORD.search(f"{title} {body[:400]}"):
        return "no_art", "문화예술 낱말 없음(공연·전시·상영·축제 등)"
    return None


# ---------- DB 읽기·쓰기 (테스트에서는 같은 메서드를 가진 가짜로 바꾼다) ----------

class Store:
    def __init__(self, db):
        self.sb = db.supabase

    def _all(self, q):
        rows, start = [], 0
        while True:
            page = q.range(start, start + PAGE - 1).execute().data or []
            rows += page
            if len(page) < PAGE:
                return rows
            start += PAGE

    def review_rows(self):
        return self._all(self.sb.table("raw_posts").select("id,status,source_url,content").eq("status", "REVIEW").order("id"))

    def events(self):
        return self._all(self.sb.table("events").select("id,title,event_date_start,event_date_end,venue,original_url,insta_post_url").order("id"))

    def standing_accounts(self):
        """상시 동의 계정(@계정 소문자). whitelist.consent='standing'(없으면 score_detail 「상시동의:」 꼬리)인 인스타 출처
        − 철회 계정(whitelist.consent='withdrawn' 은 위에서 빠진다, docs/insta/dm.json withdrawn)"""
        out = set()
        for w in self._all(self.sb.table("whitelist").select("value,score_detail,consent").order("id")):
            consent = w.get("consent") or "none"
            # 동의 칸(specs/019 A5)이 기준이다. 칸이 «없음»인데 예전 글자 표시가 있으면 그것도 상시 동의로 본다
            if consent == "standing" or (consent == "none" and "상시동의:" in (w.get("score_detail") or "")):
                m = re.search(r"instagram\.com/([A-Za-z0-9._]+)", w.get("value") or "", re.I)
                if m:
                    out.add("@" + m.group(1).lower())
        dm_path = os.path.join(HERE, "..", "docs", "insta", "dm.json")
        if os.path.exists(dm_path):
            for r in json.load(open(dm_path, encoding="utf-8")):
                if r.get("withdrawn"):
                    out.discard(acc_key(r.get("account")))
        return out

    def get(self, rid):
        d = self.sb.table("raw_posts").select("id,status,content").eq("id", rid).execute().data
        return d[0] if d else None

    def update(self, rid, expect_status, status, content):
        """expect_status 인 줄만 바꾼다(그사이 다른 세션이 상태를 바꿨으면 건드리지 않는다). 바뀌었으면 True."""
        res = (self.sb.table("raw_posts").update({"status": status, "content": content})
               .eq("id", rid).eq("status", expect_status).execute())
        return bool(res.data)


# ---------- 판정 ----------

def iso(v):
    return v if isinstance(v, str) and ISO.match(v) else ""


def truthy(v):
    return v is True or (isinstance(v, str) and v.strip().lower() in ("true", "1", "yes"))


def published_index(events):
    """시작일 → 정리한 제목들. review_instagram.export 의 published 와 같은 모양"""
    by_day = {}
    for ev in events:
        if ev.get("event_date_start"):
            by_day.setdefault(ev["event_date_start"], []).append((_norm(ev.get("title")), ev.get("title") or ""))
    return by_day


_POST = re.compile(r"instagram\.com/(?:[^/]+/)?(?:p|reel)/([^/?#]+)")


def _post_code(url):
    m = _POST.search(url or "")
    return m.group(1) if m else ""


def _place(v):
    """장소 비교용: 괄호·띄어쓰기·기호를 빼고 앞 6글자"""
    v = re.sub(r"\([^)]*\)|@\S+", "", v or "")
    return re.sub(r"[^0-9a-zA-Z가-힣]", "", v).lower()[:6]


def _core(title):
    """공개 행사 이름의 알맹이: 〈〉·《》 안이 있으면 그것, 없으면 제목 전체(정리 후 3글자 이상만)"""
    m = re.search(r"[〈《<「『]([^〉》>」』]+)", title or "")
    n = _norm(m.group(1) if m else title)
    return n if len(n) >= 3 else ""


def published_extra(events):
    """제목이 달라도 같은 행사를 잡는 색인 (2026-11-29 운영자 «데이터 가져올때 중복 검사 안해?»):
    ① 공개 행사가 가리키는 인스타 게시물 코드  ② (장소 앞 6글자, 시작일, 끝나는 날)"""
    posts, places, titles = {}, {}, {}
    for ev in events:
        for u in (ev.get("original_url"), ev.get("insta_post_url")):
            code = _post_code(u)
            if code:
                posts.setdefault(code, ev.get("title") or "")
        pl, s, e = _place(ev.get("venue")), ev.get("event_date_start"), ev.get("event_date_end") or ev.get("event_date_start")
        if len(pl) >= 3 and s:
            places.setdefault((pl, s, e), []).append(ev.get("title") or "")
        # ③ 같은 제목이고 이 글의 시작일이 공개 행사 기간 안 (2026-11-29 «차트»: 글은 12/21 «공연 없음»을 시작일로 읽었다)
        if s and _norm(ev.get("title")):
            titles.setdefault(_norm(ev.get("title")), []).append((s, e, ev.get("title") or ""))
    return {"posts": posts, "places": places, "titles": titles, "tokens": published_tokens(events)}


def same_as_published(title, start, by_day):
    """review_instagram.export 의 판정: 시작일이 같고 정리한 제목 한쪽이 다른 쪽을 포함.
    다른 점 하나: 이 줄의 제목이 비면(정리 후 빈 글자) 무엇에나 포함되므로 중복으로 보지 않는다.
    같으면 맞은 행사 제목, 아니면 ''"""
    n = _norm(title)
    if not start or not n:
        return ""
    for p, raw in by_day.get(start, ()):
        if p and (n in p or p in n):
            return raw or p
    return ""


def acc_key(v):
    """계정 비교용: @ 붙이고 소문자"""
    v = (v or "").strip().lower()
    return v if not v or v.startswith("@") else "@" + v


# 행사 이름에서 뜻이 없는 낱말(이것만 겹쳐서는 같은 행사로 보지 않는다)
_GENERIC = set("""공연 전시 전시회 개인전 단체전 초대전 기획전 특별전 콘서트 음악회 연주회 독주회 정기연주회 축제 페스티벌 행사 프로그램
안내 개최 부산 경남 경상남도 부산광역시 함께 우리 오늘 이번 올해 연말 송년 신년 기념 초청 특별 무료 관람 예매 티켓 일시 장소 문의
그리고 있는 하는 열리는 만나는 즐기는 위한 대한 with the and for from live show concert exhibition festival""".split())


def _tokens(text):
    """이름 비교용 낱말: 한글 2자 이상·영문 3자 이상·숫자 3자 이상, 흔한 낱말은 뺀다(소문자)"""
    return {w.lower() for w in re.findall(r"[가-힣]{2,}|[A-Za-z]{3,}|\d{3,}", text or "")} - _GENERIC


def _flat(text):
    """낱말 찾기용: 글자·숫자만 남기고 소문자로 붙인다(조사가 붙은 «크리스마스엔»에서도 «크리스마스»를 찾게)"""
    return re.sub(r"[^0-9a-z가-힣]", "", (text or "").lower())


def name_in_text(title, flat_text, strong):
    """공개 행사 이름의 낱말이 글(제목+본문)에 다 들어 있는가 — 낱말 순서가 달라도 같은 행사로 본다
    (2026-12-05 운영자 «종복검사를 먼저 하지 않고 사람확인으로 계속 올리지 않나»: «온기365 — 한옥에서 즐기는 미리 크리스마스» vs
    «한옥에서 즐기는 미리 크리스마스, 온기365», «무대 위 과학자들: TO THE MOON» vs 계정 글 «달 탐사 … 과학문화 페스티벌»).
    flat_text = _flat(글). strong = 같은 장소·같은 기간. 아니면 낱말 2개 이상이 다 있고 글자 수 합 7 이상이어야 한다."""
    t = _tokens(title)
    hit = [w for w in t if w in flat_text]
    n = sum(len(w) for w in hit)
    if strong:
        # 같은 장소·같은 기간: 이름 낱말이 다 있거나(3글자 이상), 긴 이름이면 낱말 2개 이상(글자 수 합 6 이상)만 겹쳐도 같은 행사
        # («부산원먼스페스티벌: 우리동네문화살롱페스타 9th, 모스힐 단독공연: One Last Doomsday!» vs 글 «One Last Doomsday! with 모스힐»)
        return bool(t) and ((len(hit) == len(t) and n >= 3) or (len(hit) >= 2 and n >= 6))
    return len(t) >= 2 and len(hit) == len(t) and n >= 7


def published_tokens(events):
    """기간이 겹치는 공개 행사를 찾는 색인: [(시작, 끝, 제목)] — 이름 낱말 비교용"""
    return [(ev["event_date_start"], ev.get("event_date_end") or ev["event_date_start"], ev.get("title") or "")
            for ev in events if ev.get("event_date_start") and ev.get("title")]


def find_dup(row, by_day, extra=None):
    """공개 행사와 같은 행사인가 → (중복인 행사 제목, 같은 장소·기간 행사 제목). 둘 다 없으면 ("", "").
    classify(정기 실행의 REVIEW 정리)와 dup_check(넣기 전·승인 전 한 줄 검사)가 같은 기준을 쓴다.
    두 번째 값(같은 장소·같은 기간인데 이름이 글에 없음)은 참고용이다 — 같은 날 다른 공연일 수 있어 중복으로 닫지 않는다."""
    c = row.get("content") or {}
    a = c.get("ai_suggestion") or {}
    start, end = iso(a.get("date_start")), iso(a.get("date_end"))
    dup = same_as_published(c.get("title"), start, by_day)
    same = ""
    if not dup and extra:
        dup = extra["posts"].get(_post_code(row.get("source_url")), "")
        if not dup and start:
            dup = next((t for s, e, t in extra.get("titles", {}).get(_norm(c.get("title")), ()) if s <= start <= (e or s)), "")
        text = _norm((c.get("title") or "") + " " + (c.get("description") or ""))
        toks = _flat((c.get("title") or "") + " " + (c.get("description") or ""))
        pl = _place(a.get("venue"))
        if not dup and len(pl) >= 3 and start:
            here = extra["places"].get((pl, start, end or start), [])
            # 같은 장소·같은 기간인 공개 행사의 이름이 글에 있으면 중복(이름 전체 또는 이름의 낱말 전부)
            dup = next((t for t in here if (_core(t) and _core(t) in text) or name_in_text(t, toks, True)), "")
            if not dup and here:
                same = here[0]
        if not dup and start:
            # 장소가 달리 적혔어도: 이 글의 시작일이 공개 행사 기간 안이고 그 행사 이름의 낱말이 글에 다 있으면 중복
            dup = next((t for s, e, t in extra.get("tokens", ()) if s <= start <= e and name_in_text(t, toks, False)), "")
    return dup, ("" if dup else same)


def dup_check(sb, row, exclude_id=None):
    """한 줄 중복 검사 — 대기함에 넣기 전(add-consent·hold), 공개 승인 전(approve-review)에 부른다
    (2026-12-05 운영자 «먼저 중복 확인하고 승인하도록 해야하는거 아니야? 다음진행부터 중복확인을 먼저하도록 바꿔»).
    견주는 것: 공개·숨김 행사(events) + 아직 공개 전인 수집분(COLLECTED·PENDING) + 이미 공개 승인한 대기함 글.
    12/4 밤 승인한 인스타 글 2건이 같은 날 KOPIS 에 올라온 공연과 겹친 일 때문에 공개 전 수집분도 본다.
    돌려주는 값: {"dup_of": 제목, "against": "event"|"collected"|"approved"} · {"same_place": 제목} · {}"""
    store = Store(type("Db", (), {"supabase": sb})())
    events = store.events()
    dup, same = find_dup(row, published_index(events), published_extra(events))
    if dup:
        return {"dup_of": dup, "against": "event"}
    pending = []
    for st in ("COLLECTED", "PENDING", "REVIEW"):
        q = sb.table("raw_posts").select("id,status,source_url,content").eq("status", st)
        if st == "REVIEW":
            q = q.not_.is_("content->>publish_approved_at", "null")
        pending += [r for r in store._all(q.order("id")) if r["id"] != exclude_id]
    pseudo = []
    for r in pending:
        c = r.get("content") or {}
        a = c.get("ai_suggestion") or {}
        if iso(a.get("date_start")):
            pseudo.append({"title": c.get("title") or "", "event_date_start": a.get("date_start"),
                           "event_date_end": iso(a.get("date_end")) or a.get("date_start"), "venue": a.get("venue") or "",
                           "original_url": r.get("source_url"), "_kind": "approved" if r["status"] == "REVIEW" else "collected"})
    dup2, same2 = find_dup(row, published_index(pseudo), published_extra(pseudo))
    if dup2:
        kind = next((p["_kind"] for p in pseudo if p["title"] == dup2), "collected")
        return {"dup_of": dup2, "against": kind}
    if same or same2:
        return {"same_place": same or same2}
    return {}


class DupIndex:
    """수집기가 넣기 전에 쓰는 중복 색인(2026-12-05 운영자 «수집 단계에서 충분히 검증하고 … 가져와야지»).
    공개·숨김 행사 + 공개 전 수집분(COLLECTED·PENDING) + 대기함 글(REVIEW)을 한 번 읽어 두고, 이번 회차에 새로 넣은 글도 더해 가며 견준다.
    판정은 find_dup 과 같다(같은 게시물 · 같은 시작일 제목 포함 · 기간 안 같은 제목 · 같은 장소와 기간 + 이름 낱말 · 기간 안 이름 낱말 전부)."""

    def __init__(self, events, pending_rows=()):
        self.items = [dict(e) for e in events if e.get("event_date_start")]
        for r in pending_rows:
            c = r.get("content") or {}
            a = c.get("ai_suggestion") or {}
            if iso(a.get("date_start")):
                self.items.append({"title": c.get("title") or "", "event_date_start": a["date_start"],
                                   "event_date_end": iso(a.get("date_end")) or a["date_start"], "venue": a.get("venue") or "",
                                   "original_url": r.get("source_url")})
        self._build()

    def _build(self):
        self.by_day = published_index(self.items)
        self.extra = published_extra(self.items)

    def same(self, url, title, text, start, end, venue):
        """같은 행사가 이미 있으면 그 제목, 없으면 ''"""
        row = {"source_url": url, "content": {"title": title, "description": text or "",
                                             "ai_suggestion": {"date_start": start or None, "date_end": end or start or None, "venue": venue or ""}}}
        return find_dup(row, self.by_day, self.extra)[0]

    def add(self, url, title, start, end, venue):
        """이번 회차에 넣은 글을 색인에 더한다(같은 회차에 다른 계정이 같은 행사를 올린 글을 잡으려고)"""
        if not iso(start):
            return
        self.items.append({"title": title or "", "event_date_start": start, "event_date_end": iso(end) or start,
                           "venue": venue or "", "original_url": url})
        self._build()


def classify(row, today, by_day, standing=frozenset(), extra=None):
    """한 줄 판정 → dict(rule, result, status, bucket, dup_of). result 가 None 이면 바꾸지 않는다."""
    c = row.get("content") or {}
    a = c.get("ai_suggestion") or {}
    start, end = iso(a.get("date_start")), iso(a.get("date_end"))
    last = end or start
    if last and last < today:
        return {"rule": "ended", "result": "EXPIRED", "status": "EXPIRED", "bucket": None}
    dup, same = find_dup(row, by_day, extra)
    # 같은 장소·같은 기간 행사가 있지만 이름이 글에 없는 경우(same): 2026-12-05부터 «사람 판단»으로 보내지 않는다
    # (운영자 «중복검사를 먼저 해서 사람판단으로 오는거 아니야?»). 아래 판별(Claude)이 그 행사와 견줘 중복·다른 행사를 정한다.
    if dup:
        return {"rule": "published_same", "result": "DUPLICATE", "status": "DUPLICATE", "bucket": None, "dup_of": dup}
    screened = (c.get("screen") or {}).get("decision") == "event"
    skip = not_event(c, a) if not c.get("publish_approved_at") else None
    # 낱말로 짐작하는 not_art·no_art 는 1차 거름일 뿐이다: Claude 판별(tools/screen_review.py)이 행사로 본 글,
    # 운영자가 손으로 무더기를 옮긴 글은 이 둘로 빼지 않는다(운영자가 정한 모음·모집·도서관 책 규칙은 그대로)
    if skip and skip[0] in ("not_art", "no_art") and (screened or c.get("review_moved_by") or str(c.get("review_reason") or "").startswith("admin_")):
        skip = None
    if skip:
        return {"rule": skip[0], "result": "REJECTED", "status": "REJECTED", "bucket": None, "note": skip[1]}
    account = acc_key(a.get("account"))
    moved_by_rule = c.get("review_bucket") == "consent" and c.get("review_reason") == "small_needs_consent"
    if c.get("review_bucket") and not (moved_by_rule and account in standing and start):
        # 이미 무더기가 있으면(사람이 바꿨을 수 있음) 그대로 둔다. 규칙이 «동의 필요»로 보냈는데 상시 동의 계정이면 다시 본다
        return {"rule": "kept", "result": None, "status": "REVIEW", "bucket": c["review_bucket"]}
    if not screened and not c.get("review_bucket"):
        # 2026-12-04 운영자 «키워드만 가지고 하면 안되고 네가(클로드앱)이 한번 더 해서 대기열(사람판단)으로 넣어야지»:
        # 새 글은 바로 공개 후보·동의 필요·사람 판단으로 보내지 않고 «판별 대기»에 둔다. Claude 회차가 본문·포스터를 읽고
        # (tools/screen_review.py, 지시문 prompts/screen_review.md) 행사인 것만 아래 규칙으로 무더기를 단다
        return {"rule": "needs_screen", "result": "screen", "status": "REVIEW", "bucket": "screen"}
    role = (a.get("role") or "").strip().lower()
    venue = (a.get("venue") or "").strip()
    has_venue = bool(venue) and venue.replace(" ", "") not in VENUE_PLACEHOLDERS
    if role in ("artist", "group") and account in standing and start:
        return {"rule": "standing_consent", "result": "candidate", "status": "REVIEW", "bucket": "candidate",
                "note": f"상시 동의 {account}"}
    # 2026-12-06 운영자 «사람판단도 1차적으로 선별이 되서 올라와야지 … 동의필요로 보내고 dm을 보내야지»: 제보 계정이 옮긴
    # 소규모 팀(작가·단체)의 행사는 공연하는 쪽 허락이 필요하다. Claude 판별이 읽어 둔 공연자 계정(performer)으로 «동의 필요»에 보낸다
    performer = acc_key(a.get("performer"))
    p_role = (a.get("performer_role") or "").strip().lower()
    if role == "informant" and performer and p_role in ("artist", "group"):
        if performer in standing and start:
            return {"rule": "standing_consent", "result": "candidate", "status": "REVIEW", "bucket": "candidate",
                    "note": f"상시 동의 {performer}(제보 계정 글)"}
        return {"rule": "informant_needs_consent", "result": "consent", "status": "REVIEW", "bucket": "consent",
                "note": f"공연자 {performer} 허락 필요(제보 계정 글)"}
    if role in ("artist", "group"):
        rule, bucket = "small_needs_consent", "consent"
    elif role == "official" and start and has_venue:
        rule, bucket = "official_complete", "candidate"
    else:
        bucket = "human"
        if role == "informant":
            rule = "informant"
        elif not start:
            rule = "no_date"
        elif truthy(a.get("image_only")):
            rule = "image_only"
        elif role == "official":
            rule = "no_venue"  # 계약 표에 없는 경우: 기관 계정 + 날짜 있음 + 장소 없음
        else:
            rule = "no_role"   # 계약 표에 없는 경우: 역할을 모르는 계정
    return {"rule": rule, "result": bucket, "status": "REVIEW", "bucket": bucket}


def plan(rows, events, today, standing=frozenset()):
    by_day = published_index(events)
    extra = published_extra(events)
    out = []
    for r in rows:
        d = classify(r, today, by_day, standing, extra)
        d.update(id=r["id"], title=(r.get("content") or {}).get("title") or "", row=r)
        out.append(d)
    queue_dups(out)
    return out


def _rank(d):
    """대기함 안 같은 행사 글 가운데 남길 글의 순서(작을수록 남긴다): 승인됨 → 공개 후보(기관) → 허락받음 → 허락 물음 → 그 밖"""
    c = d["row"].get("content") or {}
    ask = (c.get("consent_ask") or {}).get("status")
    bucket = d.get("bucket") or c.get("review_bucket")
    a = c.get("ai_suggestion") or {}
    return (0 if c.get("publish_approved_at") else 1 if bucket == "candidate" else 2 if ask == "yes" else 3 if ask == "sent" else 4,
            0 if iso(a.get("date_start")) else 1,   # 날짜를 읽은 글을 남긴다(날짜 없는 글은 공개할 수 없다)
            -len(c.get("description") or ""), str(d["id"]))


def queue_dups(decisions):
    """대기함 글끼리 같은 행사면 하나만 남기고 나머지를 중복으로 닫는다(2026-12-05 운영자 «종복검사를 먼저 하지 않고 사람확인으로
    계속 올리지 않나» — 그때 대기함에 «바늘 그림 40년» 4줄·«이지민 개인전 CLOVER» 2줄·«초스킹» 2줄이 따로 있었다. 지금까지는 공개
    행사와만 견줬다). 같다고 보는 조건: ① 같은 계정 + 기간이 겹침(또는 한쪽에 날짜 없음) + 이름 낱말이 겹침 ② 시작일·끝나는 날이
    같고 같은 장소 + 이름 낱말이 겹침 ③ 시작일·끝나는 날이 같고 이름의 낱말이 다 들어 있음(계정·장소가 달라도).
    남기는 글은 _rank 순. 이름이 안 겹치면 닫지 않는다(같은 갤러리의 다른 전시)."""
    live = sorted((d for d in decisions if d["status"] == "REVIEW"), key=_rank)
    info = {}
    for d in live:
        c = d["row"].get("content") or {}
        a = c.get("ai_suggestion") or {}
        s, e = iso(a.get("date_start")), iso(a.get("date_end"))
        info[d["id"]] = (s, (e or s), acc_key(a.get("account")), _place(a.get("venue")), c.get("title") or "",
                         _flat((c.get("title") or "") + " " + (c.get("description") or "")))

    def same_event(x, y):
        xs, xe, xacc, xpl, xtitle, xflat = info[x["id"]]
        ys, ye, yacc, ypl, ytitle, yflat = info[y["id"]]
        both = bool(xs and ys)
        if xacc and xacc == yacc:
            # 같은 계정: 기간이 겹치거나 한쪽에 날짜가 없으면(추출이 놓친 글) 이름 낱말만 본다
            if both and (xs > ye or ys > xe):
                return False
            return name_in_text(xtitle, yflat, True) or name_in_text(ytitle, xflat, True)
        if not both or (xs, xe) != (ys, ye):
            return False
        near = len(xpl) >= 3 and xpl == ypl
        return name_in_text(xtitle, yflat, near) or name_in_text(ytitle, xflat, near)

    kept = []
    for d in live:
        same = next((k for k in kept if same_event(d, k)), None)
        if same is None:
            kept.append(d)
        else:
            d.update(rule="queue_same", result="DUPLICATE", status="DUPLICATE", bucket=None, dup_of=same["title"],
                     note=f"대기함의 같은 행사 글과 중복: «{same['title']}» ({same['id']})")


# ---------- 요약 ----------

def summary(decisions):
    n = {k: 0 for k in LABEL}
    left = 0
    for d in decisions:
        if d["status"] in ("EXPIRED", "DUPLICATE", "REJECTED"):
            n[d["status"]] += 1
        else:
            left += 1
            if d["bucket"] in n:
                n[d["bucket"]] += 1
    return (f"✅ REVIEW 정리: 만료 {n['EXPIRED']} · 중복 {n['DUPLICATE']} · 다루지 않음 {n['REJECTED']} · 동의 필요 {n['consent']} · "
            f"공개 후보 {n['candidate']} · 사람 판단 {n['human']} · 판별 대기 {n['screen']} (남은 REVIEW {left})")


def counts_by_rule(decisions):
    out = {}
    for d in decisions:
        out[d["rule"]] = out.get(d["rule"], 0) + 1
    return out


def dump_lines(path, items):
    """JSON 배열이되 한 줄에 한 항목(운영자가 줄 단위로 읽고 grep 할 수 있게)"""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write("[\n")
        f.write(",\n".join(json.dumps(i, ensure_ascii=False) for i in items))
        f.write("\n]\n")


# ---------- 실행 ----------

def dry_run(store, today, log_dir=LOG_DIR):
    decisions = plan(store.review_rows(), store.events(), today, getattr(store, "standing_accounts", lambda: set())())
    items = []
    for d in decisions:
        it = {"id": d["id"], "title": d["title"], "rule": d["rule"], "result": d["result"] or "kept"}
        if d.get("dup_of"):
            it["dup_of"] = d["dup_of"]
        items.append(it)
    path = os.path.join(log_dir, f"triage_{today}.json")
    dump_lines(path, items)
    return decisions, path


def new_content(row, d, now):
    c = json.loads(json.dumps(row.get("content") or {}))  # 깊은 복사
    c["review_reason"] = d["rule"]
    if d.get("note"):
        c["review_note"] = d["note"]
    if d["bucket"]:
        c["review_bucket"] = d["bucket"]
        c["review_bucket_at"] = now
    return c


def apply(store, today, now=None, log_dir=LOG_DIR):
    now = now or datetime.now(KST)
    decisions = plan(store.review_rows(), store.events(), today, getattr(store, "standing_accounts", lambda: set())())
    path = os.path.join(log_dir, f"applied_{now.strftime('%Y-%m-%d_%H%M%S')}.json")
    done, failed = [], 0
    try:
        for d in decisions:
            if d["result"] is None:
                continue
            row = d["row"]
            c0 = row.get("content") or {}
            c1 = new_content(row, d, now.isoformat())
            if store.update(d["id"], "REVIEW", d["status"], c1):
                # new_bucket 은 실제로 남은 값: EXPIRED·DUPLICATE 로 바꾼 줄은 원래 무더기를 건드리지 않는다
                done.append({"id": d["id"], "prev_status": row.get("status") or "REVIEW",
                             "prev_bucket": c0.get("review_bucket"), "new_status": d["status"],
                             "new_bucket": c1.get("review_bucket"), "prev_reason": c0.get("review_reason"),
                             "new_reason": d["rule"], "prev_note": c0.get("review_note"),
                             "prev_bucket_at": c0.get("review_bucket_at")})
            else:
                failed += 1
                d["status"], d["bucket"] = "REVIEW", c0.get("review_bucket")  # 요약에는 바뀌지 않은 대로
    finally:
        if done:
            dump_lines(path, done)  # 중간에 멈춰도 바꾼 줄까지는 되돌릴 수 있게 항상 남긴다
    return decisions, (path if done else ""), failed


def undo(store, path):
    with open(path, encoding="utf-8") as f:
        items = json.load(f)
    back = skipped = gone = 0
    for it in items:
        cur = store.get(it["id"])
        if not cur:
            gone += 1
            continue
        c = json.loads(json.dumps(cur.get("content") or {}))
        if cur.get("status") != it["new_status"] or c.get("review_bucket") != it.get("new_bucket") \
                or ("new_reason" in it and c.get("review_reason") != it["new_reason"]):
            skipped += 1  # 그사이 사람이나 다른 도구가 바꾼 줄
            continue
        for key, prev in (("review_bucket", it.get("prev_bucket")), ("review_reason", it.get("prev_reason")),
                          ("review_note", it.get("prev_note"))):
            if prev is None:
                c.pop(key, None)
            else:
                c[key] = prev
        if it.get("prev_bucket") is None:
            c.pop("review_bucket_at", None)
        elif it.get("prev_bucket_at"):
            c["review_bucket_at"] = it["prev_bucket_at"]
        if store.update(it["id"], it["new_status"], it["prev_status"], c):
            back += 1
        else:
            skipped += 1
    return back, skipped, gone


def main(argv):
    today = datetime.now(KST).date().isoformat()
    if "--undo" in argv:
        i = argv.index("--undo")
        if i + 1 >= len(argv):
            print("❌ --undo 뒤에 applied_*.json 경로가 필요합니다")
            return 2
        from database import Database
        back, skipped, gone = undo(Store(Database()), argv[i + 1])
        print(f"✅ REVIEW 정리 되돌림: {back}건 복원 · 그사이 바뀌어 건너뜀 {skipped}건 · 없어진 줄 {gone}건")
        return 0
    if "--apply" not in argv and "--dry-run" not in argv:
        print(__doc__)
        return 2
    from database import Database
    store = Store(Database())
    if "--apply" in argv:
        decisions, path, failed = apply(store, today)
        print(f"규칙별: {json.dumps(counts_by_rule(decisions), ensure_ascii=False)}")
        if failed:
            print(f"⚠️ 그사이 상태가 바뀌어 건너뜀 {failed}건")
        print(f"되돌리기 목록: {path or '(바꾼 줄 없음)'}")
    else:
        decisions, path = dry_run(store, today)
        print(f"규칙별: {json.dumps(counts_by_rule(decisions), ensure_ascii=False)}")
        print(f"dry-run 표: {path}  (DB 는 바꾸지 않음)")
    print(summary(decisions))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
