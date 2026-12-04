"""공공데이터포털(data.go.kr) 문화 API 수집 — 부산광역시 장르별 공연·전시(부산문화포털 다봄 자료)와 경상남도_문화행사.
(운영자 2026-11-29 «부산 경남 공공데이터 수집기 api 만들어», specs/027-public-data-api)

왜: 11/28 다봄 화면을 대량으로 읽다가 부산시 서버(다봄·부산시청·박물관·미술관이 같은 대역)가 이 회선을 막았다.
같은 다봄 자료를 공공데이터포털 창구(apis.data.go.kr)에서 인증키로 받으면 부산시 서버에 직접 붙지 않는다.
AI 는 쓰지 않는다. 공개는 정기 실행의 자동 공개(tools/publish_verified.py)가 날짜·포스터·중복을 검증한 뒤 한다.

- 부산: 장르별 «목록» API 9개 → 진행 중·예정(끝나는 날 ≥ 오늘, 시작일 ≤ 오늘+WINDOW_DAYS)만 → 이미 받은 것 건너뜀 →
  «상세» API 로 시간·관람연령·관람료·다봄 주소를 받아 raw_posts(COLLECTED)에 저장.
  source·source_id 는 다봄 화면 수집과 같다(«부산문화포털 다봄», dabom_<전시번호>) — 이미 받은 다봄 행사와 겹치지 않는다.
  API 에는 포스터가 없다. 공연은 KOPIS 의 같은 날 공연에서 포스터를 찾는다(poster_lookup). 못 찾으면 자동 공개 단계가
  «포스터 없음»으로 사람 판단에 남긴다. 다봄 상세 주소는 API 가 준 것이라 공개 단계가 다시 열지 않는다(link_ok_at).
- 경남: 경상남도_문화행사 API(시군·장소·기간·내용). 2026-11-29 확인: 19,367건이 최신순인데 가장 최근 행사가 2022-12-31
  — 2023년부터 갱신이 멈췄다. 그래서 정기 실행에서는 읽지 않는다(GN_ENABLED). 갱신되면 켠다.
  원문 주소와 포스터가 없어 자동 공개하지 않는다
  (공개 단계가 «원문 주소 없음»으로 사람 판단에 남긴다). 같은 행사가 다른 출처(KOPIS·누리집)로 들어오면 그쪽이 공개된다.

목록 API 는 오래된 것(2020~)부터 준다. 마지막 쪽부터 거꾸로 읽고, 한 쪽이 통째로 지난 행사면 멈춘다.
사용: python public_data_api.py [--dry-run] [--busan|--gyeongnam]
"""
import asyncio
import math
import os
import re
from datetime import datetime, timedelta, timezone

import aiohttp

KST = timezone(timedelta(hours=9))
BASE = "https://apis.data.go.kr"
# 2026-12-05 운영자 «공공데이터 api에는 이미지가 없다고? 그러면 출처를 공공데이터로 바꿔» — 다봄 화면에서 받은 것(그림 있음, 11/28까지)과
# 공공데이터 API 로 받은 것(그림 칸 없음)을 출처 이름으로 가른다. 번호(dabom_<전시번호>)는 같게 두고 중복 검사는 두 이름 모두 본다
BUSAN_SOURCE = "공공데이터(부산 문화)"
DABOM_SOURCE = "부산문화포털 다봄"  # 다봄 화면 수집(dabom_scraper)
GN_SOURCE = "경상남도 문화행사(공공데이터)"
WINDOW_DAYS = 180   # 시작일이 이보다 먼 행사는 아직 받지 않는다(공개 단계는 60일 밖 글도 미리 검사한다)
PAGE_ROWS = 100
MAX_PAGES_BACK = 8  # 장르마다 마지막 쪽부터 이만큼까지만 거꾸로 읽는다
MAX_NEW = 300       # 한 회차에 새로 상세를 받는 건수
GAP = 0.3           # API 호출 사이 쉬는 초

