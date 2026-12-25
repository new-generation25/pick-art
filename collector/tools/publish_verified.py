"""검증을 통과한 raw_posts 를 events 로 발행한다(관리자 인박스 승인과 같은 결과).

사용: python tools/publish_verified.py 2026-11-01 2026-11-30 [--dry-run] [--ids <raw id,...>] [--curated <큐레이션 json>]
  --ids / --curated 를 주면 그 수집분만 발행한다(다른 수집분은 건드리지 않는다)
  --ids 에는 관리자 인박스 «공개 후보»에서 승인한 인스타 후보(status='REVIEW' + content.publish_approved_at)도
  넣을 수 있다(specs/003 R2). 승인 없는 REVIEW 는 --ids 에 있어도 건너뛴다. 검증이 실패한 승인 후보는
  REVIEW 로 두고 content.review_reason·publish_failed_at 을 남긴다(승인은 그대로라 다음 실행에서 다시 본다).
  끝난 것은 EXPIRED, 이미 공개된 것은 DUPLICATE 로 바꾸는 것은 다른 수집분과 같다.
검증 기준
  1. 날짜: date_start/date_end 가 YYYY-MM-DD 이고 기간이 [from, to] 와 겹친다
  2. 링크: source_url 이 지금 실제로 열린다(HTTP < 400)
  3. 중복: 제목(괄호·공백·[지역] 표기 제거)과 시작일이 같은 건은 하나만 발행한다.
     우선순위 KOPIS(가격·시간·예매처) > 기관 공식 게시판 > 큐레이션. 나머지는 raw_posts.status='DUPLICATE'
  4. 이미 공개된 행사(events, 숨긴 행 포함): 위 제목+시작일이 같거나, 2026-11-26 보강 — 느슨한 제목
     (대괄호 [지역]·연극/뮤지컬 접두·〈〉<> 기호·공백·연도 제거, ×→x)이 같거나 서로 포함 관계이고 시작일·지역이 같으면 중복으로 본다
     (예: KOPIS 「더 드레서 [진주]」 ↔ 기관 「연극 <더 드레서>」). 순회공연은 날짜·지역이 달라 걸리지 않는다.
  5. 포스터(2026-11-27 운영자 「포스터가 없는건 기본적으로 올리지 않는걸로」): 공개 전에 포스터를 찾는다(2026-11-29) —
     수집한 그림들 → poster_url → 원문 페이지 대표 그림(og:image), 브라우저 User-Agent 로 두 번까지. 아이콘·로고·짧은 변 200px 미만 그림은 포스터로 치지 않는다. 그래도 없거나 안내 그림
     (placeholder_images 지문)뿐이면 공개하지 않는다. 같은 행사의 다른 출처에 포스터가 있으면 그쪽을 쓴다.
     수집분은 그대로 두어 원문에 포스터가 올라오면 다음 실행에서 다시 본다(결과 JSON 「no_poster」)
발행한 raw_posts 는 status='PUBLISHED' 로 바꾼다. 결과 목록을 JSON으로 남긴다.
"""
import asyncio
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone, timedelta

import aiohttp

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from database import Database  # noqa: E402
from utils import LINK_HEADERS, check_link, process_and_upload_image  # noqa: E402
from genre import is_theater_film, normalize_category  # noqa: E402
from dedupe import loose, norm, similar, words  # noqa: E402,F401
from title_rules import clean_title, clean_venue as venue_rule  # noqa: E402
from blocked_sites import held_hosts, host_of, is_held, paused_hosts  # noqa: E402
from privacy import mask_event  # noqa: E402
sys.path.append(os.path.dirname(os.path.abspath(__file__)))
from triage_review import web_not_event  # noqa: E402

ISO = re.compile(r"^20\d\d-\d\d-\d\d$")
OUT_DIR = os.path.join("..", "docs")  # 결과 목록 JSON 자리(테스트는 임시 폴더로 바꾼다)


# norm·loose 는 collector/dedupe.py 로 옮겼다(2026-11-26 중복 검수 보완: [지역] 대괄호만 지우기). 여기서는 가져다 쓴다


def region_of(r) -> str:
    """공개할 행사의 지역. 수집분에 지역이 없으면 예전에는 무조건 «경남»으로 넣어, 인스타 승인 후보의 부산 행사가
    «경남»으로 공개됐다(11/29 마른 혀·가드너스·크리스마스 라이즈, 11/30 부산원먼스). 주소 → 장소·제목·본문의 지명 순으로 정하고,
    그래도 못 정하면 "" (공개 보류, 2026-12-05)."""
    a = r["content"].get("ai_suggestion") or {}
    if (a.get("region") or "").strip():
        return a["region"].strip()
    here = os.path.dirname(os.path.abspath(__file__))
    if here not in sys.path:
        sys.path.insert(0, here)
    from venue_region import hints_in, region_of_address
    _, reg = region_of_address(a.get("address") or "")
    if reg:
        return reg
    for text in (" ".join([a.get("venue") or "", a.get("address") or ""]),
                 " ".join([r["content"].get("title") or "", (r["content"].get("description") or "")[:1500]])):
        h = hints_in(text)
        if len(h["in"]) == 1 and not h["out"]:
            return h["in"][0]
    # 지역을 못 정했다. 예전에는 «경남»으로 넣어 부산 행사가 경남으로 공개됐다(12/2 〈자기연서〉, 12/5 〈백양시네마 Sounds Like Dance〉).
    # 2026-12-05부터 빈 값을 돌려주고, 부르는 쪽(공개 걸러내기)이 «지역 없음»으로 공개를 보류한다
    return ""


