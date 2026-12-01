"""네이버 블로그(지자체 공식 블로그)에서 행사 일정을 읽는다.

RSS 로 최근 글을 받고, 글 본문에서 '제목 줄 → 📅 날짜 줄 → 📍 장소 줄' 묶음을 행사로 뽑는다.
월간 "○월엔, ○○에서 만나요" 모음 글이 주 대상이다. 관람 후기처럼 📅 줄이 없는 글은 건너뛴다.
로그인 없이 동작한다(rss.blog.naver.com, blog.naver.com/PostView.naver).
모음 글이 없는 단체·예술인 블로그는 scrape_blog_posts 가 글 하나를 행사 하나로 읽어 REVIEW 로 쌓는다(specs/030).
"""
import asyncio
import hashlib
import html
import re
import unicodedata
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

import aiohttp

UA = {"User-Agent": "Mozilla/5.0"}
DATE_MARK = re.compile(r"^(📅|🗓|📆)|^(일시|기간|일정|행사일시|축제 ?기간)\s*[:：]?")
PLACE_MARK = re.compile(r"^(📍|🏛|🎪)|^(장소|행사장소|축제 ?장소)\s*[:：]?")
TIME_MARK = re.compile(r"^⏰")
ROUNDUP = re.compile(r"축제·문화행사|문화행사 모음|행사 모음")
EXCLUDE = re.compile(r"채용|모집|신청기간|접수기간|응모|설문|이벤트 ?기간|홈경기|vs|체육대회|정례조회|간부회의|구독|학술회의|특강")
CATEGORY = [("축제|페스타|페스티벌|야행|문화제|예술제|축전|영화제", "축제"),
            ("음악회|콘서트|가요제|공연|연주회|뮤지컬|연극|오광대|국악|무용|오페라|합창|농악|사물놀이|마당극", "공연"),
            ("전시|展|사진전|미술전|특별전|기획전", "전시")]

# 11.6.(금) / 2026. 11. 7.(토) / 10월 30일(금)
MD = re.compile(r"(?:(20\d\d)\s*[.년]\s*)?(\d{1,2})\s*(?:[./]|월)\s*(\d{1,2})\s*(?:일|\.)?")
# 끝 날짜에 일만 적은 기간: 12.03(목)-05(토) / 12월 3일(목)–6일(일). 시각(«- 7시», «~ 19:30»)과 헷갈리지 않게 뒤에 «일»이나 «(»가 와야 한다
DAY_ONLY_END = re.compile(r"^\s*(?:\([^)]{1,4}\))?\s*[-~–—]\s*(\d{1,2})\s*(?:일|\()")


def _clean(s):
    s = re.sub(r"^[^\w〈<'\"(\[]+", "", s)  # 앞쪽 이모지·기호
    return re.sub(r"\s+", " ", s).strip()


def parse_period(line, ref: date):
    """날짜 줄에서 (시작, 끝, 시간) 을 뽑는다. 연도가 없으면 글 작성일 기준으로 정한다."""
    body = DATE_MARK.sub("", line).strip()
    found = []
    for m in MD.finditer(body):
        y, mo, d = m.group(1), int(m.group(2)), int(m.group(3))
        if not (1 <= mo <= 12 and 1 <= d <= 31):
            continue
        if y:
            yy = int(y)
        else:
            yy = found[-1].year if found else ref.year
            if not found and mo < ref.month - 6:
                yy += 1
            if found and (mo, d) < (found[-1].month, found[-1].day):
                yy += 1
        try:
            found.append(date(yy, mo, d))
        except ValueError:
            continue
        last_end = m.end()
        if len(found) == 2:
            break
    if not found:
        return None
    if len(found) == 1:
        m2 = DAY_ONLY_END.match(body[last_end:])
        if m2 and found[0].day < int(m2.group(1)) <= 31:
            try:
                found.append(found[0].replace(day=int(m2.group(1))))
            except ValueError:
                pass
    t = re.search(r"\d{1,2}:\d{2}\s*(?:~\s*\d{1,2}:\d{2})?", body)
    return found[0].isoformat(), found[-1].isoformat(), t.group(0) if t else ""