# 부산 장르 → (서비스 이름, 피카 분류, 갈래). 갈래는 다봄 화면 수집(PRG)과 맞춘다
BUSAN_GENRES = {
    "Exhibit": ("전시", "전시"), "Play": ("공연", "연극"), "Concert": ("공연", "대중음악"),
    "Classic": ("공연", "클래식"), "Musical": ("공연", "뮤지컬"), "Opera": ("공연", "오페라"),
    "Dance": ("공연", "무용"), "Tradition": ("공연", "국악"), "Etc": ("행사", "기타"),
}
ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def api_key():
    return os.getenv("DATA_GO_KR_API_KEY") or ""


def busan_list_url(g):
    return f"{BASE}/6260000/BusanCulture{g}Service/getBusanCulture{g}"


def busan_detail_url(g):
    return f"{BASE}/6260000/BusanCulture{g}DetailService/getBusanCulture{g}Detail"


GN_LIST_URL = f"{BASE}/6480000/gyeongnamculture/gyeongnamcultureList"
GN_ENABLED = False  # 2026-11-29: 경남 문화행사 API 자료가 2022-12-31 에서 멈춤. 정기 실행에서 읽지 않는다

# 한국문화정보원_한눈에보는문화정보(문화포털, 전국). 2026-11-29 확인: 경남·부산 공연·전시가 최신이고 원문 주소(url)·그림(imgUrl,
# culture.go.kr)·관람료·주소를 준다. 지역별 목록(area2)은 XML 로만 온다. from~to 는 시작일 기준이라 넓게 잡고 끝나는 날로 거른다
CI_SOURCE = "문화포털(한국문화정보원)"
CI_AREA_URL = f"{BASE}/B553457/cultureinfo/area2"
CI_DETAIL_URL = f"{BASE}/B553457/cultureinfo/detail2"
CI_SIDO = ("경남", "부산")
CI_CATEGORY = {"공연": "공연", "전시": "전시", "행사/축제": "행사", "교육/체험": "체험"}


def _xml_items(text):
    """문화포털 XML → [{태그: 값}]"""
    out = []
    for block in re.findall(r"<item>(.*?)</item>", text or "", re.S):
        out.append({k: unescape_all(v).strip() for k, v in re.findall(r"<(\w+)>(.*?)</\1>", block, re.S)})
    return out


def unescape_all(s):
    """문화포털은 «&amp;lt;» 처럼 두 번 감싼 글자를 준다(2026-11-29 «&lt;주», «&#39;»). 더 바뀌지 않을 때까지 푼다"""
    import html as _h
    for _ in range(3):
        u = _h.unescape(s or "")
        if u == s:
            break
        s = u
    return s


def _ymd(s):
    s = (s or "").strip()
    return f"{s[:4]}-{s[4:6]}-{s[6:8]}" if re.match(r"^\d{8}$", s) else ""


def ci_post(item, det):
    """문화포털 목록 한 줄 + 상세 → raw_posts 한 줄. 원문 주소가 없으면 no_page(자동 공개하지 않음)"""
    d = det or {}
    sido = (item.get("area") or d.get("area") or "").strip()
    region = "부산" if sido.startswith("부산") else gn_region(item.get("sigungu") or d.get("sigungu"))
    url = (d.get("url") or "").strip() or (d.get("placeUrl") or "").strip()
    img = (d.get("imgUrl") or item.get("thumbnail") or "").strip()
    phone = (d.get("phone") or "").strip()
    a = {
        "category": CI_CATEGORY.get(item.get("serviceName") or "", "행사"), "genre": (item.get("realmName") or "").strip(),
        "region": region, "venue": (item.get("place") or d.get("place") or "").strip()[:80],
        "address": (d.get("placeAddr") or "").strip(),
        "date_start": _ymd(item.get("startDate")), "date_end": _ymd(item.get("endDate")) or _ymd(item.get("startDate")),
        "price": (d.get("price") or "").strip(), "poster_url": img, "homepage": (d.get("placeUrl") or "").strip(),
        "phone": "" if re.search(r"01[016789]-?\d{3,4}-?\d{4}", phone) else phone,
        "extracted_by": "cultureinfo_api",
    }
    if not url:
        a["no_page"] = True
        url = f"https://www.culture.go.kr/#cultureinfo={item.get('seq')}"
    return {
        "source": CI_SOURCE, "source_id": f"cultureinfo_{item.get('seq')}", "source_url": url,
        "content": {"title": (item.get("title") or "").strip(), "description": (d.get("contents1") or "").strip()[:2000],
                    "ai_suggestion": a},
        "image_urls": [img] if img.startswith("http") else [], "status": "COLLECTED",
    }