def same_as_published(title: str, start: str, region: str, by_day) -> bool:
    """느슨한 제목이 같거나 서로 포함 관계 + 시작일·지역 같음.
    포함은 짧은 쪽이 3글자 이상일 때만 본다(「쇼」 같은 한두 글자가 남의 제목에 들어가 걸리지 않게)."""
    a = loose(title)
    if any(similar(a, b) for b in by_day.get((start, region), ())):
        return True
    # 낱말 순서만 다른 제목(낱말 3개 이상이 모두 같음) — 공개 뒤 점검(dedupe_published, dedupe.same_event)과 같은 규칙.
    # 2026-11-29 문화포털 «2026 송년음악회 부산시립합창단 : A Child of Our Time…» ↔ KOPIS «부산시립합창단 송년음악회: A Child…»
    w = words(title)
    return len(w) >= 3 and w in by_day.get(("words", start, region), ())


def rank(row) -> int:
    s = row["source"]
    a = row["content"].get("ai_suggestion") or {}
    if a.get("no_page"):  # 원문 주소가 없는 공공데이터(경남 문화행사 API): 같은 행사의 다른 출처를 먼저 쓴다
        return 3
    return 0 if s == "KOPIS" else (2 if a.get("extracted_by") == "curated" else 1)


ONLY_IDS = set()
ONLY_URLS = set()


def admin_ok(row) -> bool:
    """운영자가 «사람 판단»에서 원문을 보고 공개 승인한 수집분(COLLECTED·PENDING + content.publish_approved_at).
    2026-12-05 운영자 «검증에서 멈춤은.. 왜 멈춰만 있는거야? 사람판단으로 공개승인도 못하게 되어있고» — 쉬는 출처(접속하지 않는
    누리집)의 글은 링크를 열 수 없어 매 회차 «검증에서 멈춤»에 남았다. 승인한 것은 링크·그림 요청 없이 날짜·중복만 보고 공개한다"""
    c = row.get("content") or {}
    return row.get("status") in ("COLLECTED", "PENDING") and bool(c.get("publish_approved_at"))


def reject_not_event(db, row, ne, now):
    """다루지 않는 누리집 수집분을 REJECTED 로(지우지 않는다). 관리자 «반영 안 한 것»에 이유가 보인다"""
    c = _latest_content(db, row["id"])
    c.update({"review_reason": ne[0], "review_note": ne[1], "rejected_reason_code": "not_event",
              "rejected_reason": f"다루지 않는 글 — {ne[1]}", "rejected_by": "collector:publish_verified", "rejected_at": now,
              "rejected_from": {"status": row["status"], "bucket": None, "review_reason": None}})
    db.supabase.table("raw_posts").update({"status": "REJECTED", "content": c}).eq("id", row["id"]).eq("status", row["status"]).execute()


def held_poster(row):
    """수집할 때 받아 둔 포스터 주소(그림을 다시 요청하지 않는다)"""
    a = (row.get("content") or {}).get("ai_suggestion") or {}
    for u in list(row.get("image_urls") or []) + [a.get("poster_url")]:
        if u and str(u).startswith("http"):
            return u
    return None


def is_approved_review(row) -> bool:
    """관리자가 «공개 후보»에서 승인한 인스타 후보(REVIEW + content.publish_approved_at)"""
    return row.get("status") == "REVIEW" and bool((row.get("content") or {}).get("publish_approved_at"))


def approved_review_ids(db) -> list:
    """승인된 공개 후보 id 목록(정기 실행이 ids 로 넘긴다). 1,000건씩 읽는다"""
    ids, start = [], 0
    while True:
        page = (db.supabase.table("raw_posts").select("id,status,content").eq("status", "REVIEW")
                .order("id").range(start, start + 999).execute().data or [])
        ids += [r["id"] for r in page if is_approved_review(r)]
        if len(page) < 1000:
            return ids
        start += 1000


def mark_review_failed(db, row, reason, now):
    """승인 후보가 검증에 걸림: REVIEW 로 두고 이유를 content 에 남긴다(다른 키는 그대로)"""
    c = json.loads(json.dumps(row.get("content") or {}))
    c["review_reason"] = f"publish_failed: {reason}"
    c["publish_failed_at"] = now
    db.supabase.table("raw_posts").update({"content": c}).eq("id", row["id"]).eq("status", "REVIEW").execute()


async def _poster_body(session, url):
    """그림 한 장을 받는다. 브라우저처럼 User-Agent 를 붙이고(KOPIS 그림은 붙이지 않으면 400), 한 번 더 시도한다."""
    for _ in range(2):
        try:
            async with session.get(url, headers=LINK_HEADERS, timeout=aiohttp.ClientTimeout(total=30)) as resp:
                if resp.status >= 400:
                    continue
                return await resp.read()
        except Exception:
            continue
    return None


