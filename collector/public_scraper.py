import aiohttp
from bs4 import BeautifulSoup
from database import Database
import asyncio
import random
import re
import html
import json
from urllib.parse import urljoin, quote
from ai_extractor import AIExtractor
from datetime import datetime, timezone, timedelta

from source_loader import find_for_url
from rule_extractor import parse_period
from utils import check_link, process_and_upload_image
from blocked_sites import SiteBlocked, check_response, record as record_block, busan_public, BUSAN_PUBLIC_REASON
from poster_lookup import KopisPosterLookup
from poster_finder import has_poster_rule, load_placeholders, poster_candidates
from naver_blog_scraper import SKIP_TITLE, extract_single_event
import unicodedata

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"}


def _pick(node, spec):
    """'선택자' 는 글자, '선택자@속성' 은 속성 값을 돌려준다."""
    if not spec:
        return ""
    sel, _, attr = spec.partition("@")
    el = node.select_one(sel) if sel else node
    if el is None:
        return ""
    return (el.get(attr) or "") if attr else el.get_text(" ", strip=True)


RETRY_WAIT = 30  # 네트워크 오류 재시도 전 대기(초)


class PublicScraper:
    def __init__(self, db: Database):
        self.db = db
        self._placeholders = None  # 안내 그림 지문(placeholder_images). 첫 쓰임에 한 번 읽는다
        self._hidden = None  # 포스터 없음으로 숨긴 행사 {raw_post_id: event_id}. 첫 쓰임에 한 번 읽는다
        self._kopis = KopisPosterLookup()  # 포스터가 없을 때만 KOPIS 같은 날 공연에서 찾는다(실행 안에서 목록 재사용)

    async def scrape(self, dynamic_targets):
        """대상별 결과 [{name, status, summary}]를 돌려준다."""
        results = []
        if not dynamic_targets: return results

        async with aiohttp.ClientSession(headers=UA) as session:
            for target in dynamic_targets:
                target_name = target.get('name', 'unknown')
                target_url = target.get('value') or target.get('url')
                log_id = target.get('log_id')

                print(f"\n{'='*60}", flush=True)
                print(f"[Scraper] 🎯 Target: {target_name}", flush=True)
                print(f"[Scraper] 🔗 URL: {target_url}", flush=True)
                print(f"[Scraper] 📋 Log ID: {log_id}", flush=True)
                print(f"{'='*60}", flush=True)

                # 네트워크 오류(접속 끊김·시간 초과)는 30초 쉬고 한 번 더 해 본다 (specs/003 R1). 그 밖의 오류는 바로 실패
                # 부산 공공 기관 누리집은 출처 표시와 관계없이 접속하지 않는다(운영자 2026-11-29) — 차단 기록도 남기지 않는다
                if busan_public(target_url or ""):
                    result = {"name": target_name, "status": "SUCCESS", "summary": f"⏸️ 일시 중지: {BUSAN_PUBLIC_REASON}"}
                    print(f"[Scraper] {result['summary']}", flush=True)
                    self._update_log(log_id, result["summary"], result["status"])
                    results.append(result)
                    continue
                blocked_reason = None  # 이번 실행에서 막혔는지(차단 응답·접속 실패). 3회 연속이면 위험 사이트(blocked_sites.py)
                for attempt in (1, 2):
                    try:
                        definition = find_for_url(target_url)
                        if definition:
                            result = await self._scrape_definition(session, definition, target_name)
                        else:
                            result = await self._scrape_generic(session, target_url, target_name)
                        if attempt == 2:
                            result["summary"] += " (재시도 1회 뒤 성공)"
                        break
                    except (aiohttp.ClientConnectionError, asyncio.TimeoutError) as e:
                        if attempt == 1:
                            print(f"[Scraper] ⚠️ 네트워크 오류, 30초 뒤 재시도: {e}", flush=True)
                            await asyncio.sleep(RETRY_WAIT)
                            continue
                        result = {"name": target_name, "status": "FAIL", "summary": f"❌ 사이트 오류(재시도 1회): {str(e)}"}
                        blocked_reason = f"접속 실패 {type(e).__name__}"
                    except SiteBlocked as e:
                        result = {"name": target_name, "status": "FAIL", "summary": f"⛔ 접근 차단: {e}"}
                        blocked_reason = str(e)
                        break
                    except Exception as e:
                        result = {"name": target_name, "status": "FAIL", "summary": f"❌ 사이트 오류: {str(e)}"}
                        break
                if not result["summary"].startswith("⏸️"):  # 일시 중지(정의의 paused)는 접속하지 않았으므로 세지 않는다
                    try:
                        result["summary"] += record_block(self.db, target_url, bool(blocked_reason), blocked_reason or "")
                    except Exception as e:
                        print(f"[Scraper] ⚠️ 차단 기록 실패: {e}", flush=True)

                print(f"\n{'='*60}\n[Scraper] {result['summary']}\n{'='*60}\n", flush=True)
                self._update_log(log_id, result["summary"], result["status"])
                results.append(result)
        return results

    async def _scrape_definition(self, session, d, target_name):
        """collector/sources/<slug>.json 정의를 그대로 실행한다. 사이트별 분기 없음."""
        new = dup = fail = updated = refilled = 0
        not_event = 0  # 공지형 게시판에서 본문에 행사 날짜가 없어 넣지 않은 글(specs/030)
        found = 0
        confirmed_empty = 0  # 빈 목록 안내(empty_text)를 확인한 게시판 수
        expired = []
        print(f"[Scraper] 📐 Definition: {d['slug']} (verified_at {d.get('verified_at')})", flush=True)
        # 정의에 paused 가 있으면 그 누리집에 접속하지 않는다(예: 방화벽 차단 중). 지우면 다시 돈다
        if d.get("paused"):
            return {"name": target_name, "status": "SUCCESS", "summary": f"⏸️ 일시 중지: {d['paused']}"}
        for bi, board in enumerate(d["boards"]):
            if bi and d.get("board_delay"):  # 게시판(탭) 사이에 쉰다. 짧은 간격의 연속 요청을 막는 누리집용
                await asyncio.sleep(d["board_delay"])
            items = await self._list_items(session, d, board)
            print(f"[Scraper] 📊 {board['category']} {board.get('api') and 'API' or board['url']} → {len(items)} items", flush=True)
            # 누리집이 «없습니다» 안내를 냈으면 행사가 없는 것이다: 만료로 보지 않고 「발견 0건」 경고에서도 뺀다(ops_log EMPTY_MARK)
            if not items and getattr(self, "empty_notice", False):
                confirmed_empty += 1
                continue
            # 게시판마다 min_rows 를 따로 둘 수 있다(예: 전시가 없는 달이 잦은 전시 게시판은 0). 없으면 정의 전체 값
            if len(items) < board.get("min_rows", d["expect"]["min_rows"]):
                expired.append(board["url"])
                continue
            found += len(items)
            for it in items:
                title = it["title"]
                period = it["period"]
                link = it["link"]
                # 정의가 id 를 주면 그것을, 아니면 링크 끝부분을 쓴다 (같은 출처 안에서 유일하면 된다)
                lst = board.get("list") or d.get("list") or {}
                source_id = str(it.get("id") or "") if (board.get("api") or lst.get("id") or lst.get("id_regex") or lst.get("id_from_title")) else ""
                source_id = source_id or link.rstrip("/").split("/")[-1]
                if not title or not source_id:
                    fail += 1
                    continue
                # 공지형 게시판(specs/030): 목록에 행사 날짜가 없으면 상세 본문의 «일시·기간·장소» 줄에서 읽는다.
                # 이미 받은 글은 상세를 다시 열지 않는다. 날짜 줄이 없는 글(휴관·모집 공지)은 행사가 아니라 넣지 않는다
                pre_detail = None
                detail_period = (d.get("detail") or {}).get("period") if not lst.get("period") else None
                if detail_period:
                    if SKIP_TITLE.search(unicodedata.normalize("NFC", title)):  # 휴관·모집 공지는 상세를 열지 않는다
                        not_event += 1
                        continue
                    if self.db.get_raw_post(target_name, source_id):
                        dup += 1
                        continue
                    try:
                        pre_detail = BeautifulSoup(await self._fetch_text(session, link, d, board), "html.parser")
                    except Exception as e:
                        print(f"  ❌ 상세 열기 실패 ({type(e).__name__}): {link}", flush=True)
                        fail += 1
                        continue
                    node = pre_detail.select_one(detail_period)
                    ev = extract_single_event(title, node.get_text("\n").split("\n") if node else [],
                                              datetime.now().date(), datetime.now().date())
                    await asyncio.sleep(0.5)
                    if not ev:
                        not_event += 1
                        continue
                    period = {"start": ev["start"], "end": ev["end"], "raw": ev["date_line"], "parsed": True}
                    title = ev["title"]  # «[공지]»·«…안내» 꼬리를 뗀 제목
                    if ev["venue"]:
                        it["venue"] = ev["venue"]
                suggestion = {
                    "category": it.get("category") or board["category"],
                    "region": d["region"],
                    "venue": f"{d['venue']} {it['venue']}".strip() if it.get("venue") and d["venue"] not in it["venue"] else (it.get("venue") or d["venue"]),
                    "date_start": period["start"],
                    "date_end": period["end"],
                    "date_raw": period["raw"],
                    "date_parsed": period["parsed"],
                    "extracted_by": "rule",
                    "source_slug": d["slug"],
                }
                existing = self.db.get_raw_post(target_name, source_id)
                if existing:
                    dup += 1
                    # 포스터 없이 남은 항목(공개 대기 중 그림 없음, 또는 포스터 없음으로 숨긴 행사)만 이번에 다시 찾아본다
                    if await self._refill_existing(session, d, board, it, existing, title, period, suggestion):
                        refilled += 1
                    # 예전 수집분에 날짜가 비어 있으면 규칙 추출값으로 채운다
                    old = (existing.get("content") or {}).get("ai_suggestion") or {}
                    if period["parsed"] and not old.get("date_start"):
                        content = dict(existing["content"]); content["ai_suggestion"] = {**old, **suggestion}
                        self.db.supabase.table("raw_posts").update({"content": content}).eq("id", existing["id"]).execute()
                        updated += 1
                    continue
                ok, status, _ = await check_link(session, link)
                if not ok:
                    print(f"  ❌ 링크 열리지 않음 ({status}): {link}", flush=True)
                    fail += 1
                    continue
                description = ""
                detail = pre_detail
                body_sel = (d.get("detail") or {}).get("body")
                title_sel = (d.get("detail") or {}).get("title")  # 목록 제목이 '..'로 잘리는 사이트
                if body_sel or title_sel:
                    try:
                        if detail is None:
                            detail = BeautifulSoup(await self._fetch_text(session, link, d, board), "html.parser")
                        description = _pick(detail, body_sel) if body_sel else ""
                        full = _pick(detail, title_sel) if title_sel else ""
                        if full:
                            title = re.sub(r"\s+", " ", full).strip()
                    except Exception:
                        pass
                p_url, _ = await self._find_poster(session, d, board, link, detail, it, title, period["start"],
                                                   suggestion["category"], f"{d['slug']}_{source_id}")
                post = {
                    "source": target_name,
                    "source_id": source_id,
                    "source_url": link,
                    "content": {"title": title, "description": description, "ai_suggestion": suggestion},
                    "image_urls": [p_url] if p_url else [],
                    "status": "COLLECTED",
                }
                if d.get("review"):
                    # 정의가 review 면 자동 공개로 보내지 않고 관리자 «공개 후보»·«사람 판단»(REVIEW)에 쌓는다(specs/030)
                    ok_all = bool(p_url and period["parsed"] and suggestion["venue"])  # 장소는 본문 장소 줄, 없으면 정의의 기관 이름
                    post["status"] = "REVIEW"
                    post["content"].update({"review_bucket": "candidate" if ok_all else "human",
                                            "review_reason": "notice_complete" if ok_all else ("no_poster" if not p_url else "no_venue"),
                                            "review_bucket_at": datetime.now(timezone.utc).isoformat()})
                if self.db.save_raw_post(post):
                    new += 1
                    print(f"  ✅ {title[:40]} | {period['start']}~{period['end']}", flush=True)
                else:
                    fail += 1
                await asyncio.sleep(random.uniform(0.3, 0.8))

        if expired and not found:
            return {"name": target_name, "status": "FAIL",
                    "summary": f"❌ 정의 만료 의심: {d['slug']} 목록 선택자가 0건 ({', '.join(expired)})"}
        # 목록이 비어도 정의가 허용(min_rows 0)했으면 실패가 아니다 (예: 아직 이달 일정이 안 올라온 달력)
        status = "SUCCESS" if new or dup or not_event or (found == 0 and not expired) else "FAIL"
        mark = "❌" if status == "FAIL" else ("⚠️" if fail or expired else "✅")
        extra = (f", 날짜보완 {updated}" if updated else "") + (f", 포스터 새로 찾음 {refilled}" if refilled else "")             + (f", 행사 아닌 공지 {not_event}" if not_event else "")
        warn = f" / 정의 만료 의심 게시판 {len(expired)}" if expired else ""
        if found == 0 and confirmed_empty and not expired:
            warn += " (행사 없음 안내 확인)"
        return {"name": target_name, "status": status,
                "summary": f"{mark} 수집 완료: 발견 {found}건 (신규 {new}, 중복 {dup}, 실패 {fail}{extra}){warn}"}

    async def _find_poster(self, session, d, board, link, detail, it, title, date_start, category, key):
        """포스터 찾기 순서: 목록 그림 → (없거나 안내 그림이면) 상세 페이지 포스터 자리 → (공연이고 그래도 없으면) KOPIS 같은 날·
        같은 시도 공연(운영자 11/27 「포스터가 없을시 크롤링 단계에서」). (저장소 주소, 지문) 또는 (None, None)"""
        p_url = sha = None
        if it.get("image"):
            _, p_url, sha = await process_and_upload_image(self.db.supabase, it["image"], key)
            if sha in self._placeholder_set():
                p_url = sha = None
        if not p_url and has_poster_rule(d.get("detail")):
            p_url = await self._detail_poster(session, d, board, link, detail, key)
            sha = None
        if not p_url and category == "공연" and date_start:
            poster, name = await self._kopis.find(session, title, date_start, d.get("region") or "")
            if poster:
                _, p_url, sha = await process_and_upload_image(self.db.supabase, poster, key)
                if p_url and sha not in self._placeholder_set():
                    print(f"  🎫 KOPIS 포스터: {name}", flush=True)
                else:
                    p_url = sha = None
        return p_url, sha

    def _hidden_for_poster(self):
        """포스터 없음으로 숨긴 행사 {raw_post_id: event_id} — 실행마다 한 번 읽는다"""
        if self._hidden is None:
            self._hidden = {}
            try:
                rows = (self.db.supabase.table("events").select("id,raw_post_id").eq("status", "HIDDEN")
                        .ilike("hidden_reason", "%포스터 없음%").execute().data or [])
                self._hidden = {r["raw_post_id"]: r["id"] for r in rows if r.get("raw_post_id")}
            except Exception as e:
                print(f"[Scraper] ⚠️ 숨긴 행사 읽기 실패: {e}", flush=True)
        return self._hidden

    async def _refill_existing(self, session, d, board, it, existing, title, period, suggestion) -> bool:
        """이미 수집한 항목 중 포스터가 없는 것만 다시 찾는다. 찾으면 수집분 그림을 채우고, 포스터 없음으로 숨긴 행사는
        포스터를 넣어 다시 공개한다(공개 대기 중이던 수집분은 다음 공개 단계가 받는다). 포스터가 있는 항목은 건드리지 않는다"""
        hidden_event = self._hidden_for_poster().get(existing["id"])
        if existing.get("image_urls") and not hidden_event:
            return False
        if existing.get("status") not in ("COLLECTED", "PENDING") and not hidden_event:
            return False
        if not period.get("end") or period["end"] < datetime.now(timezone(timedelta(hours=9))).date().isoformat():
            return False
        p_url, sha = await self._find_poster(session, d, board, existing["source_url"], None, it, title,
                                             period.get("start"), suggestion["category"], f"{d['slug']}_{existing['source_id']}")
        if not p_url:
            return False
        self.db.supabase.table("raw_posts").update({"image_urls": [p_url]}).eq("id", existing["id"]).execute()
        if hidden_event:
            patch = {"poster_image_url": p_url, "status": "PUBLISHED", "hidden_reason": None, "hidden_by": None, "hidden_at": None}
            if sha:
                patch["poster_sha256"] = sha
            self.db.supabase.table("events").update(patch).eq("id", hidden_event).execute()
            print(f"  🖼️ 포스터 찾아 다시 공개: {title[:40]}", flush=True)
        return True

    def _placeholder_set(self):
        if self._placeholders is None:
            try:
                self._placeholders = load_placeholders(self.db.supabase)
            except Exception:
                self._placeholders = set()
        return self._placeholders

    async def _detail_poster(self, session, d, board, link, soup, key):
        """상세 페이지 포스터 후보 가운데 안내 그림이 아닌 첫 그림을 올리고 주소를 돌려준다. 없으면 None"""
        try:
            if soup is None:
                soup = BeautifulSoup(await self._fetch_text(session, link, d, board), "html.parser")
            for img in poster_candidates(soup, link, d.get("detail")):
                _, url, sha = await process_and_upload_image(self.db.supabase, img, key)
                if url and sha not in self._placeholder_set():
                    print(f"  🖼️ 상세 페이지 포스터: {img}", flush=True)
                    return url
        except Exception as e:
            print(f"  ⚠️ 상세 포스터 찾기 실패: {type(e).__name__}", flush=True)
        return None

    async def _fetch_text(self, session, url, d, board, headers=None):
        """정의의 encoding(예: euc-kr)을 따른다. 없으면 응답 헤더, 그다음 utf-8."""
        async with session.get(url, headers=headers or {}, timeout=aiohttp.ClientTimeout(total=30)) as r:
            raw = await r.read()
            enc = board.get("encoding") or d.get("encoding") or r.charset or "utf-8"
            status = r.status
        text = raw.decode(enc, errors="replace")
        check_response(status, text)  # 차단 응답이면 SiteBlocked (운영자 11/27: 3회 막히면 위험 사이트)
        return text

    async def _list_items(self, session, d, board):
        """게시판 하나의 항목을 [{id, title, period, link, image, venue}]로 만든다.
        board.api 가 있으면 JSON(월별 또는 기간 조회), 없으면 목록 HTML. 게시판마다 list 를 따로 둘 수 있다."""
        items = []
        now = datetime.now()
        self.empty_notice = False  # 이 게시판에서 빈 목록 안내(empty_text)를 봤는지

        def fill(template, values):
            return re.sub(r"\{([\w-]+)\}", lambda m: str(values.get(m.group(1)) or ""), template)

        def clean(t):
            t = html.unescape(re.sub(r"<br\s*/?>", " ", t or ""))
            t = re.sub(r"\s+", " ", re.sub(r"^\[[^\]]*\]\s*", "", t)).strip()
            # 목록에 붙은 구분 표시('기획 ', '대관 ', '(대관) ')는 제목이 아니다
            return re.sub(r"^\(?(기획|대관|초청|공동기획)\)?\s*", "", t)

        if board.get("api"):
            f = {**d.get("api_fields", {}), **board.get("api_fields", {})}
            seen = set()

            def take(rows, year):
                for row in rows:
                    rid = str(row.get(f["id"]))
                    if rid in seen:
                        continue
                    seen.add(rid)
                    if f.get("period"):
                        period_text = str(row.get(f["period"]) or "")
                    else:
                        start, end = str(row.get(f["start"]) or ""), str(row.get(f["end"]) or "")
                        period_text = f"{start} ~ {end}" if end and end != start else start
                    img = f.get("image_template")
                    quoted = {k: quote(str(v)) for k, v in row.items() if v is not None}
                    items.append({
                        "id": rid,
                        "title": clean(row.get(f["title"])),
                        "period": parse_period(period_text, year),
                        "link": fill(board["link_template"], row),
                        "image": fill(img, quoted) if img and row.get(f.get("image_key", "fileKey")) else "",
                        "venue": clean(str(row.get(f["venue"]) or "")) if f.get("venue") else "",
                        # 한 API에 공연·전시가 섞여 있으면 category 필드 값으로 나눈다 (category_map: {"전시": "전시"} 처럼 포함 문자열 → 분류)
                        "category": next((v for k, v in (f.get("category_map") or {}).items() if k in str(row.get(f.get("category"), ""))), None),
                    })

            def rows_of(data):
                for key in (f.get("rows") or "").split("."):
                    if key:
                        data = data.get(key, []) if isinstance(data, dict) else []
                return data if isinstance(data, list) else []

            if board.get("api_mode") == "range":
                # 기간 조회 API: 오늘부터 range_days 일 뒤까지. 페이지가 page_size 미만이면 멈춘다
                frm = now.date()
                to = frm + timedelta(days=d.get("range_days", 62))
                for page in range(1, f.get("max_pages", 10) + 1):
                    url = fill(board["api"], {"from": frm.isoformat(), "to": to.isoformat(),
                                              "from_compact": frm.strftime("%Y%m%d"), "to_compact": to.strftime("%Y%m%d"), "page": page})
                    rows = rows_of(json.loads(await self._fetch_text(session, url, d, board)))
                    take(rows, now.year)
                    if "{page}" not in board["api"] or len(rows) < f.get("page_size", 20):
                        break
                return items

            for k in range(d.get("months_ahead", 0) + 1):
                y, m = now.year + (now.month - 1 + k) // 12, (now.month - 1 + k) % 12 + 1
                page = 1
                while True:
                    url = fill(board["api"], {"year": y, "month": m, "page": page})
                    data = rows_of(json.loads(await self._fetch_text(session, url, d, board, {"X-Requested-With": "XMLHttpRequest"})))
                    take(data, y)
                    if len(data) < f.get("page_size", 20):
                        break
                    page += 1
            return items

        lst = board.get("list") or d["list"]
        frm = now.date()
        pages = []
        for k in range(d.get("months_ahead", 0) + 1):
            y, m = now.year + (now.month - 1 + k) // 12, (now.month - 1 + k) % 12 + 1
            url = fill(board["url"], {"from": frm.isoformat(), "to": (frm + timedelta(days=d.get("range_days", 62))).isoformat(),
                                      "ym": f"{y}-{m:02d}"})
            if url not in pages:
                pages.append(url)
        if lst.get("follow"):
            # 달력형: 월 화면에서 일정이 있는 날의 링크를 따라가 그 날의 목록을 읽는다
            followed = []
            for url in pages:
                month = BeautifulSoup(await self._fetch_text(session, url, d, board), "html.parser")
                for a in month.select(lst["follow"]):
                    nxt = urljoin(url, (a.get("href") or "").split("#")[0])
                    if nxt not in followed:
                        followed.append(nxt)
            pages = followed
        rows = []
        # 「공연/전시가 없습니다」처럼 누리집이 직접 내는 빈 목록 안내(정의의 empty_text). 보이면 0건이 정상이다
        empty_text = board.get("empty_text") or d.get("empty_text")
        for page_url in pages:
            soup = BeautifulSoup(await self._fetch_text(session, page_url, d, board), "html.parser")
            rows += [(page_url, r) for r in soup.select(lst["rows"])]
            if empty_text and empty_text in soup.get_text(" ", strip=True):
                self.empty_notice = True
            if lst.get("follow"):
                await asyncio.sleep(0.3)
        # 행정·체육 일정이 섞인 목록: include 에 맞는 제목만 남기고, 그중 exclude 에 맞는 것은 뺀다
        include = re.compile(lst["include"]) if lst.get("include") else None
        exclude = re.compile(lst["exclude"]) if lst.get("exclude") else None
        for page_url, row in rows:
            row_title = _pick(row, lst["title"])
            if (include and not include.search(row_title)) or (exclude and exclude.search(row_title)):
                continue
            rid = _pick(row, lst["id"]) if lst.get("id") else row.get(lst.get("id_attr", "data-idx"))
            values = {**row.attrs, "idx": rid}
            if lst.get("link_regex"):
                # onclick="goView('123')" 처럼 링크가 스크립트 안에 있을 때: 첫 그룹을 {m} 으로 쓴다
                m = re.search(lst["link_regex"], str(row))
                if not m:
                    continue
                values["m"] = m.group(1)
            if board.get("link_template"):
                link = fill(board["link_template"], values)
            elif lst.get("link"):
                link = urljoin(page_url, _pick(row, lst["link"]))
            else:
                link = page_url  # 항목마다 상세 주소가 없는 목록(달력의 그날 화면)
            if lst.get("id_regex"):
                m = re.search(lst["id_regex"], link)
                rid = m.group(1) if m else rid
            image = _pick(row, lst.get("image"))
            bg = re.search(r"url[(]['\"]?([^'\")]+)", image or "")
            if bg:  # style="background-image: url(...)" 로 포스터를 거는 목록
                image = bg.group(1)
            items.append({
                "id": rid,
                "title": clean(_pick(row, lst["title"])),
                "period": parse_period(_pick(row, lst.get("period")), now.year),
                "link": link,
                "image": urljoin(page_url, image) if image else "",
                # "장소 : 남가람박물관" 처럼 앞에 붙은 이름표는 뗀다
                "venue": re.sub(r"^([^:]{1,6}:|(공연|전시)?장소)\s*", "", _pick(row, lst.get("venue"))),
                "category": next((v for k, v in (lst.get("category_map") or {}).items() if k in _pick(row, lst.get("category"))), None),
            })
        if lst.get("id_from_title"):
            # 상세 주소가 없어 링크가 여러 항목에 겹친다: 제목+시작일로 id 를 만든다
            for it in items:
                it["id"] = re.sub(r"[^0-9A-Za-z가-힣]", "", f"{it['period']['start']}{it['title']}")[:80]
        if lst.get("dedupe"):
            # 회차마다 한 줄인 목록: 같은 id 는 하나로 합치고 기간을 첫 회~마지막 회로 넓힌다
            merged = {}
            for it in items:
                k = it["id"] or it["link"]
                if k in merged:
                    p, q = merged[k]["period"], it["period"]
                    if q["parsed"] and p["parsed"]:
                        p["start"], p["end"] = min(p["start"], q["start"]), max(p["end"], q["end"])
                        p["raw"] = f"{p['start']} ~ {p['end']}"
                else:
                    merged[k] = it
            items = list(merged.values())
        return items

    async def _scrape_generic(self, session, target_url, target_name):
        """정의 파일이 없는 사이트: 흔한 게시판 선택자로 목록만 시도한다."""
        async with session.get(target_url, timeout=aiohttp.ClientTimeout(total=20)) as response:
            soup = BeautifulSoup(await response.text(), 'html.parser')
        rows = soup.select(".board_list tbody tr") or soup.select("ul.list_type li") or soup.select(".table-list tr")
        print(f"[Scraper] 📊 Found {len(rows)} items using generic selectors (정의 파일 없음)", flush=True)
        if not rows:
            return {"name": target_name, "status": "FAIL",
                    "summary": "❌ 데이터 없음: 선택자 불일치 (정의 파일을 만들어야 함: collector/sources/)"}
        new = dup = fail = 0
        for row in rows:
            link_elem = row.select_one("a")
            if not link_elem:
                continue
            full_url = urljoin(target_url, link_elem.get('href'))
            if self.db.check_duplicate(full_url):
                dup += 1
                continue
            if await self.scrape_detail(session, full_url, target_name, link_elem.get_text(strip=True)):
                new += 1
            else:
                fail += 1
        status = "SUCCESS" if new or dup else "FAIL"
        mark = "❌" if status == "FAIL" else ("⚠️" if fail else "✅")
        return {"name": target_name, "status": status,
                "summary": f"{mark} 수집 완료: 발견 {len(rows)}건 (신규 {new}, 중복 {dup}, 실패 {fail})"}

    def _update_log(self, log_id, summary, status):
        if not log_id: return
        try:
            self.db.supabase.table("crawl_logs").update({
                "result_summary": summary,
                "status": status,
                "finished_at": datetime.now(timezone.utc).isoformat()
            }).eq("id", log_id).execute()
        except: pass

    async def scrape_detail(self, session, url, source, title):
        """정의 파일 없는 사이트용 상세 수집(본문 텍스트에서 날짜 규칙 추출)."""
        try:
            ok, status, _ = await check_link(session, url)
            if not ok:
                print(f"      ❌ 링크 열리지 않음 ({status}): {url}", flush=True)
                return False
            async with session.get(url, timeout=aiohttp.ClientTimeout(total=20)) as response:
                soup = BeautifulSoup(await response.text(), 'html.parser')
            content_div = soup.select_one(".board_view_cont") or soup.select_one(".view_content") or soup.select_one(".cont")
            description = content_div.get_text(" ", strip=True) if content_div else ""
            img_urls = [urljoin(url, img.get('src')) for img in soup.select("img") if img.get('src') and 'download' in img.get('src')]
            clean_title = re.sub(r'^\[.*?\]\s*', '', title).strip()

            ai = AIExtractor()
            suggestion = await ai.extract_metadata(f"제목: {clean_title}\n본문: {description[:1000]}") if ai.enabled else None
            if suggestion is None:
                period = parse_period(description, datetime.now().year)
                suggestion = {'category': '행사', 'region': '경남', 'venue': '',
                              'date_start': period['start'], 'date_end': period['end'],
                              'date_raw': period['raw'][:80], 'date_parsed': period['parsed'], 'extracted_by': 'rule'}
                print(f"      ⏭️ AI 추출 비활성 — 규칙 추출 사용 (날짜 {'성공' if period['parsed'] else '실패'})", flush=True)

            p_url = None
            if img_urls:
                _, p_url, _ = await process_and_upload_image(self.db.supabase, img_urls[0], f"web_{abs(hash(url)) % 10**8}")
            post_data = {
                "source": source,
                "source_id": url.rstrip("/").split("/")[-1],
                "source_url": url,
                "content": {"title": clean_title, "description": description, "ai_suggestion": suggestion},
                "image_urls": [p_url] if p_url else [],
                "status": "COLLECTED"
            }
            return bool(self.db.save_raw_post(post_data))
        except Exception as e:
            print(f"      ❌ Detail error ({url}): {str(e)}", flush=True)
            return False