def in_window(start, end, today, window_days=WINDOW_DAYS) -> bool:
    """진행 중이거나 window_days 안에 시작하는 행사. 날짜 형식이 아니면(0000-00-00 상설 등) False"""
    if not (ISO.match(start or "") and ISO.match(end or "")) or start.startswith("0000"):
        return False
    return end >= today and start <= (datetime.fromisoformat(today) + timedelta(days=window_days)).date().isoformat()


def _items(js):
    """부산 API 는 {서비스: {item: [...], totalCount}}, 경남 API 는 {서비스: {body: {items: {item: [...]}, totalCount}}}"""
    top = next(iter(js.values())) if isinstance(js, dict) and js else {}
    body = top.get("body") or top
    items = body.get("item")
    if items is None:
        items = (body.get("items") or {}).get("item") if isinstance(body.get("items"), dict) else body.get("items")
    if isinstance(items, dict):
        items = [items]
    return items or [], int(body.get("totalCount") or 0), (top.get("header") or {})


def https(u):
    return re.sub(r"^http://", "https://", (u or "").strip())


def gn_region(sigungu):
    """«합천군» → «합천», «창원시» → «창원». 피카 지역 이름은 시군 이름만 쓴다"""
    s = (sigungu or "").strip()
    return re.sub(r"(시|군)$", "", s) if len(s) > 2 else s


def busan_post(item, det, cat, genre, poster=None, now=None):
    """부산 목록 한 줄 + 상세 → raw_posts 한 줄(다봄 화면 수집 to_post 와 같은 모양)"""
    d = det or {}
    venue = (d.get("place_nm") or item.get("place_nm") or "").strip()
    if "선택" in venue:
        venue = ""
    url = https(d.get("dabom_url")) or f"https://busandabom.net/play/view.nm?lang=ko&url=play&menuCd=8&res_no={item['res_no']}"
    price = (d.get("price") or "").strip()
    if not price and item.get("pay_at") == "N":
        price = "무료"
    a = {
        "category": cat, "genre": genre, "region": "부산", "venue": venue[:80],
        "date_start": item.get("op_st_dt") or "", "date_end": item.get("op_ed_dt") or item.get("op_st_dt") or "",
        "time": (d.get("showtime") or "").strip(), "age": (d.get("rating") or "").strip(), "price": price,
        "cast": (d.get("crew") or "").strip()[:300], "organizer": (d.get("enterprise") or "").strip()[:120],
        "poster_url": poster or "", "extracted_by": "busan_culture_api",
        # 다봄 상세 주소는 공공 API 가 준 것이다 → 공개 단계는 이 링크를 다시 열지 않는다(다봄은 11/28부터 이 회선을 막음)
        "link_ok_at": (now or datetime.now(KST)).isoformat(timespec="minutes"),
    }
    return {
        "source": BUSAN_SOURCE, "source_id": f"dabom_{item['res_no']}", "source_url": url,
        "content": {"title": (item.get("title") or "").replace("​", "").strip(),
                    "description": (d.get("original") or "").strip()[:2000], "ai_suggestion": a},
        "image_urls": [poster] if poster else [], "status": "COLLECTED",
    }