OG_IMAGE = re.compile(r"""<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>""", re.I)
CONTENT = re.compile(r"""content=["']([^"']+)["']""", re.I)


async def _page_poster(session, page_url):
    """원문 페이지의 대표 그림(og:image·twitter:image) 주소. 없거나 못 열면 None"""
    try:
        async with session.get(page_url, headers=LINK_HEADERS, timeout=aiohttp.ClientTimeout(total=20)) as resp:
            if resp.status >= 400:
                return None
            html = await resp.text(errors="ignore")
    except Exception:
        return None
    for tag in OG_IMAGE.findall(html):
        m = CONTENT.search(tag)
        if m and m.group(1).startswith("http"):
            return m.group(1)
    return None


NOT_POSTER_URL = re.compile(r"favicon|logo|noimg|no_img|no-image|/icon|apple-touch", re.I)
MIN_POSTER_SIDE = 200  # 짧은 변이 이보다 작으면 포스터가 아니다(사이트 아이콘·16px 깨진 그림, 2026-11-29 부산문화회관 favicon)


def _is_poster(body, url, placeholder_shas) -> bool:
    """받은 그림이 포스터로 쓸 만한지: 안내 그림 지문이 아니고, 주소가 아이콘·로고가 아니고, 짧은 변이 200px 이상"""
    if not body or hashlib.sha256(body).hexdigest() in placeholder_shas or NOT_POSTER_URL.search(url or ""):
        return False
    try:
        from PIL import Image
        import io
        w, h = Image.open(io.BytesIO(body)).size
    except Exception:
        return False
    return min(w, h) >= MIN_POSTER_SIDE


async def find_poster(session, row, placeholder_shas, skip_hosts=frozenset()):
    """공개 전에 포스터를 찾는다(운영자 2026-11-29 «공개전에 포스터 찾는 과정을 추가하고»). 찾은 그림 주소, 못 찾으면 None.
    순서: 수집한 그림들(image_urls) → ai_suggestion.poster_url → 원문 페이지의 대표 그림(og:image).
    안내 그림(placeholder_images 지문)·아이콘·로고·짧은 변 200px 미만은 건너뛴다. 다봄은 상세 페이지를 다시 열지 않는다(2026-11-28 회선 차단).
    skip_hosts(막혔거나 쉬게 한 누리집)의 그림·페이지는 요청하지 않는다(2026-11-29 다봄 그림 61장을 회차마다 다시 받으려 했다).
    못 찾으면 그 이유를 row["_poster_hold"] = (reason, detail) 에 남긴다:
    no_poster(그림 주소 후보 없음) · poster_unreachable(주소는 있으나 받지 못함) · placeholder_only(받은 그림이 모두 안내 그림·아이콘·작은 그림)"""
    a = (row.get("content") or {}).get("ai_suggestion") or {}
    if a.get("poster_pick") == "none" and not (row.get("image_urls") or []):
        # 사진 장을 모두 보고 «포스터 장 없음»으로 판정한 인스타 글: 대표 그림(첫 장)으로 되돌아가지 않는다
        # (2026-12-05 드리운 스튜디오 — 첫 장 관람후기 모음이 포스터로 공개됐다. tools/ig_slides.py)
        row["_poster_hold"] = ("no_poster", "사진 장 중 포스터 없음: " + str(a.get("poster_pick_note") or "")[:80])
        return None
    tried = []
    for u in list(row.get("image_urls") or []) + [a.get("poster_url")]:
        if u and str(u).startswith("http") and u not in tried:
            tried.append(u)
    got = skipped = 0

    async def try_one(u):
        nonlocal got, skipped
        if is_held(host_of(u), skip_hosts):
            skipped += 1
            return False
        body = await _poster_body(session, u)
        if body:
            got += 1
        return _is_poster(body, u, placeholder_shas)

    for u in tried:
        if await try_one(u):
            return u
    page = row.get("source_url")
    if page and str(page).startswith("http") and row.get("source") not in ("부산문화포털 다봄", "공공데이터(부산 문화)") \
            and "instagram.com" not in page and not is_held(host_of(page), skip_hosts):
        u = await _page_poster(session, page)
        if u and u not in tried:
            tried.append(u)
            if await try_one(u):
                return u
    n = len(tried)
    if not n:
        row["_poster_hold"] = ("no_poster", "그림 주소 없음(수집한 그림·poster_url·원문 대표 그림 모두 없음)")
    elif got:
        row["_poster_hold"] = ("placeholder_only", f"받은 그림 {got}/{n}장이 모두 안내 그림·아이콘·작은 그림")
    else:
        row["_poster_hold"] = ("poster_unreachable", f"그림 {n}장을 받지 못함"
                               + (f"(막힌 누리집이라 {skipped}장은 요청하지 않음)" if skipped else ""))
    return None


async def no_poster(session, row, placeholder_shas, skip_hosts=frozenset()) -> bool:
    """포스터를 찾지 못하면 True(없음·받을 수 없음·안내 그림뿐). 찾았으면 row["_poster"] 에 그 주소를 남긴다.
    포스터 없는 행사는 공개하지 않는다(운영자 2026-11-27 「포스터가 없는건 기본적으로 올리지 않는걸로」,
    예: 통영 「그리매 정기전」·「어린이집 학부모 참여 영유아예술제」). 인스타 승인 후보는 포스터 주소가 poster_url 에 있다"""
    found = await find_poster(session, row, placeholder_shas, skip_hosts)
    if found:
        row["_poster"] = found
    return not found