def extract_events(lines, ref: date, url: str):
    out = []
    for i, ln in enumerate(lines):
        if not DATE_MARK.search(ln):
            continue
        per = parse_period(ln, ref)
        if not per:
            continue
        # 제목: 위로 올라가며 표지 줄이 아닌 첫 줄
        title = ""
        for j in range(i - 1, max(i - 4, -1), -1):
            c = lines[j]
            if DATE_MARK.search(c) or PLACE_MARK.search(c) or TIME_MARK.search(c):
                break
            if len(_clean(c)) >= 4:
                title = _clean(c)
                # 부제(따옴표 줄) 바로 위에 본 제목이 있으면 합친다
                if j > 0 and re.match(r"^['\"‘“〈<]", c) and len(_clean(lines[j - 1])) >= 4 \
                        and not (DATE_MARK.search(lines[j - 1]) or PLACE_MARK.search(lines[j - 1])):
                    title = f"{_clean(lines[j - 1])} {title}"
                break
        if not title or EXCLUDE.search(title):
            continue
        venue, time_ = "", per[2]
        for c in lines[i + 1:i + 4]:
            if PLACE_MARK.search(c) and not venue:
                venue = _clean(PLACE_MARK.sub("", c))
            elif TIME_MARK.search(c) and not time_:
                time_ = _clean(TIME_MARK.sub("", c))
            elif DATE_MARK.search(c):
                break
        cat = next((v for k, v in CATEGORY if re.search(k, title)), "행사")
        out.append({"title": title, "category": cat, "venue": venue, "start": per[0], "end": per[1],
                    "time": time_, "url": url})
    return out


async def fetch_posts(session, blog_id, limit=50):
    async with session.get(f"https://rss.blog.naver.com/{blog_id}.xml", headers=UA) as r:
        rss = await r.text()
    posts = []
    for it in rss.split("<item>")[1:limit + 1]:
        link = re.search(r"<link>(.*?)</link>", it, re.S).group(1)
        no = re.search(r"(\d{9,})", link).group(1)
        pub = parsedate_to_datetime(re.search(r"<pubDate>(.*?)</pubDate>", it).group(1)).date()
        title = re.sub(r"<!\[CDATA\[|\]\]>", "", re.search(r"<title>(.*?)</title>", it, re.S).group(1)).strip()
        posts.append({"no": no, "pub": pub, "title": title, "url": f"https://blog.naver.com/{blog_id}/{no}"})
    return posts


async def fetch_lines(session, blog_id, no):
    url = f"https://blog.naver.com/PostView.naver?blogId={blog_id}&logNo={no}"
    async with session.get(url, headers=UA) as r:
        raw = await r.text()
    i = raw.find("se-main-container")
    body = raw[i:] if i > 0 else raw
    lines = []
    for m in re.finditer(r'<p[^>]*class="se-text-paragraph[^"]*"[^>]*>(.*?)</p>', body, re.S):
        t = html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).replace("​", "").strip()
        if t:
            lines.append(t)
    return lines


def _norm(title):
    t = re.sub(r"\[[^\]]*\]|\([^)]*\)|[<>《》〈〉\"'‘’“”]", "", title or "")
    return re.sub(r"[\s·,.:\-_~!?&]", "", t).lower()


def _norm_loose(title):
    """연도·회차·기수 표기를 뺀 비교용 제목: «2026 창원시여성합창단_정기연주회» = «창원시여성합창단 2026년 정기연주회»"""
    return re.sub(r"20\d\d년?|제?\d+(?:회|기|주년)", "", _norm(title))


# ── 낱개 행사 글(단체·예술인 블로그, 공지형 게시판 상세) — specs/030 ─────────────────────────────
# 글 하나 = 행사 하나. 본문의 «일시/기간/📅» 줄과 «장소/📍» 줄을 규칙으로 읽는다(AI 없음, 사이트별 코드 없음)
# 강좌 작품전시·수료식은 행사로 보지 않는다(운영자 12/1 반려 «행사 아님 — 강좌 작품전시회는 해당없음»)
SKIP_TITLE = re.compile(r"후기|모집|수강생|채용|휴관|휴무|결과|당첨|설문|합격|공고|리뷰|다녀왔|스케치|영업 ?일정|이용 ?안내"
                        r"|강좌|문화학교|수료식|교양대학")
# «모집기간·신청기간·접수기간»은 행사 날짜가 아니다: 아래 KEY 가 줄 맨 앞에서만 맞으므로 «모집…»으로 시작하는 줄은 걸리지 않는다
_DATE_WORD = r"(?:행사|공연|전시|축제|교육|운영|관람|상영)?\s*(?:일\s*시|일\s*정|기\s*간|날\s*짜|일\s*자)"
_PLACE_WORD = r"(?:행사|공연|전시|교육|관람)?\s*장\s*소"
# «📅 일시:»처럼 표지 그림 뒤에 이름표가 또 붙는 줄도 한 번에 뗀다
EVENT_KEY = re.compile(rf"^(?:(?:📅|🗓|📆)\s*(?:{_DATE_WORD})?|{_DATE_WORD})\s*[:：;]?\s*")
PLACE_KEY = re.compile(rf"^(?:(?:📍|🏛|🎪)\s*(?:{_PLACE_WORD})?|{_PLACE_WORD})\s*[:：;]?\s*")
LEAD = re.compile(r"^[^\w가-힣📅🗓📆📍🏛🎪]+")  # 줄 앞의 •·-○▶ 같은 글머리
TAIL = re.compile(r"\s*(?:개최\s*)?(?:안내(?:드립니다)?|(?:에\s*)?초대합니다|알림|공지)\s*[!.]*$")


