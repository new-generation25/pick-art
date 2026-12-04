"""다봄 포스터 받기 — 공공데이터(부산 문화)·다봄 수집분 가운데 포스터가 없는 글에 다봄 포스터를 붙인다.

왜: 부산 문화 공공데이터 API(apis.data.go.kr)에는 그림 칸이 없다. 그림이 없으면 자동 공개가 «포스터 없음»으로 멈춘다.
운영자 2026-12-05 «가로 5개만 받아봐»(시험 5건, 요청 10번 모두 정상) → «회차마다 조금씩 받기».
다봄은 2026-11-28 한꺼번에 수백 번 열었다가 이 회선을 막은 곳이라 아래처럼 묶는다:
  - 한 회차 기본 5건(최대 10건), 글 하나에 상세 페이지 1번 + 그림 1번, 요청 사이 15초
  - 아직 끝나지 않았고 60일 안에 시작하는 글만, 시작일이 가까운 것부터
  - 그림을 못 찾은 글은 3일 동안 다시 열지 않는다(content.poster_fetch)
  - 차단 응답(403·429·503 또는 짧은 차단 안내 화면)이면 그 자리에서 멈추고 7일 쉰다(.cache/dabom_posters_state.json)
붙인 그림은 피카 저장소(posters/posters/dabom_<번호>_orig.webp)에 올린다. 공개는 하지 않는다 — 다봄 글은 쉬는 출처라
관리자 «사람 판단 › 검증에서 멈춤»에서 운영자가 공개 승인한 뒤 정기 실행이 공개한다.

사용(collector 폴더에서):
  python tools/dabom_posters.py                  미리보기: 받을 글만 센다(요청 없음)
  python tools/dabom_posters.py --apply [--limit 5]
"""
import argparse
import asyncio
import json
import os
import re
import sys
import time
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

SOURCES = ("공공데이터(부산 문화)", "부산문화포털 다봄")
BASE = "https://busandabom.net"
LIMIT, LIMIT_MAX = 5, 10
GAP = 15            # 요청 사이(초)
WINDOW_DAYS = 60    # 자동 공개 범위와 같다
RETRY_DAYS = 3
PAUSE_DAYS = 7
IMG_RE = re.compile(r"/images/contents/play_img_\d+\.(?:jpe?g|png|gif)", re.I)
BLOCK_WORDS = ("차단", "접근이 제한", "접근이 거부", "비정상적인 접근", "Access Denied", "Request Rejected")
STATE = os.path.join(HERE, ".cache", "dabom_posters_state.json")
FILES = os.path.join(HERE, ".cache", "dabom_posters")
LOG_DIR = os.path.join(HERE, "logs", "dabom_posters")
BY = "collector:dabom_posters"
KST = timezone(timedelta(hours=9))
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/120.0 Safari/537.36")


class Blocked(Exception):
    """다봄이 이 회선을 막았다"""


def poster_url(page: str):
    """상세 페이지 HTML → 대표 포스터 주소(…/play_img_<n>.jpg). 상세 그림(_detail_1)·빈 그림(noimg)은 고르지 않는다"""
    m = IMG_RE.search(page or "")
    return BASE + m.group(0) if m else None


def is_block(status: int, ctype: str, text: str = "") -> bool:
    if status in (403, 429, 503):
        return True
    if "text" in (ctype or "") and text and len(text) < 20000:
        return any(w in text for w in BLOCK_WORDS)
    return False


def res_no(url: str) -> str:
    m = re.search(r"res_no=(\d+)", url or "")
    return m.group(1) if m else ""


def targets(rows, today: date, now: datetime, limit: int):
    """포스터가 없고, 끝나지 않았고, 60일 안에 시작하고, 최근 3일 안에 못 찾은 적 없는 다봄 글. 시작일 가까운 순"""
    out = []
    last = (today + timedelta(days=WINDOW_DAYS)).isoformat()
    for r in rows:
        if r.get("status") not in ("COLLECTED", "PENDING") or r.get("image_urls"):
            continue
        if "busandabom.net" not in (r.get("source_url") or "") or not res_no(r.get("source_url")):
            continue
        c = r.get("content") or {}
        a = c.get("ai_suggestion") or {}
        if a.get("poster_url"):
            continue
        s, e = a.get("date_start") or "", a.get("date_end") or a.get("date_start") or ""
        if not s or e < today.isoformat() or s > last:
            continue
        tried = (c.get("poster_fetch") or {}).get("at") or ""
        if tried and tried > (now - timedelta(days=RETRY_DAYS)).isoformat():
            continue
        out.append(r)
    out.sort(key=lambda r: ((r["content"].get("ai_suggestion") or {}).get("date_start") or ""))
    return out[:limit]


def load_state(path=STATE):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_state(state, path=STATE):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=1)