def _latest_content(db, rid):
    """jsonb content 는 다른 단계(판단·포스터 저장)도 고치므로, 쓰기 직전에 최신 값을 다시 읽는다"""
    rows = db.supabase.table("raw_posts").select("id,content").eq("id", rid).execute().data or []
    return json.loads(json.dumps((rows[0].get("content") if rows else None) or {}))


def set_hold(db, rid, reason, detail, now, checked=False):
    """공개하지 않은 이유를 content.publish_hold 에 남긴다(관리자 «자동 공개 대기» 화면이 읽는다, 2026-11-29).
    같은 이유가 이미 있으면 처음 기록한 시각(at)을 지킨다. checked=True(60일 밖 글을 미리 검사함)면 checked_at 도 남긴다"""
    c = _latest_content(db, rid)
    old = c.get("publish_hold") or {}
    if old.get("reason") == reason and old.get("detail") == detail and not checked:
        return
    new = {"reason": reason, "detail": detail,
           "at": old.get("at") if old.get("reason") == reason and old.get("at") else now}
    if checked:
        new["checked_at"] = now
    c["publish_hold"] = new
    db.supabase.table("raw_posts").update({"content": c}).eq("id", rid).execute()


FUTURE_GAP = 1.0  # 60일 밖 글을 미리 검사할 때 행사 사이 쉬는 초(첫 회차에 창원문화재단 69건 등을 한꺼번에 요청하지 않게)
RECHECK_DAYS = 3  # 공개일 전(60일 밖) 글은 사흘에 한 번만 다시 검사한다 — 같은 누리집에 회차마다 수십 번 요청하지 않게


def checked_recently(row, now_utc) -> bool:
    """60일 밖 글을 RECHECK_DAYS 안에 이미 검사했으면 True(이번 회차는 요청하지 않고 기록을 그대로 둔다)"""
    at = ((row.get("content") or {}).get("publish_hold") or {}).get("checked_at")
    try:
        return bool(at) and now_utc - datetime.fromisoformat(at) < timedelta(days=RECHECK_DAYS)
    except ValueError:
        return False


def clear_hold(db, rid):
    """공개됐거나 검증을 통과하면 publish_hold 를 지운다. 바꾼 content 를 돌려준다(없으면 None)"""
    c = _latest_content(db, rid)
    if "publish_hold" not in c:
        return None
    c.pop("publish_hold")
    return c