def _nfc(s):
    # 아이폰에서 쓴 글은 한글이 자모로 풀려(NFD) 들어온다 — 합쳐야 «일시» 같은 낱말이 맞는다
    return unicodedata.normalize("NFC", s or "")


def _line(s):
    return re.sub(r"\s+", " ", LEAD.sub("", _nfc(s))).strip()


def clean_post_title(title):
    """글 제목 → 행사 제목: 앞의 [말머리]·이모지와 끝의 «개최 안내·초대합니다» 꼬리를 뗀다"""
    t = re.sub(r"^\s*(?:[\[【][^\]】]{1,15}[\]】]\s*)+", "", _nfc(title))
    t = re.sub(r"[^\w)\]」』》>!?]+$", "", _line(t))  # 끝의 ★★ 같은 꾸밈
    t = TAIL.sub("", t)
    return t.strip() or (title or "").strip()


def extract_single_event(title, lines, ref: date, today: date):
    """본문 줄에서 행사 하나를 뽑는다. 행사 글이 아니거나(모집·후기 등), 날짜 줄이 없거나, 이미 끝났으면 None.
    돌려주는 값: {title, start, end, time, venue, category, date_line}"""
    title = _nfc(title)
    if SKIP_TITLE.search(title):
        return None
    lines = [_line(x) for x in lines if x and x.strip()]
    for i, ln in enumerate(lines):
        m = EVENT_KEY.match(ln)
        if not m:
            continue
        per = parse_period(ln[m.end():], ref)
        if not per or per[1] < today.isoformat():
            continue
        if per[0] < (ref - timedelta(days=14)).isoformat():
            # 글보다 2주 넘게 먼저 시작한 기간(9/18~12/4 강좌 운영기간 등)은 행사 알림이 아니다
            continue
        venue = ""
        for c in lines[max(0, i - 3):i + 6]:
            p = PLACE_KEY.match(c)
            if p and len(c) > p.end():
                venue = c[p.end():].strip(" :：;")
                break
        name = clean_post_title(title)
        # 갈래는 제목을 먼저, 없으면 날짜 줄 앞뒤 본문(«이번 공연은…»)으로 정한다
        cat = next((v for k, v in CATEGORY if re.search(k, name)), None) \
            or next((v for k, v in CATEGORY if re.search(k, " ".join(lines[max(0, i - 8):i + 3]))), "행사")
        return {"title": name, "start": per[0], "end": per[1], "time": per[2], "venue": venue[:80],
                "category": cat, "date_line": ln[:200]}
    return None


async def fetch_post(session, blog_id, no):
    """글 본문 줄과 본문 그림 주소(첫 그림이 포스터 후보)"""
    url = f"https://blog.naver.com/PostView.naver?blogId={blog_id}&logNo={no}"
    async with session.get(url, headers=UA) as r:
        raw = await r.text()
    i = raw.find("se-main-container")
    body = raw[i:] if i > 0 else raw
    lines = []
    for m in re.finditer(r'<p[^>]*class="se-text-paragraph[^"]*"[^>]*>(.*?)</p>', body, re.S):
        t = html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).replace("​", "").strip()
        if t:
            lines.append(t)
    imgs = re.findall(r'data-lazy-src="(https://postfiles\.pstatic\.net/[^"]+)"', body) \
        or re.findall(r'src="(https://postfiles\.pstatic\.net/[^"]+)"', body)
    return lines, [u.split("?")[0] + "?type=w966" for u in imgs]


