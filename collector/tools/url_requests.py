"""«새 행사는 주소만» 대기열 (specs/026). 원문 읽기는 이 PC 의 클로드 예약작업이 하고, 이 도구는 대상을 내주고 결과를 저장한다.

운영자 2026-11-29 «행사 > 새 행사는 그냥 주소만 붙여 넣도록해. 나머지는 클로드가 다음 처리 때 할 수 있도록. 바로실행 버튼(api)도 만들고».
관리자 «새 행사» → event_url_requests(queued, due_at = 다음 10:00·16:00) → 예약작업(30분마다)이 due_at 이 지난 것만 집는다.
«바로 실행»은 due_at 을 지금으로 당긴다(url_requests_run_now). 공개는 add_curated → publish_verified --curated 검증을 그대로 거친다.
지시문: collector/prompts/url_requests.md

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8. 첫 줄 JSON, 마지막 줄 한 줄 요약)
  python tools/url_requests.py --pending [--limit 10]
      2시간 넘게 running 인 요청은 failed(시간 초과)로 닫는다. due_at 이 지난 queued 를 running 으로 집어
      {"items": [{id, url, note, report_id}], "auto": [...]} 를 찍는다. 아래는 클로드에게 넘기지 않고 바로 닫는다(auto):
        - 같은 원본 주소의 행사가 이미 공개돼 있음 → done(이미 공개됨)
        - 인스타그램·스레드·페이스북 주소 → held(이 경로에서 처리하지 않음)
        - 쉬게 한 출처(위험 사이트 포함)의 주소 → held(접속하지 않음)
  python tools/url_requests.py --save --file <결정 JSON>
      [{id, decision: publish|hold, reason, event?: {title, category, region, venue, start, end, image, source, evidence, price?, time?, description?, url?}}]
      를 엄격히 검사하고(틀리면 저장 안 함), publish 는 큐레이션 파일로 add_curated → publish_verified --curated 를 돌린 뒤
      공개됐는지 DB 에서 확인해 done(행사 id) 또는 held(검증에서 멈춘 이유)로 닫는다. 제보에서 온 요청은 공개되면 제보도 닫는다.
  python tools/url_requests.py --fail <요청 id> --reason "..."
"""
import argparse
import json
import os
import re
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlparse

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

KST = timezone(timedelta(hours=9))
ISO = re.compile(r"^20\d\d-\d\d-\d\d$")
STALE = timedelta(hours=2)
LIMIT = 10
CATEGORIES = ["공연", "전시", "축제", "체험", "행사"]
REGIONS = ["창원", "김해", "진주", "통영", "거제", "양산", "밀양", "사천", "함안", "고성", "합천", "거창", "함양", "창녕",
           "의령", "남해", "하동", "산청", "부산"]
SNS = ("instagram.com", "threads.net", "threads.com", "facebook.com", "fb.com")
CURATED_DIR = os.path.join(HERE, "curated")
LOG_DIR = os.path.join(HERE, "logs", "url_requests")
EVENT_KEYS = {"title", "category", "region", "venue", "start", "end", "image", "source", "evidence", "price", "time", "description", "url"}
POSTER_HOLD_TEXT = {
    "no_poster": "포스터 없음 — 원문에 그림이 없음", "poster_unreachable": "포스터를 받지 못함", "placeholder_only": "안내 그림뿐",
    "link_failed": "원본 링크가 열리지 않음", "movie": "극장 영화라 넣지 않음", "paused_source": "쉬는 출처",
}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def today_kst() -> str:
    return datetime.now(KST).date().isoformat()


