"""whitelist 의 인스타그램 계정에서 새 게시물을 읽어 행사 후보를 raw_posts(status=REVIEW)에 쌓는다.

사용: python tools/collect_instagram.py [--dry-run] [--only handle1,handle2] [--role official|informant]
- 로그인 없이 동작한다(로그아웃 브라우저로 프로필 최근 12개, embed 로 캡션). 그래서 매일 돌려야 놓치지 않는다
- 이미 읽은 게시물은 collector/.cache/insta_seen.json 에 남겨 다시 읽지 않는다
- 공개는 하지 않는다. 주간 검토: python tools/review_instagram.py
"""
import asyncio
import json
import os
import re
import sys
import time
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from playwright.async_api import async_playwright  # noqa: E402
from database import Database  # noqa: E402
from insta_browser_scraper import UA, collect_account, load_seen, save_seen, _norm  # noqa: E402

PROFILE_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".cache", "ig_profile")
VISITS_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".cache", "insta_visits.json")
# 정기 실행(main.py run_tool)은 90분에 끊는다. 그 전에 스스로 멈춰 기록을 남긴다(2026-11-27: 계정 586개로 늘어 이틀 연속 90분 초과)
BUDGET_MIN_DEFAULT = 80
SAVE_EVERY = 25
FAIL_STREAK_MAX = 10  # 이만큼 잇달아 계정이 안 열리면 멈춘다


