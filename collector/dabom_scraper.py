"""부산문화포털 다봄(busandabom.net) 문화달력 수집 (운영자 2026-11-28 「문화달력으로 붙여」).

왜: 11/28 대조에서 다봄 문화달력(부산 공연·전시·행사) 231건 가운데 63건이 피카에 없었다(대부분 작은 갤러리 전시).
KOPIS 는 공연만 있고 전시가 없다. 다봄 Open API 는 인증키 승인이 필요해, 키가 나올 때까지는 문화달력 화면이
쓰는 목록 주소(/cltrcal/playlist.nm, POST, JSON)와 공개 상세 페이지를 읽는다. AI 는 쓰지 않는다.

흐름: 목록(오늘~60일) → 마감·취소·연기·휴관 뺌 → 이미 받은 것(source, source_id) 건너뜀 → 상세 페이지의
기간·장소·시간·관람연령·설명·티켓가격·주소를 읽어 raw_posts 에 COLLECTED 로 저장. 공개는 정기 실행의
자동 공개(tools/publish_verified.py)가 날짜·포스터·링크·중복을 검증한 뒤 한다(KOPIS 와 같다).
"""
import asyncio
import html
import re
from datetime import datetime, timedelta, timezone

import aiohttp

BASE = "https://busandabom.net"
LIST_URL = BASE + "/cltrcal/playlist.nm"
SOURCE = "부산문화포털 다봄"
HEADERS = {"User-Agent": "Mozilla/5.0 (pick-art-collector/1.0)"}
KST = timezone(timedelta(hours=9))

# 다봄 prg_cd → (피카 분류, 갈래)
PRG = {
    "110": ("공연", "연극"), "120": ("공연", "뮤지컬"), "130": ("공연", "클래식"), "150": ("공연", "공연"),
    "160": ("공연", "국악"), "170": ("공연", "무용"), "180": ("공연", "오페라"), "250": ("공연", "대중음악"),
    "260": ("공연", "공연"), "270": ("공연", "아동·가족"), "140": ("전시", "전시"),
    "190": ("행사", "기타"), "277": ("행사", "영화·강연"), "210": ("행사", "문화행사"), "220": ("행사", "문화행사"),
}
CLOSED = {"2", "3", "4", "5"}  # 마감·취소·연기·휴관
# 2026-11-28 첫 수집 때 상세 241개를 0.3초 간격으로 열고, 공개 단계가 링크 153개를 다시 열자 다봄이 이 회선을 막았다.
# 그래서 간격을 넓히고 한 회차에 새로 여는 상세 페이지 수를 묶는다
DELAY = 2.0
MAX_NEW = 60
DESC_DT = re.compile(r"설명|소개|내용|줄거리")


def detail_url(res_no, prg_cd):
    kind = "event" if prg_cd in ("210", "220") else "play"
    return f"{BASE}/{kind}/view.nm?menuCd=25&lang=ko&url={kind}&prg_cd={prg_cd}&res_no={res_no}"


def _text(s):
    s = re.sub(r"<br\s*/?>", "\n", s or "", flags=re.I)
    s = html.unescape(re.sub(r"<[^>]+>", " ", s))
    s = s.replace("​", "")
    return re.sub(r"[ \t\r\f\v]+", " ", re.sub(r"\n\s*\n+", "\n", s)).strip()


def parse_detail(page):
    """상세 페이지 HTML → {fields(dt→dd), price, address, homepage}"""
    top = page.split('class="bottom"')[0]
    fields = {}
    for dt, dd in re.findall(r"<dt>(.*?)</dt>\s*<dd>(.*?)</dd>", top, re.S):
        k, v = _text(dt), _text(dd)
        if k and v and v != "-":
            fields.setdefault(k, v)
    price = ""
    m = re.search(r'<div class="price">\s*<h3>티켓가격</h3>\s*<ul>(.*?)</ul>', top, re.S)
    if m:
        price = _text(re.sub(r'<p class="exp">.*?</p>', "", m.group(1), flags=re.S))
    addr = ""
    m = re.search(r"<th>주소</th>.*?<tbody>(.*?)</tbody>", page, re.S)
    if m:
        tds = re.findall(r"<td[^>]*>(.*?)</td>", m.group(1), re.S)
        if tds:
            addr = _text(tds[-1])
    hp = ""
    m = re.search(r'class="(?:btn_exhibit|info-1)".*?<a href="(https?://[^"]+)"', top, re.S)
    if m:
        hp = m.group(1)
    return {"fields": fields, "price": price, "address": addr, "homepage": hp}


def to_post(item, det):
    """목록 한 줄 + 상세 → raw_posts 한 줄"""
    cat, genre = PRG.get(item.get("prg_cd") or "", ("행사", "기타"))
    f = det["fields"]
    desc = next((v for k, v in f.items() if DESC_DT.search(k)), "")
    cast = next((v for k, v in f.items() if k in ("출연진", "참여작가", "출연")), "")
    poster = item.get("poster") or ""
    if poster.startswith("/"):
        poster = BASE + poster
    title = (item.get("title") or "").replace("​", "").strip()
    url = detail_url(item["res_no"], item.get("prg_cd") or "")
    venue = (item.get("place_nm") or "").strip()
    if not venue or "선택" in venue:
        venue = f.get("장소", "")
    return {
        "source": SOURCE,
        "source_id": f"dabom_{item['res_no']}",
        "source_url": url,
        "content": {
            "title": title,
            "description": desc[:2000],
            "ai_suggestion": {
                "category": cat, "genre": genre, "region": "부산",
                "venue": venue[:80], "address": det["address"],
                "date_start": item.get("op_st_dt") or "", "date_end": item.get("op_ed_dt") or item.get("op_st_dt") or "",
                "time": f.get("시간", ""), "age": f.get("관람연령", ""), "price": det["price"], "cast": cast[:300],
                # 개인 휴대전화(010)는 받지 않는다. 기관·공간 대표번호만 둔다
                "phone": "" if f.get("문의전화", "").startswith("010") else f.get("문의전화", ""), "homepage": det["homepage"],
                "poster_url": poster, "extracted_by": "dabom_calendar", "dabom_prg_cd": item.get("prg_cd"),
            },
        },
        "image_urls": [poster] if poster else [],
        "status": "COLLECTED",
    }