def host_of(url: str) -> str:
    h = (urlparse(url).hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def is_sns(url: str) -> bool:
    h = host_of(url)
    return any(h == s or h.endswith("." + s) for s in SNS)


# ── DB 창구(시험에서는 가짜로 바꾼다) ──
class Store:
    def __init__(self, db):
        self.sb = db.supabase
        self.db = db

    def stale_running(self, before_iso):
        return self.sb.table("event_url_requests").select("id").eq("status", "running").lt("started_at", before_iso).execute().data or []

    def due(self, now_iso, limit):
        return (self.sb.table("event_url_requests").select("*").eq("status", "queued").lte("due_at", now_iso)
                .order("created_at").limit(limit).execute().data or [])

    def get(self, rid):
        r = self.sb.table("event_url_requests").select("*").eq("id", rid).execute().data
        return r[0] if r else None

    def set(self, rid, expect, fields) -> bool:
        r = self.sb.table("event_url_requests").update(fields).eq("id", rid).eq("status", expect).execute().data   # supabase-py 는 바꾼 줄을 돌려준다
        return bool(r)

    def published_by_url(self, url):
        r = (self.sb.table("events").select("id,title,status").eq("original_url", url).eq("status", "PUBLISHED").limit(1).execute().data)
        return r[0] if r else None

    def raw_by_url(self, url):
        r = (self.sb.table("raw_posts").select("id,status,content").eq("source_url", url).order("collected_at", desc=True).limit(1).execute().data)
        return r[0] if r else None

    def paused_hosts(self):
        from blocked_sites import paused_hosts
        return paused_hosts(self.db)

    def close_report(self, report_id, event_id, title):
        self.sb.table("reports").update({"status": "done", "handled_at": now_utc().isoformat(), "event_id": event_id,
                                         "admin_note": f"주소 요청으로 등록 {event_id[:8]} «{title[:40]}»"}).eq("id", report_id).eq("status", "new").execute()

    def set_credit(self, event_id, credit):
        self.sb.table("events").update({"tip_credit": credit}).eq("id", event_id).is_("tip_credit", "null").execute()


def make_store():
    os.chdir(HERE)
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    from database import Database
    return Store(Database())


def auto_close(req, store, paused) -> dict | None:
    """클로드에게 넘기지 않고 바로 닫을 요청이면 {status, result} — 아니면 None"""
    url = req["url"]
    ev = store.published_by_url(url)
    if ev:
        return {"status": "done", "result": {"already": True, "event_id": ev["id"], "title": ev["title"], "reason": "같은 원본 주소의 행사가 이미 공개돼 있음"}}
    if is_sns(url):
        return {"status": "held", "result": {"reason": "인스타그램·스레드·페이스북 주소는 이 경로에서 읽지 않음 — 인스타 게시물은 그 계정을 출처에 넣으면 정기 수집이 «공개 판단»으로 가져옵니다(스레드는 출처가 아님). 기관·단체 누리집이나 예매처 주소가 있으면 그 주소로 다시 맡겨 주세요."}}
    if host_of(url) in paused:
        return {"status": "held", "result": {"reason": f"쉬게 한 출처({host_of(url)}) — 접속하지 않음(위험 사이트·차단 회선). 다른 공식 주소로 맡겨 주세요."}}
    return None


def pending(store, limit=LIMIT, now=None):
    now = now or now_utc()
    for r in store.stale_running((now - STALE).isoformat()):
        store.set(r["id"], "running", {"status": "failed", "finished_at": now.isoformat(), "error": "시간 초과(2시간 넘게 처리 중)"})
    try:
        paused = store.paused_hosts()
    except Exception:
        paused = set()
    items, auto = [], []
    for req in store.due(now.isoformat(), limit):
        if not store.set(req["id"], "queued", {"status": "running", "started_at": now.isoformat()}):
            continue   # 그사이 취소·처리됨
        closed = auto_close(req, store, paused)
        if closed:
            store.set(req["id"], "running", {"status": closed["status"], "finished_at": now.isoformat(), "result": closed["result"]})
            auto.append({"id": req["id"], "url": req["url"], **closed})
            continue
        items.append({"id": req["id"], "url": req["url"], "note": req.get("note"), "report_id": req.get("report_id")})
    return {"items": items, "auto": auto}


def validate(decisions, today) -> list:
    errs = []
    if not isinstance(decisions, list) or not decisions:
        return ["결정이 비어 있거나 배열이 아님"]
    seen = set()
    for i, d in enumerate(decisions):
        tag = f"[{i}] {d.get('id', '?')}"
        if set(d) - {"id", "decision", "reason", "event"}:
            errs.append(f"{tag}: 모르는 키 {sorted(set(d) - {'id', 'decision', 'reason', 'event'})}")
        if d.get("id") in seen:
            errs.append(f"{tag}: id 가 두 번")
        seen.add(d.get("id"))
        if d.get("decision") not in ("publish", "hold"):
            errs.append(f"{tag}: decision 은 publish·hold"); continue
        if not str(d.get("reason") or "").strip():
            errs.append(f"{tag}: reason 이 비어 있음")
        if d["decision"] == "hold":
            continue
        e = d.get("event")
        if not isinstance(e, dict):
            errs.append(f"{tag}: publish 에는 event 가 필요"); continue
        if set(e) - EVENT_KEYS:
            errs.append(f"{tag}: event 에 모르는 키 {sorted(set(e) - EVENT_KEYS)}")
        for k in ("title", "category", "region", "venue", "start", "end", "image", "source", "evidence"):
            if not str(e.get(k) or "").strip():
                errs.append(f"{tag}: event.{k} 가 비어 있음")
        if e.get("category") and e["category"] not in CATEGORIES:
            errs.append(f"{tag}: category 는 {CATEGORIES} 중 하나")
        if e.get("region") and e["region"] not in REGIONS:
            errs.append(f"{tag}: region 은 부산 또는 경남 18개 시군 이름(«경남» 같은 넓은 이름은 안 됨)")
        s, en = str(e.get("start") or ""), str(e.get("end") or "")
        if not (ISO.match(s) and ISO.match(en)):
            errs.append(f"{tag}: start·end 는 YYYY-MM-DD")
        elif s > en:
            errs.append(f"{tag}: start 가 end 보다 뒤")
        elif en < today:
            errs.append(f"{tag}: 이미 끝난 행사 — hold 로")
        for k in ("image", "url"):
            if e.get(k) and not str(e[k]).startswith("http"):
                errs.append(f"{tag}: event.{k} 는 http 로 시작")
    return errs


def run_pipeline(curated_path, today):
    """add_curated → publish_verified --curated. 두 도구의 출력 끝부분을 돌려준다"""
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    to = (date.fromisoformat(today) + timedelta(days=60)).isoformat()
    out = []
    for cmd in ([sys.executable, "tools/add_curated.py", curated_path],
                [sys.executable, "tools/publish_verified.py", today, to, "--curated", curated_path]):
        p = subprocess.run(cmd, cwd=HERE, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=1800)
        out.append((p.stdout or "")[-1500:] + (p.stderr or "")[-500:])
    return out


def outcome(store, url, start, today) -> dict:
    """공개 뒤 DB 에서 결과를 읽는다: {status, result}"""
    ev = store.published_by_url(url)
    if ev:
        return {"status": "done", "result": {"event_id": ev["id"], "title": ev["title"]}}
    raw = store.raw_by_url(url)
    if not raw:
        return {"status": "held", "result": {"reason": "수집분으로 넣지 못함 — 원본 링크가 열리지 않았거나 같은 행사가 이미 수집돼 있음(도구 출력 확인)"}}
    c = raw.get("content") or {}
    hold = c.get("publish_hold") or {}
    if raw["status"] == "DUPLICATE":
        return {"status": "done", "result": {"raw_id": raw["id"], "already": True, "reason": "이미 공개된 같은 행사가 있어 따로 올리지 않음"}}
    if hold.get("reason"):
        txt = POSTER_HOLD_TEXT.get(hold["reason"], hold["reason"]) + (f" ({hold['detail']})" if hold.get("detail") else "")
        return {"status": "held", "result": {"raw_id": raw["id"], "reason": f"검증에서 멈춤: {txt}"}}
    if start > (date.fromisoformat(today) + timedelta(days=60)).isoformat():
        return {"status": "done", "result": {"raw_id": raw["id"], "reason": "60일 뒤 행사 — 수집분으로 넣었고 때가 되면 정기 실행이 공개"}}
    return {"status": "held", "result": {"raw_id": raw["id"], "reason": f"검증에서 공개되지 않음(수집분 상태 {raw['status']}) — 공개 판단 «자동 공개 대기»에서 이유 확인"}}


def save(store, decisions, today=None, pipeline=run_pipeline):
    today = today or today_kst()
    errs = validate(decisions, today)
    reqs = {}
    for d in decisions if isinstance(decisions, list) else []:
        r = store.get(d.get("id"))
        if not r:
            errs.append(f"{d.get('id')}: 요청이 없음")
        elif r["status"] != "running":
            errs.append(f"{d.get('id')}: running 이 아님({r['status']}) — --pending 으로 집은 요청만 저장")
        else:
            reqs[d["id"]] = r
    if errs:
        return {"ok": False, "errors": errs}
    now = now_utc().isoformat()
    pubs = [d for d in decisions if d["decision"] == "publish"]
    done = {"publish": 0, "held": 0}
    log = {"at": now, "decisions": decisions, "pipeline": None, "results": {}}
    if pubs:
        entries = []
        for d in pubs:
            e = dict(d["event"]); e["url"] = e.get("url") or reqs[d["id"]]["url"]
            e["evidence"] = f"{e['evidence']} · 운영자 주소 요청 {d['id'][:8]}"
            entries.append(e)
        os.makedirs(CURATED_DIR, exist_ok=True)
        path = os.path.join(CURATED_DIR, f"url_requests_{datetime.now(KST).strftime('%Y-%m-%d_%H%M%S')}.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(entries, f, ensure_ascii=False, indent=1)
        log["pipeline"] = pipeline(path, today)
    for d in decisions:
        rid = d["id"]
        if d["decision"] == "hold":
            res = {"status": "held", "result": {"reason": d["reason"]}}
        else:
            e = d["event"]
            res = outcome(store, e.get("url") or reqs[rid]["url"], e["start"], today)
            res["result"]["title"] = res["result"].get("title") or e["title"]
            res["result"]["claude_reason"] = d["reason"]
            ev_id = res["result"].get("event_id")
            if ev_id and not res["result"].get("already"):
                if reqs[rid].get("report_id"):
                    store.close_report(reqs[rid]["report_id"], ev_id, e["title"])
                if reqs[rid].get("tip_credit"):
                    store.set_credit(ev_id, reqs[rid]["tip_credit"])
        store.set(rid, "running", {"status": res["status"], "finished_at": now, "result": res["result"]})
        log["results"][rid] = res
        done["publish" if res["status"] == "done" else "held"] += 1
    os.makedirs(LOG_DIR, exist_ok=True)
    with open(os.path.join(LOG_DIR, f"saved_{datetime.now(KST).strftime('%Y%m%d_%H%M%S')}.json"), "w", encoding="utf-8") as f:
        json.dump(log, f, ensure_ascii=False, indent=1)
    return {"ok": True, **done, "results": log["results"]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pending", action="store_true")
    ap.add_argument("--limit", type=int, default=LIMIT)
    ap.add_argument("--save", action="store_true")
    ap.add_argument("--file")
    ap.add_argument("--fail")
    ap.add_argument("--reason", default="")
    a = ap.parse_args()
    store = make_store()
    if a.pending:
        out = pending(store, a.limit)
        print(json.dumps(out, ensure_ascii=False))
        print(f"주소 요청: 처리할 것 {len(out['items'])}건 · 바로 닫음 {len(out['auto'])}건")
    elif a.save:
        decisions = json.load(open(a.file, encoding="utf-8"))
        out = save(store, decisions)
        print(json.dumps(out, ensure_ascii=False))
        print("❌ 검사 실패: " + " / ".join(out["errors"]) if not out["ok"] else f"주소 요청 저장: 공개·닫음 {out['publish']} · 보류 {out['held']}")
    elif a.fail:
        ok = store.set(a.fail, "running", {"status": "failed", "finished_at": now_utc().isoformat(), "error": a.reason[:500] or "이유 없음"})
        print(json.dumps({"ok": ok}))
        print("주소 요청 실패로 닫음" if ok else "닫지 못함(running 이 아님)")
    else:
        ap.print_help()


if __name__ == "__main__":
    main()