def gn_post(item):
    """경남 문화행사 한 줄 → raw_posts 한 줄. 원문 주소가 없어 no_page 를 단다(자동 공개하지 않음)"""
    tel = (item.get("tel") or "").strip()
    return {
        "source": GN_SOURCE, "source_id": f"gnculture_{item['entid']}",
        # 원문 페이지가 없다. 행 구분용으로 데이터셋 주소에 번호를 붙인다(공개 단계는 no_page 를 보고 열지 않는다)
        "source_url": f"https://www.data.go.kr/data/15062536/openapi.do#entid={item['entid']}",
        "content": {"title": (item.get("title") or "").strip(), "description": (item.get("contents") or "").strip()[:2000],
                    "ai_suggestion": {
                        "category": "행사", "genre": "기타", "region": gn_region(item.get("sigungu")),
                        "venue": (item.get("place") or "").strip()[:80],
                        "date_start": item.get("start_date") or "", "date_end": item.get("end_date") or item.get("start_date") or "",
                        "time": (item.get("time") or "").strip(), "organizer": (item.get("manager") or "").strip()[:120],
                        # 개인 휴대전화(010)는 받지 않는다
                        "phone": "" if tel.startswith("010") else tel,
                        "extracted_by": "gn_culture_api", "no_page": True,
                    }},
        "image_urls": [], "status": "COLLECTED",
    }