def run(store, fetch, upload, now: datetime, limit=LIMIT, apply=False, sleep=time.sleep, state_path=STATE):
    """한 회차. store: rows()·update(rid, image_urls, content) / fetch(url, referer) → (status, ctype, body bytes)
    / upload(no, data) → 저장소 주소 또는 None. 결과 한 줄과 기록을 돌려준다"""
    today = now.astimezone(KST).date()
    state = load_state(state_path)
    if state.get("paused_until", "") > now.isoformat():
        return f"⏸ 다봄 포스터: 쉬는 중({state['paused_until'][:10]}까지, {state.get('reason', '차단 응답')})", []
    rows = store.rows()
    limit = max(1, min(int(limit), LIMIT_MAX))
    todo = targets(rows, today, now, limit)
    waiting = len(targets(rows, today, now, 10 ** 6))
    if not apply:
        return f"다봄 포스터(미리보기): 받을 글 {waiting}건 · 이번 회차 {len(todo)}건", [
            {"id": r["id"], "title": r["content"].get("title")} for r in todo]
    got = noimg = fail = 0
    log, first = [], True

    def get(url, referer):
        nonlocal first
        if not first:
            sleep(GAP)
        first = False
        st, ct, body = fetch(url, referer)
        text = body.decode("utf-8", "replace") if "text" in (ct or "") else ""
        if is_block(st, ct, text):
            raise Blocked(f"HTTP {st}")
        return st, ct, body, text

    def mark(r, result):
        c = r["content"]
        c["poster_fetch"] = {"at": now.isoformat(), "result": result, "by": BY}
        store.update(r["id"], None, c)

    try:
        for r in todo:
            no, page_url = res_no(r["source_url"]), r["source_url"]
            st, ct, _, text = get(page_url, BASE + "/")
            img = poster_url(text) if st == 200 else None
            if not img:
                noimg += 1
                mark(r, f"no_image(HTTP {st})")
                log.append({"id": r["id"], "res_no": no, "result": "no_image", "status": st})
                continue
            st, ct, body, _ = get(img, page_url)
            if st != 200 or not (ct or "").startswith("image") or len(body) < 2000:
                fail += 1
                mark(r, f"image_fail(HTTP {st})")
                log.append({"id": r["id"], "res_no": no, "result": "image_fail", "status": st})
                continue
            url = upload(no, body)
            if not url:
                fail += 1
                log.append({"id": r["id"], "res_no": no, "result": "upload_fail"})
                continue
            c = r["content"]
            c.setdefault("ai_suggestion", {})["poster_url"] = url
            c["poster_source"] = {"from": img, "at": today.isoformat(), "by": BY}
            c["poster_fetch"] = {"at": now.isoformat(), "result": "ok", "by": BY}
            store.update(r["id"], [url], c)
            got += 1
            log.append({"id": r["id"], "res_no": no, "result": "ok", "poster": url, "from": img})
    except Blocked as e:
        until = (now + timedelta(days=PAUSE_DAYS)).isoformat()
        save_state({"paused_until": until, "reason": f"차단 응답 {e}", "at": now.isoformat()}, state_path)
        log.append({"result": "blocked", "detail": str(e)})
        return (f"⚠️ 다봄 포스터: 차단 응답({e}) — 멈추고 {until[:10]}까지 쉼 · 붙임 {got}"), log
    left = max(waiting - got - noimg - fail, 0)
    return f"다봄 포스터: 붙임 {got} · 그림 없음 {noimg} · 실패 {fail} · 남은 {left}", log


class Store:
    def __init__(self, db):
        self.sb = db.supabase

    def rows(self):
        return (self.sb.table("raw_posts").select("id,status,source_url,content,image_urls")
                .in_("source", list(SOURCES)).in_("status", ["COLLECTED", "PENDING"]).execute().data or [])

    def update(self, rid, image_urls, content):
        data = {"content": content}
        if image_urls is not None:
            data["image_urls"] = image_urls
        self.sb.table("raw_posts").update(data).eq("id", rid).in_("status", ["COLLECTED", "PENDING"]).execute()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--limit", type=int, default=LIMIT)
    args = ap.parse_args()
    os.chdir(HERE)
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    import requests
    import blocked_sites
    from database import Database
    import utils
    blocked_sites.allow_dabom_posters()
    db = Database()

    def fetch(url, referer):
        r = requests.get(url, headers={"User-Agent": UA, "Referer": referer}, timeout=30)
        return r.status_code, r.headers.get("content-type", ""), r.content

    def upload(no, data):
        os.makedirs(FILES, exist_ok=True)
        path = os.path.join(FILES, f"dabom_{no}.jpg")
        with open(path, "wb") as f:
            f.write(data)
        orig, _, _ = asyncio.run(utils.process_and_upload_image(db.supabase, path, f"dabom_{no}.jpg"))
        return orig

    now = datetime.now(timezone.utc)
    line, log = run(Store(db), fetch, upload, now, args.limit, args.apply)
    if args.apply and log:
        os.makedirs(LOG_DIR, exist_ok=True)
        with open(os.path.join(LOG_DIR, now.astimezone(KST).strftime("%Y%m%d_%H%M%S") + ".json"), "w", encoding="utf-8") as f:
            json.dump(log, f, ensure_ascii=False, indent=1)
    elif log:
        for x in log:
            print(json.dumps(x, ensure_ascii=False))
    print(line)


if __name__ == "__main__":
    main()