async def main(date_from, date_to, dry, ids=None):
    """ids 를 주면(정기 실행의 승인 후보 공개) 그 id 만 보고 승인된 REVIEW 도 받는다. 결과 파일 이름 끝에 _approved"""
    db = Database()
    only_ids = set(ids) if ids else ONLY_IDS
    if only_ids:  # --ids <raw_posts id,...>: 고른 수집분만 발행한다. 승인된 REVIEW 도 받는다
        rows, id_list = [], sorted(only_ids)
        for i in range(0, len(id_list), 100):
            rows += (db.supabase.table("raw_posts").select("*").in_("id", id_list[i:i + 100])
                     .in_("status", ["COLLECTED", "PENDING", "REVIEW"]).execute().data or [])
        rows = [r for r in rows if r["status"] != "REVIEW" or is_approved_review(r)]
    else:
        rows = db.supabase.table("raw_posts").select("*").in_("status", ["COLLECTED", "PENDING"]).execute().data
    if ONLY_URLS:  # --curated <json>: 그 큐레이션 파일로 넣은 수집분만 발행한다
        rows = [r for r in rows if r["source_url"] in ONLY_URLS]
    cands, skipped = [], {"날짜없음/형식오류": 0, "기간밖": 0, "기간지남": 0, "극장영화": 0, "포스터없음": 0}
    # 안내 그림(«공연 이미지 준비 중» 같은 그림)의 지문 — 포스터 없음 판정에 쓴다(운영자 11/27)
    placeholder_shas = {p["sha256"] for p in (db.supabase.table("placeholder_images").select("sha256").execute().data or [])}
    # 쉬게 한 출처(위험 사이트 포함, blocked_sites.py)의 누리집에는 링크 확인도 하지 않는다(운영자 11/27). 수집분은 그대로 둔다
    try:
        risky = paused_hosts(db)
    except Exception:
        risky = set()
    # 그림도 요청하지 않을 누리집: 쉬는 출처 + 막힌 기록이 남은 곳(3회째에 «위험 사이트»가 되며 횟수가 0으로 돌아간 다봄 포함)
    no_fetch = set(risky) | held_hosts()
    # 오늘(한국 시간) 이전에 끝난 수집분은 '기간 지남'(EXPIRED)으로 돌려 인박스 검토 대기에서 뺀다.
    # 지우지 않으므로 같은 글을 다시 수집하지 않고 중복 판정에도 쓰인다. date_from 이 아니라 오늘 기준이다.
    today = datetime.now(timezone(timedelta(hours=9))).date().isoformat()
    now_iso = datetime.now(timezone.utc).isoformat()
    expired_ids = []
    review_failed = []  # 승인 후보 중 검증에 걸린 것: {id, title, reason}

    def fail_review(r, reason):
        review_failed.append({"id": r["id"], "title": (r.get("content") or {}).get("title") or "", "reason": reason})
        if not dry:
            mark_review_failed(db, r, reason, now_iso)

    holds = {}  # 이유별 건수(결과 JSON «holds»)

    def hold(r, reason, detail=""):
        """공개하지 않은 이유를 남긴다(content.publish_hold). 60일 밖 글(r["_future"])은 검사한 시각도 남긴다"""
        holds[reason] = holds.get(reason, 0) + 1
        if not dry:
            set_hold(db, r["id"], reason, detail, now_iso, checked=bool(r.get("_future")))

    # 이미 공개된 행사와 같은 것(제목+시작일)은 다시 공개하지 않는다 (정기 실행 때 다른 출처에서 같은 행사가 들어와도)
    # 1,000건씩 끝까지 읽는다(2026-11-26 events 1,170건 — 한 번에 읽으면 1,000건에서 잘려 중복을 놓친다)
    ev_rows, start = [], 0
    while True:
        page = (db.supabase.table("events").select("id,title,event_date_start,region").order("id")
                .range(start, start + 999).execute().data or [])
        ev_rows += page
        if len(page) < 1000:
            break
        start += 1000
    published = {(norm(e["title"]), e["event_date_start"]) for e in ev_rows}
    by_day = {}  # (시작일, 지역) → 느슨한 제목들 (2026-11-26: KOPIS 「제목 [지역]」 ↔ 기관 「연극 <제목>」 중복 15건)
    for e in ev_rows:
        by_day.setdefault((e["event_date_start"], e.get("region") or ""), []).append(loose(e["title"]))
        by_day.setdefault(("words", e["event_date_start"], e.get("region") or ""), set()).add(words(e["title"]))

    # 이미 공개된 행사와 같은 글은 «멈춤»(쉬는 출처·포스터 없음·극장 영화·60일 밖)으로 세우기 전에 먼저 «중복»으로 뺀다.
    # 2026-12-07 운영자 «사람판단으로 들어온것 대부분이 승인을 해도 중복이라는 메시지 … 왜 중복건을 사람판단까지 올라오게 하는거야»:
    # 쉬는 출처(문화포털 등) 글은 아래 paused_source 에서 멈춰 중복 검사(공개 단계)까지 가지 않았고, 승인하면 그제야 중복으로 끝났다.
    # 중복 검사는 DB 만 본다(링크를 열지 않는다). 운영자가 «다른 행사»로 확인해 승인한 글(dup_checked_by_admin)은 빼지 않는다
    early_dups = []

    def early_dup(r) -> bool:
        c0 = r.get("content") or {}
        if c0.get("dup_checked_by_admin"):
            return False
        a0 = c0.get("ai_suggestion") or {}
        key = (norm(c0.get("title") or ""), a0.get("date_start"))
        loose_hit = key not in published and same_as_published(c0.get("title") or "", a0.get("date_start"), region_of(r), by_day)
        if key not in published and not loose_hit:
            return False
        early_dups.append({"title": c0.get("title"), "source": r.get("source"),
                           "kept": ("이미 공개됨(제목 포함·시작일·지역)" if loose_hit else "이미 공개됨") + " — 멈춤 판정 전에 뺌"})
        if not dry:
            db.supabase.table("raw_posts").update({"status": "DUPLICATE"}).eq("id", r["id"]).in_("status", ["COLLECTED", "PENDING", "REVIEW"]).execute()
        return True

    now_utc = datetime.now(timezone.utc)

    for r in rows:
        a = (r.get("content") or {}).get("ai_suggestion") or {}
        s, e = a.get("date_start", ""), a.get("date_end", "")
        if not (ISO.match(s or "") and ISO.match(e or "")):
            skipped["날짜없음/형식오류"] += 1
            hold(r, "no_date", "시작일·끝나는 날(YYYY-MM-DD)이 없거나 형식이 다름")
            if r["status"] == "REVIEW":
                fail_review(r, "날짜 없음/형식 오류(시작일·끝나는 날 YYYY-MM-DD 필요)")
            continue
        if e < today:
            skipped["기간지남"] += 1; expired_ids.append(r["id"]); continue
        if not region_of(r):
            # 지역(부산 또는 경남 시군)을 수집분·주소·장소·본문 어디서도 못 정했다 → 공개하지 않고 이유를 남긴다(경남으로 넣지 않는다)
            skipped["지역없음"] = skipped.get("지역없음", 0) + 1
            hold(r, "no_region", "지역 없음 — 장소·주소에서 부산·경남 시군을 못 정함. 지역을 채우면 공개")
            if r["status"] == "REVIEW":
                fail_review(r, "지역 없음(부산 또는 경남 시군을 채워야 공개)")
            continue
        # 누리집·블로그 수집분의 «다루지 않는 글»(교육·강좌·체험·회원전·대회·공모전 등, 제목 기준) — 운영자 2026-12-05 «둘 다 고쳐».
        # KOPIS(공연만 싣는다)·인스타(대기함 정리·Claude 판별이 따로 본다)·운영자가 승인한 글은 보지 않는다
        if r["status"] in ("COLLECTED", "PENDING") and r.get("source") not in ("KOPIS", "인스타그램") and not admin_ok(r):
            ne = web_not_event((r.get("content") or {}).get("title"))
            if ne:
                skipped["다루지않음"] = skipped.get("다루지않음", 0) + 1
                if not dry:
                    reject_not_event(db, r, ne, now_iso)
                continue
        if early_dup(r):
            skipped["중복(멈춤 전)"] = skipped.get("중복(멈춤 전)", 0) + 1
            continue
        # 극장 영화(멀티플렉스·일반 개봉 상영)는 넣지 않는다(specs/015, 사용자 결정 2026-11-26)
        if is_theater_film({"title": (r.get("content") or {}).get("title"), "venue": a.get("venue"),
                            "description": (r.get("content") or {}).get("description")}):
            skipped["극장영화"] += 1
            hold(r, "movie", "극장 영화(멀티플렉스·일반 개봉 상영)는 넣지 않음")
            if r["status"] == "REVIEW":
                fail_review(r, "극장 영화(멀티플렉스·일반 개봉 상영)는 넣지 않음")
            continue
        # 쉬는 출처·막힌 누리집(하위 주소 포함, 예: classicbusan.busan.go.kr)의 원문은 링크도 열지 않는다(운영자 11/29 «부산 접속 금지»)
        # 단, 공개 범위(60일) 밖이면 아직 판단할 때가 아니다 → 아래 paused_source(관리자 «아직 검사 전»)로 둔다.
        # 2026-12-06 운영자 «사람판단도 1차적으로 선별이 되서 올라와야지 … 사람판단에 남은 것도 다시 판별해»:
        # 창원문화재단 2027년 2~6월 공연 65건이 «포스터 없음»으로 사람 판단에 몇 달 일찍 올라와 있었다(12/5 «둘 다 고쳐»와 같은 기준)
        if is_held(host_of(r.get("source_url")), no_fetch) and not admin_ok(r) and not held_poster(r) and s <= date_to:
            # 쉬는 출처인데 받아 둔 포스터도 없다(부산 공공데이터 API 다봄 자료는 그림 칸이 없다): 승인해도 공개되지 않으니
            # «검증에서 멈춤»이 아니라 «포스터 없음»으로 둔다(운영자 2026-12-05 «이것들은 뭐야 이미지도 없는 다봄에서 가져온것»)
            skipped["포스터없음"] += 1
            hold(r, "no_poster", "포스터 없음 — 공공데이터 API(다봄 자료)에 그림이 없고, 자동으로 접속하지 않는 사이트라 원문에서 받지 않음. 공식 포스터 주소를 넣거나 «반영 안 함»")
            continue
        if is_held(host_of(r.get("source_url")), no_fetch) and not admin_ok(r):
            skipped["쉬는출처"] = skipped.get("쉬는출처", 0) + 1
            hold(r, "paused_source", f"쉬는 출처({host_of(r.get('source_url'))}) — 다시 읽기 시작하면 검증")
            continue
        # 운영자가 «시작이 60일 넘게 남았지만 지금 공개»를 고른 글(관리자 승인 창의 확인, content.window_ok_by_admin)은 범위 뒤쪽을 넘어도 공개한다
        far_ok = bool((r.get("content") or {}).get("window_ok_by_admin")) and e >= date_from
        if (s > date_to and not far_ok) or e < date_from:
            skipped["기간밖"] += 1
            if r["status"] == "REVIEW":
                fail_review(r, f"공개 범위({date_from}~{date_to}) 밖, 다음 실행에서 다시 봄")
                continue
            # 60일 밖 글도 링크·중복·포스터를 미리 검사한다(운영자 2026-11-29 «자동 공개 대기는 준비가 다 됐다는 뜻»).
            # 공개는 하지 않고, 통과하면 ready_waiting_date 를 남긴다. 사흘 안에 검사했으면 이번엔 건너뛴다
            if s > date_to and not checked_recently(r, now_utc):
                r["_future"] = True
                cands.append(r)
            continue
        cands.append(r)

    if expired_ids and not dry:
        for i in range(0, len(expired_ids), 100):
            db.supabase.table("raw_posts").update({"status": "EXPIRED"}).in_("id", expired_ids[i:i + 100]).execute()

    groups = {}
    for r in cands:
        a = r["content"]["ai_suggestion"]
        groups.setdefault((norm(r["content"]["title"]), a["date_start"]), []).append(r)

    report = {"published": [], "duplicates": list(early_dups), "link_failed": [], "skipped": skipped}
    async with aiohttp.ClientSession() as session:
        for key, grp in groups.items():
            if grp[0].get("_future"):
                await asyncio.sleep(FUTURE_GAP)
            a0 = grp[0]["content"]["ai_suggestion"]
            loose_hit = key not in published and same_as_published(
                grp[0]["content"]["title"], a0["date_start"], region_of(grp[0]), by_day)
            if key in published or loose_hit:
                for r in grp:
                    report["duplicates"].append({"title": r["content"]["title"], "source": r["source"],
                                                 "kept": "이미 공개됨(제목 포함·시작일·지역)" if loose_hit else "이미 공개됨"})
                    if not dry:
                        db.supabase.table("raw_posts").update({"status": "DUPLICATE"}).eq("id", r["id"]).execute()
                continue
            grp.sort(key=rank)
            chosen = None
            link_bad = []
            for r in grp:
                # 다봄 문화달력: 수집할 때 상세 페이지가 열린 것을 확인했다(link_ok_at). 다시 열지 않는다
                # (2026-11-28 링크 153개를 한꺼번에 다시 열다 다봄이 이 회선을 막음)
                if ((r.get("content") or {}).get("ai_suggestion") or {}).get("no_page"):
                    # 원문 페이지가 없는 공공데이터 행(경남 문화행사 API): 열 링크가 없다. 다른 출처가 없으면 사람 판단으로
                    ok, status = False, "원문 주소 없음"
                elif r.get("source") in ("부산문화포털 다봄", "공공데이터(부산 문화)") and ((r.get("content") or {}).get("ai_suggestion") or {}).get("link_ok_at"):
                    ok, status = True, 200
                elif admin_ok(r) and is_held(host_of(r.get("source_url")), no_fetch):
                    # 쉬는 출처(접속하지 않는 누리집)는 열지 않는다. 운영자가 원문을 보고 승인했으므로 그것을 링크 확인으로 본다
                    ok, status = True, "운영자 확인(쉬는 출처)"
                else:
                    ok, status, _ = await check_link(session, r["source_url"])
                if ok:
                    chosen = r; break
                if status != "원문 주소 없음":
                    report["link_failed"].append({"title": r["content"]["title"], "url": r["source_url"], "status": status})
                link_bad.append((r, status))
            if not chosen:
                for r, status in link_bad:  # 같은 행사의 다른 출처가 공개되면 그 줄은 아래에서 DUPLICATE 가 된다
                    if status == "원문 주소 없음":
                        hold(r, "no_original_link", "공공데이터에 원문 주소가 없음 — 사람 판단에서 원문을 찾아 공개")
                        continue
                    hold(r, "link_failed", f"원본 링크 열리지 않음(상태 {status})")
                    if r["status"] == "REVIEW":
                        fail_review(r, f"원본 링크 열리지 않음({status})")
                continue
            # 포스터 없는 행사는 공개하지 않는다(운영자 2026-11-27). 같은 행사의 다른 출처에 포스터가 있으면 그것을 쓴다.
            # 수집분은 그대로 두므로 원문에 포스터가 올라오면 다음 실행에서 다시 본다
            if admin_ok(chosen) and is_held(host_of(chosen.get("source_url")), no_fetch) and held_poster(chosen):
                chosen["_poster"] = held_poster(chosen)   # 운영자가 승인한 쉬는 출처 글: 그림을 받지 않고 수집한 포스터 주소를 쓴다
            elif await no_poster(session, chosen, placeholder_shas, no_fetch):
                alt = None
                for r in grp:
                    if r is not chosen and not await no_poster(session, r, placeholder_shas, no_fetch):
                        ok, _, _ = await check_link(session, r["source_url"])
                        if ok:
                            alt = r; break
                if not alt:
                    skipped["포스터없음"] += 1
                    reason, detail = chosen.get("_poster_hold") or ("no_poster", "")
                    report.setdefault("no_poster", []).append({"title": chosen["content"]["title"], "source": chosen["source"],
                                                               "url": chosen["source_url"], "reason": reason, "detail": detail})
                    for r in grp:  # 같은 행사의 다른 출처도 각자 이유로(링크가 죽었으면 link_failed)
                        if r is chosen:
                            hold(r, reason, detail)
                        elif any(r is b for b, _ in link_bad):
                            hold(r, "link_failed", f"원본 링크 열리지 않음(상태 {next(s for b, s in link_bad if b is r)})")
                        elif r.get("_poster_hold"):
                            hold(r, *r["_poster_hold"])
                    if chosen["status"] == "REVIEW":
                        fail_review(chosen, "포스터 없음(없음·받을 수 없음·안내 그림)")
                    continue
                chosen = alt
            for r in grp:
                if r is not chosen:
                    report["duplicates"].append({"title": r["content"]["title"], "source": r["source"], "kept": chosen["source"]})
                    if not dry:
                        db.supabase.table("raw_posts").update({"status": "DUPLICATE"}).eq("id", r["id"]).execute()
            if chosen.get("_future"):
                # 검사를 모두 통과했지만 아직 공개 범위(60일) 밖: 공개일이 되면 정기 실행이 링크·포스터를 한 번 더 보고 공개한다
                s0 = chosen["content"]["ai_suggestion"]["date_start"]
                open_day = (datetime.fromisoformat(s0) - timedelta(days=(datetime.fromisoformat(date_to) - datetime.fromisoformat(date_from)).days)).date().isoformat()
                hold(chosen, "ready_waiting_date", f"검사 통과(링크·중복·포스터) — {s0} 시작, {open_day}쯤 자동 공개")
                report.setdefault("ready_waiting_date", []).append({"title": chosen["content"]["title"], "source": chosen["source"],
                                                                   "start": s0, "open": open_day})
                continue
            a = chosen["content"]["ai_suggestion"]
            poster = chosen.get("_poster") or (chosen.get("image_urls") or [None])[0] or a.get("poster_url")
            # KOPIS 는 http://www.kopis.or.kr/... 를 준다. https 페이지에서 막히지 않게 https://kopis.or.kr/... 로 (같은 그림)
            if poster and re.match(r"^http://(www\.)?kopis\.or\.kr/", poster):
                poster = re.sub(r"^http://(www\.)?kopis\.or\.kr/", "https://kopis.or.kr/", poster)
            new_images = None
            if chosen["status"] == "REVIEW" and not chosen.get("image_urls"):
                # 인스타 포스터 주소(instagram.com/p/…/media)는 오래 가지 않으므로 저장소에 올린 것만 쓴다(review_instagram 과 같다)
                poster = None
                if a.get("poster_url") and not dry:
                    key = "ig_" + hashlib.sha1(chosen["id"].encode()).hexdigest()[:12]
                    _, p_url, _ = await process_and_upload_image(db.supabase, a["poster_url"], key)
                    if p_url:
                        poster, new_images = p_url, [p_url]
            price = a.get("price", "")
            desc_parts = [chosen["content"].get("description", "").strip()]
            for label, k in (("일시", "time"), ("관람료", "price"), ("관람연령", "age"), ("러닝타임", "runtime"), ("출연", "cast"), ("장르", "genre")):
                if a.get(k):
                    desc_parts.append(f"{label}: {a[k]}")
            event = {
                "title": clean_title(chosen["content"]["title"])[0],  # 제목 노출 규칙(운영자 11/27, title_rules.py)
                "description": "\n".join(p for p in desc_parts if p)[:4000],
                "category": normalize_category(a.get("category")) or "행사",  # 체험·교육 → 체험 (specs/015)
                "region": region_of(chosen),
                "venue": venue_rule(a.get("venue") or ""),  # [지역] 꼬리표 빼기(11/27)
                "event_date_start": a["date_start"],
                "event_date_end": a["date_end"],
                "price_info": price,
                "is_free": "무료" in price,
                "poster_image_url": poster,
                "source": chosen["source"],
                "original_url": chosen["source_url"],
                "status": "PUBLISHED",
                "published_at": datetime.now(timezone.utc).isoformat(),
                "raw_post_id": chosen["id"],
            }
            event = mask_event(event)  # 휴대전화 번호 가리기(운영자 11/27, 일반전화는 그대로)
            if not dry:
                res = db.supabase.table("events").insert(event).execute()
                if not res.data:
                    report["link_failed"].append({"title": event["title"], "url": "", "status": "insert failed"})
                    if chosen["status"] == "REVIEW":
                        fail_review(chosen, "행사 저장 실패")
                    continue
                upd = {"status": "PUBLISHED"}
                if new_images:
                    upd["image_urls"] = new_images
                cleared = clear_hold(db, chosen["id"])  # 공개됐으니 공개 보류 이유를 지운다
                if cleared is not None:
                    upd["content"] = cleared
                db.supabase.table("raw_posts").update(upd).eq("id", chosen["id"]).execute()
            report["published"].append({"title": event["title"], "category": event["category"], "region": event["region"],
                                        "start": event["event_date_start"], "end": event["event_date_end"],
                                        "source": event["source"], "url": event["original_url"]})
            await asyncio.sleep(0.1)

    if review_failed:
        report["review_failed"] = review_failed
    if holds:
        report["holds"] = holds
    tag ="_approved" if ids else ""
    out = os.path.join(OUT_DIR, f"publish_{date_from}_{date_to}{tag}{'_dryrun' if dry else ''}.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    summary = (f"후보 {len(cands)}건 → 발행 {len(report['published'])}, 중복 {len(report['duplicates'])}, "
               f"링크실패 {len(report['link_failed'])}, 제외 {skipped}")
    if review_failed:
        summary += f", 승인 후보 검증 실패 {len(review_failed)}(REVIEW 유지)"
    print(summary)
    print(f"결과: {os.path.abspath(out)}")
    return summary


async def publish_approved(date_from, date_to, dry=False):
    """정기 실행용(specs/003 R2): 인박스에서 승인한 공개 후보만 골라 main(ids=…)으로 같은 검증을 거쳐 공개한다. 한 줄 요약"""
    ids = approved_review_ids(Database())
    if not ids:
        return "승인된 공개 후보 없음"
    return f"승인 {len(ids)}건 → " + await main(date_from, date_to, dry, ids=ids)


if __name__ == "__main__":
    if "--ids" in sys.argv:
        i = sys.argv.index("--ids")
        ONLY_IDS = set(sys.argv[i + 1].split(","))
        del sys.argv[i:i + 2]
    if "--curated" in sys.argv:
        i = sys.argv.index("--curated")
        ONLY_URLS = {e["url"] for e in json.load(open(sys.argv[i + 1], encoding="utf-8"))}
        del sys.argv[i:i + 2]
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    asyncio.run(main(args[0], args[1], "--dry-run" in sys.argv))