async def scrape_blog_posts(blog_id, region, source_name, db=None, days=45, today=None, upload=None):
    """월간 모음 글이 없는 블로그(단체·예술인)의 낱개 행사 글을 REVIEW(관리자 «공개 후보»·«사람 판단»)로 쌓는다.
    db 가 없으면 뽑은 목록만 돌려준다(dry-run). upload(supabase, 그림주소, 키) → (_, 저장주소, 지문) 는 포스터 올리기"""
    today = today or date.today()
    found, new, dup, read = [], 0, 0, 0
    published = {}
    if db is not None:
        for ev in db.supabase.table("events").select("title,event_date_start").gte("event_date_end", today.isoformat()).execute().data:
            published.setdefault(ev["event_date_start"], []).append(_norm_loose(ev["title"]))
    async with aiohttp.ClientSession() as session:
        for p in await fetch_posts(session, blog_id, 50):
            p["title"] = _nfc(p["title"])
            if (today - p["pub"]).days > days or ROUNDUP.search(p["title"]) or SKIP_TITLE.search(p["title"]):
                continue
            sid = f"post_{p['no']}"
            if db is not None and db.check_duplicate_source(source_name, sid):
                dup += 1
                continue
            lines, imgs = await fetch_post(session, blog_id, p["no"])
            read += 1
            ev = extract_single_event(p["title"], lines, p["pub"], today)
            if not ev:
                continue
            ev.update({"url": p["url"], "post": p["title"], "image": imgs[0] if imgs else ""})
            found.append(ev)
            if db is None:
                continue
            n = _norm_loose(ev["title"])
            if any(n and (n in q or q in n) for q in published.get(ev["start"], []) if q):
                dup += 1
                continue
            p_url = None
            if ev["image"] and upload:
                try:
                    _, p_url, _ = await upload(db.supabase, ev["image"], f"blogpost_{blog_id}_{p['no']}")
                except Exception:
                    p_url = None
            reason = "blog_post_complete" if (ev["venue"] and p_url) else ("no_venue" if not ev["venue"] else "no_poster")
            post = {
                "source": source_name, "source_id": sid, "source_url": p["url"], "status": "REVIEW",
                "image_urls": [p_url] if p_url else [],
                "content": {"title": ev["title"], "description": "",
                            "review_bucket": "candidate" if reason == "blog_post_complete" else "human",
                            "review_reason": reason, "review_bucket_at": datetime.now(timezone.utc).isoformat(),
                            "ai_suggestion": {"category": ev["category"], "region": region, "venue": ev["venue"],
                                              "date_start": ev["start"], "date_end": ev["end"], "date_parsed": True,
                                              "price": "", "time": ev["time"], "extracted_by": "naver_blog_post",
                                              "evidence": f"{source_name} 글 '{p['title']}' ({p['pub']}) · 날짜 줄 «{ev['date_line']}»"}},
            }
            if db.save_raw_post(post):
                new += 1
            await asyncio.sleep(0.5)
    return {"found": found, "new": new, "dup": dup, "read": read}


async def scrape_blog(blog_id, region, source_name, db=None, limit=50):
    """블로그 글에서 행사를 뽑아 raw_posts 에 넣는다. db 가 없으면 뽑은 목록만 돌려준다(dry-run)."""
    found, new, dup = [], 0, 0
    roundups = 0  # 이 블로그에서 읽을 대상(월간 행사 모음 글)이 몇 개였는지. 0이면 이 수집 방식이 맞지 않는 블로그다
    # 이미 공개된 행사와 같은 날 시작하고 제목 한쪽이 다른 쪽을 포함하면 같은 행사로 본다
    # (블로그는 '준공식 및 부곡주민 어울림축제'처럼 다른 출처보다 제목을 길게 쓴다)
    published = {}
    if db is not None:
        for ev in db.supabase.table("events").select("title,event_date_start").execute().data:
            published.setdefault(ev["event_date_start"], []).append(_norm(ev["title"]))
    async with aiohttp.ClientSession() as session:
        for p in await fetch_posts(session, blog_id, limit):
            # 단일 행사 소개 글은 세부 프로그램·교통통제 줄까지 📅 로 적어 오탐이 많다. 월간 모음 글만 읽는다
            if not ROUNDUP.search(p["title"]):
                continue
            roundups += 1
            lines = await fetch_lines(session, blog_id, p["no"])
            for e in extract_events(lines, p["pub"], p["url"]):
                e["post"] = p["title"]
                found.append(e)
                if db is None:
                    continue
                n = _norm(e["title"])
                if any(n in p or p in n for p in published.get(e["start"], []) if p):
                    dup += 1
                    continue
                sid = hashlib.sha1(f"{e['title']}|{e['start']}".encode()).hexdigest()[:16]
                if db.check_duplicate_source(source_name, sid):
                    dup += 1
                    continue
                post = {
                    "source": source_name, "source_id": sid, "source_url": e["url"],
                    "content": {"title": e["title"], "description": "",
                                "ai_suggestion": {"category": e["category"], "region": region, "venue": e["venue"],
                                                  "date_start": e["start"], "date_end": e["end"], "date_parsed": True,
                                                  "price": "", "time": e["time"], "extracted_by": "naver_blog",
                                                  "evidence": f"{source_name} 글 '{p['title']}' ({p['pub']})"}},
                    "image_urls": [], "status": "COLLECTED",
                }
                if db.save_raw_post(post):
                    new += 1
    return {"found": found, "new": new, "dup": dup, "roundups": roundups}