class DabomScraper:
    def __init__(self, db):
        self.db = db

    async def list_items(self, session, start, end):
        items, page = [], 1
        while True:
            data = {"op_st_dt": start, "op_ed_dt": end, "sort": "1", "perPageNum": "300", "page": str(page)}
            async with session.post(LIST_URL, data=data, headers=HEADERS, timeout=aiohttp.ClientTimeout(total=60)) as r:
                r.raise_for_status()
                js = await r.json(content_type=None)
            items += js.get("playList") or []
            pm = js.get("pageMaker") or {}
            if page >= (pm.get("totalPageCount") or 1):
                return items
            page += 1

    async def scrape(self, days=60, max_new=MAX_NEW):
        import blocked_sites
        today = datetime.now(KST).date()
        start, end = today.strftime("%Y.%m.%d"), (today + timedelta(days=days)).strftime("%Y.%m.%d")
        new = dup = closed = fail = deferred = 0
        failures = []
        state = blocked_sites._load().get("busandabom.net", {})
        if state.get("risky_since"):
            return {"name": "다봄 문화달력", "status": "SUCCESS",
                    "summary": f"⏸️ 다봄 문화달력 쉬는 중: {state['risky_since']}부터 3회 연속 접근 차단 — 관리자 확인 뒤 "
                               "collector/.cache/blocked_sites.json 의 busandabom.net 줄을 지우면 다시 읽음"}
        try:
            async with aiohttp.ClientSession() as session:
                try:
                    raw = await self.list_items(session, start, end)
                except Exception as e:
                    note = blocked_sites.record(self.db, BASE, True, f"목록 {type(e).__name__}")
                    return {"name": "다봄 문화달력", "status": "FAIL", "summary": f"❌ 다봄 문화달력 목록 실패: {type(e).__name__}{note}"}
                blocked_sites.record(self.db, BASE, False)
                seen, items = set(), []
                for it in raw:  # 같은 행사가 여러 줄(회차)로 오기도 한다
                    if it.get("res_no") in seen:
                        continue
                    seen.add(it.get("res_no"))
                    items.append(it)
                for it in items:
                    title = (it.get("title") or "").strip()
                    if str(it.get("status")) in CLOSED:
                        closed += 1
                        continue
                    sid = f"dabom_{it['res_no']}"
                    if self.db.check_duplicate_source(SOURCE, sid):
                        dup += 1
                        continue
                    if new >= max_new:   # 한 회차에 상세 페이지는 이만큼만 연다. 나머지는 다음 회차
                        deferred += 1
                        continue
                    try:
                        async with session.get(detail_url(it["res_no"], it.get("prg_cd") or ""), headers=HEADERS,
                                               timeout=aiohttp.ClientTimeout(total=30)) as r:
                            page = await r.text(errors="replace")
                            blocked_sites.check_response(r.status, page)
                            if r.status != 200:
                                fail += 1; failures.append(f"{title}: 상세 HTTP {r.status}"); continue
                        post = to_post(it, parse_detail(page))
                        # 상세 페이지가 열린 것을 적어 둔다 → 공개 단계는 이 링크를 다시 열지 않는다(요청 수를 줄여 차단을 피한다)
                        post["content"]["ai_suggestion"]["link_ok_at"] = datetime.now(KST).isoformat(timespec="minutes")
                        if self.db.save_raw_post(post):
                            new += 1
                        else:
                            fail += 1; failures.append(f"{title}: DB 저장 실패")
                        await asyncio.sleep(DELAY)
                    except (blocked_sites.SiteBlocked, aiohttp.ClientError, asyncio.TimeoutError) as e:
                        # 막혔거나 끊겼다: 더 두드리지 않고 이 회차를 멈춘다(2026-11-28 241건을 연달아 열다 회선이 막힘)
                        note = blocked_sites.record(self.db, BASE, True, f"상세 {type(e).__name__}")
                        failures.append(f"{title}: {type(e).__name__} — 이 회차 멈춤{note}")
                        fail += 1
                        break
                    except Exception as e:
                        fail += 1; failures.append(f"{title}: {e}")
        except Exception as e:
            return {"name": "다봄 문화달력", "status": "FAIL", "summary": f"❌ 다봄 문화달력 목록 실패: {e}"}
        status = "SUCCESS" if (new or dup) else "FAIL"
        mark = "❌" if status == "FAIL" else ("⚠️" if fail else "✅")
        summary = (f"{mark} 다봄 문화달력 {start}~{end}: {len(items)}건 (신규 {new}, 중복 {dup}, 마감·취소 {closed}, 실패 {fail}"
                   + (f", 다음 회차로 {deferred}" if deferred else "") + ")")
        print(f"[다봄] {summary}", flush=True)
        for x in failures[:20]:
            print(f"  - {x}", flush=True)
        return {"name": "다봄 문화달력", "status": status, "summary": summary, "failures": failures}


if __name__ == "__main__":
    import os, sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    from database import Database
    print(asyncio.run(DabomScraper(Database()).scrape())["summary"])