class PublicDataScraper:
    def __init__(self, db, dry=False):
        self.db, self.dry = db, dry
        self.calls = 0

    async def _get(self, session, url, **params):
        if self.calls:
            await asyncio.sleep(GAP)
        self.calls += 1
        q = {"serviceKey": api_key(), "resultType": "json", **params}
        async with session.get(url, params=q, timeout=aiohttp.ClientTimeout(total=60)) as r:
            if r.status != 200:
                raise RuntimeError(f"HTTP {r.status}")
            return await r.json(content_type=None)

    async def _recent(self, session, url, today, start_key, end_key):
        """마지막 쪽부터 거꾸로 읽어 기간 안 행사만 모은다. 한 쪽이 통째로 지난 행사면 멈춘다"""
        _, total, header = _items(await self._get(session, url, pageNo=1, numOfRows=1))
        code = str(header.get("code") or header.get("resultCode") or "00")
        if code not in ("00", "0"):
            raise RuntimeError(f"API {code} {header.get('message') or header.get('resultMsg') or ''}".strip())
        out = []
        last = max(1, math.ceil(total / PAGE_ROWS))
        for page in range(last, max(0, last - MAX_PAGES_BACK), -1):
            items, _, _ = _items(await self._get(session, url, pageNo=page, numOfRows=PAGE_ROWS))
            live = [i for i in items if (i.get(end_key) or "") >= today]
            out += [i for i in items if in_window(i.get(start_key) or "", i.get(end_key) or "", today)]
            if not live:
                break
        return out

    async def scrape_busan(self, session, today):
        from poster_lookup import KopisPosterLookup
        kopis = KopisPosterLookup()
        new = dup = fail = deferred = found = kopis_posters = 0
        failures = []
        for g, (cat, genre) in BUSAN_GENRES.items():
            try:
                items = await self._recent(session, busan_list_url(g), today, "op_st_dt", "op_ed_dt")
            except Exception as e:
                fail += 1; failures.append(f"{genre} 목록: {e}")
                continue
            found += len(items)
            for it in items:
                sid = f"dabom_{it['res_no']}"
                if self.db and (self.db.check_duplicate_source(BUSAN_SOURCE, sid) or self.db.check_duplicate_source(DABOM_SOURCE, sid)):
                    dup += 1; continue
                if new >= MAX_NEW:
                    deferred += 1; continue
                try:
                    det_items, _, _ = _items(await self._get(session, busan_detail_url(g), res_no=it["res_no"], pageNo=1, numOfRows=1))
                    det = det_items[0] if det_items else {}
                except Exception as e:
                    det = {}
                    failures.append(f"{(it.get('title') or '')[:20]}: 상세 {e} — 목록 값으로 저장")
                poster = None
                if cat == "공연":
                    try:
                        poster, _ = await kopis.find(session, it.get("title") or "", it.get("op_st_dt") or "", "부산")
                    except Exception:
                        poster = None
                    kopis_posters += bool(poster)
                post = busan_post(it, det, cat, genre, poster)
                if self.dry:
                    new += 1; continue
                if self.db.save_raw_post(post):
                    new += 1
                else:
                    fail += 1; failures.append(f"{post['content']['title'][:20]}: DB 저장 실패")
        return {"found": found, "new": new, "dup": dup, "fail": fail, "deferred": deferred,
                "kopis_posters": kopis_posters, "failures": failures}

    async def scrape_gyeongnam(self, session, today):
        new = dup = fail = 0
        failures = []
        try:
            items = await self._recent(session, GN_LIST_URL, today, "start_date", "end_date")
        except Exception as e:
            return {"found": 0, "new": 0, "dup": 0, "fail": 1, "failures": [f"목록: {type(e).__name__} {e}"]}
        for it in items:
            sid = f"gnculture_{it['entid']}"
            if self.db and self.db.check_duplicate_source(GN_SOURCE, sid):
                dup += 1; continue
            if self.dry:
                new += 1; continue
            if self.db.save_raw_post(gn_post(it)):
                new += 1
            else:
                fail += 1; failures.append(f"{(it.get('title') or '')[:20]}: DB 저장 실패")
        return {"found": len(items), "new": new, "dup": dup, "fail": fail, "failures": failures}

    async def _get_text(self, session, url, **params):
        if self.calls:
            await asyncio.sleep(GAP)
        self.calls += 1
        q = {"serviceKey": api_key(), **params}
        async with session.get(url, params=q, timeout=aiohttp.ClientTimeout(total=120)) as r:
            t = await r.text()
            if r.status != 200 or "<resultCode>00</resultCode>" not in t:
                raise RuntimeError(f"HTTP {r.status} {re.sub(r'<[^>]+>', ' ', t)[:120].strip()}")
            return t

    async def scrape_cultureinfo(self, session, today):
        """문화포털(한국문화정보원) 지역별 목록 → 진행·예정만 → 새 것만 상세(원문 주소·그림·관람료·주소)"""
        new = dup = fail = found = 0
        failures = []
        frm = (datetime.fromisoformat(today) - timedelta(days=365)).strftime("%Y%m%d")
        to = (datetime.fromisoformat(today) + timedelta(days=WINDOW_DAYS)).strftime("%Y%m%d")
        for sido in CI_SIDO:
            items = []
            try:
                for page in range(1, 11):  # 한 쪽 1,000건 — 1년 치가 넘치면 다음 쪽(최대 10쪽)
                    got = _xml_items(await self._get_text(session, CI_AREA_URL, PageNo=page, numOfrows=1000, sido=sido,
                                                          **{"from": frm, "to": to}))
                    items += got
                    if len(got) < 1000:
                        break
            except Exception as e:
                fail += 1; failures.append(f"{sido} 목록: {e}")
                if not items:
                    continue
            items = [i for i in items if in_window(_ymd(i.get("startDate")), _ymd(i.get("endDate")) or _ymd(i.get("startDate")), today)]
            found += len(items)
            for it in items:
                sid = f"cultureinfo_{it.get('seq')}"
                if self.db and self.db.check_duplicate_source(CI_SOURCE, sid):
                    dup += 1; continue
                if new >= MAX_NEW:
                    continue
                try:
                    det = (_xml_items(await self._get_text(session, CI_DETAIL_URL, seq=it.get("seq"))) or [{}])[0]
                except Exception as e:
                    det = {}
                    failures.append(f"{(it.get('title') or '')[:20]}: 상세 {e} — 목록 값으로 저장")
                post = ci_post(it, det)
                if self.dry:
                    new += 1; continue
                if self.db.save_raw_post(post):
                    new += 1
                else:
                    fail += 1; failures.append(f"{post['content']['title'][:20]}: DB 저장 실패")
        return {"found": found, "new": new, "dup": dup, "fail": fail, "failures": failures}

    async def scrape(self, busan=True, gyeongnam=None, cultureinfo=True):
        """정기 실행용. 결과 두 줄 [{name, status, summary}]"""
        today = datetime.now(KST).date().isoformat()
        gyeongnam = GN_ENABLED if gyeongnam is None else gyeongnam
        out = []
        if not api_key():
            return [{"name": "공공데이터 문화 API", "status": "FAIL",
                     "summary": "❌ 공공데이터 문화 API: 인증키(DATA_GO_KR_API_KEY)가 collector/.env.local 에 없음"}]
        async with aiohttp.ClientSession() as session:
            if busan:
                r = await self.scrape_busan(session, today)
                ok = r["new"] or r["dup"]
                mark = "❌" if not ok else ("⚠️" if r["fail"] else "✅")
                out.append({"name": "부산 문화 API", "status": "SUCCESS" if ok else "FAIL", "failures": r["failures"],
                            "summary": (f"{mark} 부산 문화 API 수집 완료: 발견 {r['found']}건 (신규 {r['new']}, 중복 {r['dup']}, 실패 {r['fail']})"
                                        f" · KOPIS 포스터 {r['kopis_posters']}" + (f" · 다음 회차로 {r['deferred']}" if r["deferred"] else ""))})
            if cultureinfo:
                r = await self.scrape_cultureinfo(session, today)
                ok = r["new"] or r["dup"] or (r["found"] == 0 and not r["fail"])
                mark = "❌" if not ok else ("⚠️" if r["fail"] else "✅")
                out.append({"name": "문화포털 API(경남·부산)", "status": "SUCCESS" if ok else "FAIL", "failures": r["failures"],
                            "summary": f"{mark} 문화포털 API(경남·부산) 수집 완료: 발견 {r['found']}건 (신규 {r['new']}, 중복 {r['dup']}, 실패 {r['fail']})"})
            if gyeongnam:
                r = await self.scrape_gyeongnam(session, today)
                ok = r["new"] or r["dup"] or (r["found"] == 0 and not r["fail"])
                mark = "❌" if not ok else ("⚠️" if r["fail"] else "✅")
                out.append({"name": "경남 문화행사 API", "status": "SUCCESS" if ok else "FAIL", "failures": r["failures"],
                            "summary": f"{mark} 경남 문화행사 API 수집 완료: 발견 {r['found']}건 (신규 {r['new']}, 중복 {r['dup']}, 실패 {r['fail']})"})
        for x in out:
            print(f"[공공데이터] {x['summary']}", flush=True)
            for f in x.get("failures", [])[:10]:
                print(f"  - {f}", flush=True)
        return out


if __name__ == "__main__":
    import argparse
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="저장하지 않고 센다(이미 받은 것 확인은 DB 를 읽는다)")
    ap.add_argument("--busan", action="store_true")
    ap.add_argument("--gyeongnam", action="store_true", help="경상남도_문화행사 API(2022년에서 멈춤)도 읽는다")
    ap.add_argument("--cultureinfo", action="store_true", help="문화포털 API(경남·부산)만")
    a = ap.parse_args()
    from database import Database
    every = not (a.busan or a.gyeongnam or a.cultureinfo)
    asyncio.run(PublicDataScraper(Database(), dry=a.dry_run).scrape(
        busan=every or a.busan, gyeongnam=a.gyeongnam or None, cultureinfo=every or a.cultureinfo))