def load_visits():
    try:
        return json.load(open(VISITS_PATH, encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {}


def save_visits(v):
    os.makedirs(os.path.dirname(VISITS_PATH), exist_ok=True)
    json.dump(v, open(VISITS_PATH, "w", encoding="utf-8"), ensure_ascii=False)


REGIONS = "창원 진주 통영 사천 김해 밀양 거제 양산 의령 함안 창녕 고성 남해 하동 산청 함양 거창 합천".split()


async def logged_in(ctx):
    """세션 쿠키(sessionid)가 있으면 로그인 상태다(값은 읽지 않는다)."""
    return any(c["name"] == "sessionid" for c in await ctx.cookies("https://www.instagram.com"))


def arg(name):
    return next((a.split("=", 1)[1] for a in sys.argv if a.startswith(f"--{name}=")), None)


SESSION_MARK = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "logs", "insta_session.txt")


def _mark_session(ok):
    """정기 수집 인스타 로그인 상태를 남긴다(ok/fail 날짜). main.py 가 읽어, 로그인이 풀린 동안은 «같은 단체 인스타가 있어»
    쉬게 한 웹 출처를 대신 읽는다(2026-12-15 운영자 «활성 행사가 많이 낮아진 이유» → «1~4 진행»)"""
    os.makedirs(os.path.dirname(SESSION_MARK), exist_ok=True)
    with open(SESSION_MARK, "w", encoding="utf-8") as f:
        f.write(f"{'ok' if ok else 'fail'} {datetime.now().isoformat(timespec='minutes')}")


async def main(dry):
    db = Database()
    # Supabase 는 한 번에 1000줄까지만 준다 — 인스타 출처가 1000곳을 넘으면(2026-12-19: 1202곳) 뒤쪽 계정이 아예 안 읽혔다. 1000줄씩 나눠 받는다
    # created_at 이 같은 줄이 있어 id 로 한 번 더 정렬해야 페이지 경계에서 빠지거나 겹치지 않는다
    rows, start = [], 0
    while True:
        part = db.supabase.table("whitelist").select("value,name,role,schedule").eq("type", "instagram") \
            .order("created_at").order("id").range(start, start + 999).execute().data or []
        rows += part
        if len(part) < 1000:
            break
        start += 1000
    only = set((arg("only") or "").split(",")) - {""}
    role = arg("role")
    # 수집 주기(2026-11-29, schedule_due.py): 그날 차례인 계정만 읽는다. --only·--all 이면 주기를 보지 않는다
    from schedule_due import is_due
    every = "--all" in sys.argv or bool(only)
    accounts, resting = [], 0
    for w in rows:
        h = w["value"].rstrip("/").split("/")[-1]
        if (only and h not in only) or (role and w.get("role") != role) or w.get("role") == "dormant":
            continue
        if not every and not is_due(w.get("schedule")):
            resting += 1
            continue
        accounts.append({"handle": h, "role": w.get("role"), "name": w.get("name") or h,
                         "region": next((r for r in REGIONS if r in (w.get("name") or "")), "")})
    published = {}
    for ev in db.supabase.table("events").select("title,event_date_start").execute().data:
        published.setdefault(ev["event_date_start"], []).append(_norm(ev["title"]))
    # 계정마다 이미 쌓인 행사 (정리한 제목, 시작일): 같은 계정이 같은 행사를 다시 올린 글은 새로 쌓지 않는다
    known, start = {}, 0
    while True:
        page_rows = (db.supabase.table("raw_posts").select("content").eq("source", "인스타그램")
                     .order("id").range(start, start + 999).execute().data or [])
        for r in page_rows:
            c = r.get("content") or {}
            s = c.get("ai_suggestion") or {}
            if s.get("account") and s.get("date_start"):
                known.setdefault(s["account"].lower(), set()).add((_norm(c.get("title") or ""), s["date_start"]))
        if len(page_rows) < 1000:
            break
        start += 1000
    for a in accounts:
        a["known"] = known.get(a["handle"].lower(), set())
    # 넣기 전 중복 색인: 공개 행사 + 공개 전 수집분 + 대기함 글(운영자 2026-12-05 «수집 단계에서 충분히 검증하고 피카데이터로 가져와야지»)
    from tools.triage_review import DupIndex
    evs, pend, start = [], [], 0
    while True:
        page_rows = (db.supabase.table("events").select("id,title,event_date_start,event_date_end,venue,original_url,insta_post_url")
                     .order("id").range(start, start + 999).execute().data or [])
        evs += page_rows
        if len(page_rows) < 1000:
            break
        start += 1000
    start = 0
    while True:
        page_rows = (db.supabase.table("raw_posts").select("id,source_url,content").in_("status", ["COLLECTED", "PENDING", "REVIEW"])
                     .order("id").range(start, start + 999).execute().data or [])
        pend += page_rows
        if len(page_rows) < 1000:
            break
        start += 1000
    dup_index = DupIndex(evs, pend)
    seen = load_seen()
    total_new = total_found = 0
    # 가장 오래 안 본 계정부터(처음 보는 계정이 맨 앞). 시간 상한에 걸려도 다음 회차가 이어서 본다
    visits = load_visits()
    accounts.sort(key=lambda a: visits.get(a["handle"], ""))
    budget = float(arg("budget-min") or BUDGET_MIN_DEFAULT) * 60
    t0 = time.monotonic()
    done = fails = 0
    async with async_playwright() as p:
        # 로그아웃 상태로 여러 계정을 읽으면 곧 로그인 화면으로 돌려보낸다(is_from_rle). --login 으로 만든 세션을 쓴다
        ctx = await p.chromium.launch_persistent_context(PROFILE_DIR, headless=True, locale="ko-KR", user_agent=UA)
        page = ctx.pages[0] if ctx.pages else await ctx.new_page()
        if not await logged_in(ctx):
            # 종료 코드 2 로 끝내 정기 루틴이 «실패»로 적고 경고를 켜 두게 한다. 예전에는 그냥 끝나 «성공»으로 적히고
            # 그날 인스타 수집을 «마침»으로 표시했다(2026-11-28 운영자 «확인해서 경고 없앨수 있게 해야지»)
            print("⚠️ 인스타그램 로그인 세션이 없다(운영자 로그인 필요): python tools/collect_instagram.py --login")
            if not dry:
                _mark_session(False)
            await ctx.close()
            sys.exit(2)
        if not dry:
            _mark_session(True)
        for a in accounts:
            if time.monotonic() - t0 > budget:
                print(f"⏱️ 시간 상한 {budget/60:.0f}분 — 남은 계정 {len(accounts) - done}개는 다음 회차가 오래된 순서로 이어서 본다")
                break
            try:
                n_new, n_found, found = await collect_account(page, None if dry else db, a, published, seen, dry=dry, dup=dup_index)
            except Exception as e:  # 한 계정이 막혀도 나머지는 계속
                print(f"❌ @{a['handle']}: {e}")
                fails += 1
                # 잇달아 막히면 세션이 풀렸거나 차단된 것이다. 587개를 다 두드리지 않고 멈춘다(2026-11-27 15:00 «0/587» 뒤 세션 없음)
                if fails >= FAIL_STREAK_MAX:
                    print(f"⚠️ {fails}개 계정이 잇달아 열리지 않아 멈춘다 — 로그인 세션 확인: python tools/collect_instagram.py --login")
                    break
                continue
            fails = 0
            total_new += n_new
            total_found += n_found
            print(f"@{a['handle']} ({a['role']}): 새 게시물 {n_new}, 후보 {n_found}")
            for e in found:
                tag = " [포스터만]" if e.get("image_only") else ""
                print(f"   {e['start'] or '날짜?'}~{e['end']} {e['title'][:40]} | {e['venue'][:25]}{tag}")
            done += 1
            visits[a["handle"]] = datetime.now().isoformat(timespec="seconds")
            if not dry and done % SAVE_EVERY == 0:  # 중간에 끊겨도 읽은 기록이 남게
                save_seen(seen)
                save_visits(visits)
            await asyncio.sleep(6)
        await ctx.close()
    if not dry:
        save_seen(seen)
        save_visits(visits)
    sk_end = sum((a.get("skipped") or {}).get("ended", 0) for a in accounts)
    sk_dup = sum((a.get("skipped") or {}).get("dup", 0) for a in accounts)
    print(f"\n계정 {done}/{len(accounts)}개(오늘 차례, 쉬는 계정 {resting}개) → 새 게시물 {total_new}, 행사 후보 {total_found} (status=REVIEW)"
          f" · 넣기 전에 거름: 이미 끝남 {sk_end} · 중복 {sk_dup}")
    # 넣은 글의 포스터를 바로 저장소로 옮긴다: 인스타 그림 주소는 picka.news 에서 안 보여 관리자 카드가 «포스터 없음»이 된다
    # (운영자 2026-11-28 «수집할 때 바로 포스터도 옮기게» → «그렇게 해»). 실패해도 수집 결과는 그대로, 다음 회차가 다시 본다
    if not dry and total_found:
        try:
            from tools.store_review_posters import store, summary
            print(summary(*await store(db.supabase, limit=200)))
        except Exception as e:
            print(f"⚠️ 포스터 저장 실패(다음 정기 실행에서 다시): {e}")
    if accounts and done == 0:
        # 하나도 못 읽었으면 «성공»으로 적히지 않게 종료 코드 2 (경고가 켜진 채 남는다)
        sys.exit(2)


async def login():
    """수집 전용 브라우저 창을 띄운다. 사람이 직접 인스타그램에 로그인하고 창을 닫으면 세션이 PROFILE_DIR 에 남는다."""
    async with async_playwright() as p:
        ctx = await p.chromium.launch_persistent_context(PROFILE_DIR, headless=False, locale="ko-KR", user_agent=UA)
        page = ctx.pages[0] if ctx.pages else await ctx.new_page()
        await page.goto("https://www.instagram.com/accounts/login/")
        print("열린 창에서 로그인한 뒤 창을 닫으세요(로그인 정보 저장 질문은 '정보 저장').")
        await ctx.wait_for_event("close", timeout=0)


if __name__ == "__main__":
    if "--login" in sys.argv:
        asyncio.run(login())
    else:
        asyncio.run(main("--dry-run" in sys.argv))
