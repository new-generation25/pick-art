"""공개 판단 «자동판단» 대기열 (specs/025). 판단은 이 PC 의 클로드 예약작업이 하고, 이 도구는 대상을 내주고 결과를 저장한다.

운영자 11/29 결정: 관리자 «공개 판단» 화면의 «자동판단» 버튼 → auto_judge_requests(queued) → 예약작업이 30분마다 확인.
판단 대상: 공개 후보·사람 판단(아직 승인하지 않은 것)은 공개·제외·보류, 동의 필요는 «제외»만(허락 없이 공개하지 않는다).
«공개»는 운영자의 «공개 승인»과 같은 키만 쓴다 — 실제 공개는 다음 정기 실행의 검증(publish_verified)이 한다.
지시문: collector/prompts/auto_judge.md

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8. 첫 줄 JSON, 마지막 줄 한 줄 요약)
  python tools/auto_judge.py --pending [--limit 40]
      2시간 넘게 running 인 요청은 failed(시간 초과)로 닫는다. queued 가장 오래된 요청을 running 으로 집고,
      {"request": {...}, "items": [...]} 를 찍는다(요청이 없으면 {"request": null}). 항목마다 포스터를
      .cache/auto_judge/<id>.jpg 로 내려받아 경로(poster_file)를 준다. checks = 만료·중복 후보·포스터·안내 그림 여부
  python tools/auto_judge.py --save <요청 id> --file <결정 JSON>
      [{id, decision: publish|reject|hold, reason, date_start?, date_end?, evidence?, official_url?}, ...] 를 엄격히 검사하고
      (틀리면 저장 안 함), 글마다 최신 행을 다시 읽어 반영한다. 기록 logs/auto_judge/applied_<시각>.json. 요청을 done 으로 닫는다
  python tools/auto_judge.py --fail <요청 id> --reason "..."
  python tools/auto_judge.py --undo <기록 파일>
      그 저장으로 바뀐 줄을 이전 상태·content 로 되돌린다(그사이 다른 쪽이 바꾼 줄은 건너뜀)
"""
import argparse
import hashlib
import io
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

KST = timezone(timedelta(hours=9))
ISO = re.compile(r"^20\d\d-\d\d-\d\d$")
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
CACHE_DIR = os.path.join(HERE, ".cache", "auto_judge")
LOG_DIR = os.path.join(HERE, "logs", "auto_judge")
PAGE = 1000
LIMIT = 40
STALE = timedelta(hours=2)
BY = "claude:auto_judge"
DECISIONS = ("publish", "reject", "hold")
KEYS = {"id", "decision", "reason", "date_start", "date_end", "evidence", "official_url"}
BUCKET_ORDER = {"candidate": 0, "human": 1, "consent": 2}
PREFIX = "Claude 자동판단: "


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def today_kst() -> str:
    return datetime.now(KST).date().isoformat()


def waiting(c: dict) -> bool:
    """운영자(또는 앞선 판단)가 승인해 다음 정기 실행을 기다리는 글(관리자 화면 approvalState 'waiting' 과 같다)"""
    if not c.get("publish_approved_at"):
        return False
    failed = c.get("publish_failed_at")
    return not (failed and str(failed) >= str(c["publish_approved_at"]))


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

    def open_requests(self):
        return self.sb.table("auto_judge_requests").select("*").in_("status", ["queued", "running"]).order("requested_at").execute().data or []

    def request(self, rid):
        d = self.sb.table("auto_judge_requests").select("*").eq("id", rid).execute().data
        return d[0] if d else None

    def set_request(self, rid, expect_status, fields) -> bool:
        d = self.sb.table("auto_judge_requests").update(fields).eq("id", rid).eq("status", expect_status).execute().data
        return bool(d)

    def review_rows(self):
        return self._all(self.sb.table("raw_posts").select("id,status,source,source_url,content,image_urls,collected_at").eq("status", "REVIEW").order("id"))

    def events(self):
        return self._all(self.sb.table("events").select("id,title,event_date_start,event_date_end,region,venue").order("id"))

    def placeholder_shas(self):
        return {r["sha256"] for r in self._all(self.sb.table("placeholder_images").select("sha256").order("sha256"))}

    def get(self, rid):
        d = self.sb.table("raw_posts").select("id,status,content").eq("id", rid).execute().data
        return d[0] if d else None

    def update(self, rid, expect_status, status, content) -> bool:
        d = self.sb.table("raw_posts").update({"status": status, "content": content}).eq("id", rid).eq("status", expect_status).execute().data
        return bool(d)


def make_store():
    os.chdir(HERE)
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    from database import Database
    return Store(Database())


# ---------- 대상 고르기 ----------

def targets(rows):
    """판단 대상: 공개 후보·사람 판단 중 승인 대기 아닌 것 + 동의 필요. 아직 자동판단을 받지 않은 것부터, 갈래 순, 오래된 것부터"""
    out = []
    for r in rows:
        c = r.get("content") or {}
        b = c.get("review_bucket")
        if b not in BUCKET_ORDER or waiting(c):
            continue
        out.append(r)
    out.sort(key=lambda r: (1 if (r.get("content") or {}).get("auto_judge") else 0,
                            BUCKET_ORDER[r["content"]["review_bucket"]], r.get("collected_at") or ""))
    return out


def dup_candidates(title, start, events, venue="", end=""):
    """중복 후보: ① 같은 시작일 + 비슷한 제목 ② 같은 장소(이름 앞 6글자)에서 기간이 겹치는 공개 행사(why=«같은 장소·기간»).
    ②는 2026-12-05부터: 같은 장소·같은 기간 글을 «사람 판단»으로 보내지 않고 판별이 견줘 중복·다른 행사를 정한다"""
    from dedupe import loose, similar
    if not ISO.match(start or ""):
        return []
    a = loose(title or "")
    pick = lambda e, why=None: {"id": e["id"], "title": e["title"], "start": e["event_date_start"], "end": e.get("event_date_end"),
                                "venue": e.get("venue"), **({"why": why} if why else {})}
    out = [pick(e) for e in events if e.get("event_date_start") == start and similar(a, loose(e.get("title") or ""))][:3]
    place = lambda v: re.sub(r"[^0-9a-zA-Z가-힣]", "", re.sub(r"\([^)]*\)|@\S+", "", v or "")).lower()[:6]
    pl, last = place(venue), (end if ISO.match(end or "") else start)
    if len(pl) >= 3:
        seen = {x["id"] for x in out}
        out += [pick(e, "같은 장소·기간") for e in events
                if e["id"] not in seen and place(e.get("venue")) == pl and e.get("event_date_start")
                and e["event_date_start"] <= last and (e.get("event_date_end") or e["event_date_start"]) >= start][:3]
    return out


def fetch_poster(rid, urls):
    """포스터를 .cache/auto_judge/<id>.jpg 로 받는다. (경로, sha256 of 원본 바이트) 또는 (None, None)"""
    import requests
    from PIL import Image
    os.makedirs(CACHE_DIR, exist_ok=True)
    for u in urls:
        if not u:
            continue
        try:
            resp = requests.get(u, timeout=20, headers={"User-Agent": "Mozilla/5.0"})
            if resp.status_code >= 400 or len(resp.content) < 1000:
                continue
            sha = hashlib.sha256(resp.content).hexdigest()
            img = Image.open(io.BytesIO(resp.content)).convert("RGB")
            img.thumbnail((1400, 1400))
            path = os.path.join(CACHE_DIR, f"{rid}.jpg")
            img.save(path, "JPEG", quality=88)
            return path, sha
        except Exception:
            continue
    return None, None


def item_of(r, events, placeholders, fetch=fetch_poster):
    c = r.get("content") or {}
    a = c.get("ai_suggestion") or {}
    start, end = a.get("date_start") or "", a.get("date_end") or ""
    poster_urls = list(r.get("image_urls") or []) + ([a["poster_url"]] if a.get("poster_url") else [])
    path, sha = fetch(r["id"], poster_urls) if poster_urls else (None, None)
    last = end if ISO.match(end or "") else start
    prev = c.get("auto_judge")
    # 운영자 코멘트(관리자 «자세히 · 코멘트»)를 먼저 읽고 판단한다(2026-11-29 운영자 «자동판단은 코멘트를 먼저 읽도록»).
    # 세션·자동판단이 남긴 처리 기록([처리]·[조치]·[검토], by «세션»·claude)은 빼고 운영자가 쓴 것만 시간 순으로
    notes = [n for n in (c.get("admin_notes") or []) if isinstance(n, dict) and (n.get("text") or "").strip()
             and not (n.get("by") or "").startswith(("세션", "claude"))
             and not (n.get("text") or "").lstrip().startswith(("[처리]", "[조치]", "[검토]"))]
    return {
        "operator_comments": [{"at": n.get("at"), "text": n["text"].strip()} for n in notes],
        "id": r["id"],
        "bucket": c.get("review_bucket"),
        "title": c.get("title") or "",
        "text": str(c.get("description") or "")[:1500],
        "source_url": r.get("source_url"),
        "ai_suggestion": {k: a.get(k) for k in ("date_start", "date_end", "region", "venue", "time", "price", "category", "account", "author", "role", "posted_at") if a.get(k)},
        "review_reason": c.get("review_reason"),
        "review_note": c.get("review_note"),
        "collected_at": r.get("collected_at"),
        "poster_file": path,
        "previous_auto_judge": {k: prev.get(k) for k in ("decision", "reason", "at")} if prev else None,
        "checks": {
            "ended": bool(ISO.match(last or "")) and last < today_kst(),
            "has_dates": bool(ISO.match(start or "")) and bool(ISO.match(end or "")),
            "dup_candidates": dup_candidates(c.get("title"), start, events, a.get("venue"), end),
            "has_poster": bool(path),
            "placeholder_poster": bool(sha and sha in placeholders),
        },
    }


def cmd_pending(store, limit=LIMIT, fetch=fetch_poster):
    opens = store.open_requests()
    now = datetime.now(timezone.utc)
    for q in opens:
        if q["status"] == "running" and q.get("started_at") and now - datetime.fromisoformat(q["started_at"].replace("Z", "+00:00")) > STALE:
            store.set_request(q["id"], "running", {"status": "failed", "finished_at": now_iso(), "error": "시간 초과(2시간 넘게 진행 중이었음)"})
            q["status"] = "failed"
    if any(q["status"] == "running" for q in opens):
        r = next(q for q in opens if q["status"] == "running")
        return {"request": None, "busy": r["id"]}, f"자동판단: 다른 판단이 진행 중(요청 {r['id'][:8]}, 시작 {r.get('started_at')})"
    queued = [q for q in opens if q["status"] == "queued"]
    if not queued:
        return {"request": None}, "자동판단: 요청 없음"
    req = queued[0]
    if not store.set_request(req["id"], "queued", {"status": "running", "started_at": now_iso()}):
        return {"request": None}, "자동판단: 요청을 집지 못함(다른 쪽이 먼저 집음)"
    all_t = targets(store.review_rows())
    pick = all_t[:limit]
    events = store.events()
    placeholders = store.placeholder_shas()
    items = [item_of(r, events, placeholders, fetch) for r in pick]
    req = {"id": req["id"], "requested_at": req.get("requested_at"), "requested_by": req.get("requested_by"),
           "total_targets": len(all_t), "this_run": len(items), "today": today_kst()}
    if not items:
        store.set_request(req["id"], "running", {"status": "done", "finished_at": now_iso(),
                                                 "summary": {"publish": 0, "reject": 0, "hold": 0, "skipped": 0, "remaining": 0}})
        return {"request": req, "items": []}, "자동판단: 판단할 글 없음(요청을 닫음)"
    by_b = {}
    for it in items:
        by_b[it["bucket"]] = by_b.get(it["bucket"], 0) + 1
    return {"request": req, "items": items}, f"자동판단: 요청 {req['id'][:8]} · 대상 {len(items)}건(전체 {len(all_t)}) " + " · ".join(f"{k} {v}" for k, v in by_b.items())


# ---------- 결정 검사·저장 ----------

def validate(decisions, today=None):
    today = today or today_kst()
    errs = []
    if not isinstance(decisions, list) or not decisions:
        return ["맨 위는 비어 있지 않은 배열이어야 함"]
    seen = set()
    for i, d in enumerate(decisions):
        tag = f"[{i}]"
        if not isinstance(d, dict):
            errs.append(f"{tag} 객체가 아님")
            continue
        extra = set(d) - KEYS
        if extra:
            errs.append(f"{tag} 모르는 키 {sorted(extra)}")
        if not UUID.match(str(d.get("id") or "")):
            errs.append(f"{tag} id 가 uuid 가 아님")
        elif d["id"] in seen:
            errs.append(f"{tag} id 중복 {d['id']}")
        seen.add(d.get("id"))
        if d.get("decision") not in DECISIONS:
            errs.append(f"{tag} decision 은 publish·reject·hold 중 하나")
        if not str(d.get("reason") or "").strip():
            errs.append(f"{tag} reason 이 비었음")
        for k in ("date_start", "date_end"):
            if d.get(k) not in (None, "") and not ISO.match(str(d[k])):
                errs.append(f"{tag} {k} 는 YYYY-MM-DD")
        if bool(d.get("date_start")) != bool(d.get("date_end")):
            errs.append(f"{tag} date_start·date_end 는 함께 넣는다")
        if d.get("date_start") and not str(d.get("evidence") or "").strip():
            errs.append(f"{tag} 날짜를 넣으면 evidence(근거 원문)가 필요")
        if d.get("date_start") and d.get("date_end") and str(d["date_end"]) < str(d["date_start"]):
            errs.append(f"{tag} date_end 가 date_start 보다 앞")
        if d.get("official_url") not in (None, "") and not str(d["official_url"]).startswith(("http://", "https://")):
            errs.append(f"{tag} official_url 은 http(s) 주소")
    return errs


def apply_one(d, cur, req_id, now):
    """한 글의 결정을 반영할 (status, content, 결과, 메모)를 돌려준다. 반영하지 않으면 status None"""
    if not cur or cur["status"] != "REVIEW":
        return None, None, "skipped", "이미 REVIEW 가 아님"
    c = dict(cur.get("content") or {})
    if waiting(c):
        return None, None, "skipped", "그사이 공개 승인됨"
    bucket = c.get("review_bucket")
    decision, reason, note = d["decision"], str(d["reason"]).strip(), ""
    a = dict(c.get("ai_suggestion") or {})
    start = d.get("date_start") or a.get("date_start") or ""
    end = d.get("date_end") or a.get("date_end") or ""
    if decision == "publish" and bucket == "consent":
        decision, note = "hold", "동의 필요 글은 허락 없이 공개하지 않음 — 공개 판단을 보류로 바꿈"
    elif decision == "publish" and not (ISO.match(start) and ISO.match(end)):
        decision, note = "hold", "공개하려면 시작일·끝나는 날이 필요 — 보류로 바꿈"
    elif decision == "publish" and not str(a.get("region") or "").strip():
        # 공개 단계(publish_verified)는 지역이 비면 «경남»으로 채운다 — 부산 행사가 경남으로 들어가지 않게 사람에게 넘긴다
        decision, note = "hold", "지역 칸이 비어 공개하면 «경남»으로 들어감 — 지역·장소를 넣은 뒤 승인 필요, 보류로 바꿈"
    elif decision == "publish" and end < today_kst():
        decision, note = "reject", "끝나는 날이 지남 — 제외로 바꿈"
    judge = {"decision": decision, "reason": reason, "at": now, "request_id": req_id, "by": "claude"}
    if note:
        judge["note"] = note
    for k in ("evidence", "official_url"):
        if d.get(k):
            judge[k] = d[k]
    c["auto_judge"] = judge
    if decision == "publish":
        c["publish_approved_at"] = now
        c["publish_approved_by"] = BY
        if d.get("date_start"):
            a["date_start"], a["date_end"] = d["date_start"], d["date_end"]
            c["ai_suggestion"] = a
            c["dates_set_by_claude"] = {"at": now, "start": d["date_start"], "end": d["date_end"], "evidence": d.get("evidence")}
        return "REVIEW", c, "publish", note
    if decision == "reject":
        c.pop("publish_approved_at", None)
        c.pop("publish_failed_at", None)
        c["rejected_reason"] = PREFIX + reason
        return "REJECTED", c, "reject", note
    return "REVIEW", c, "hold", note


def cmd_save(store, req_id, decisions):
    req = store.request(req_id)
    if not req:
        return False, f"❌ 요청 없음 {req_id}"
    if req["status"] != "running":
        return False, f"⚠️ 저장 안 함: 요청 상태가 {req['status']}(running 이 아님)"
    errs = validate(decisions)
    if errs:
        return False, "❌ 검사 실패: " + "; ".join(errs[:10])
    now = now_iso()
    log, counts = [], {"publish": 0, "reject": 0, "hold": 0, "skipped": 0}
    for d in decisions:
        cur = store.get(d["id"])
        status, content, result, note = apply_one(d, cur, req_id, now)
        if status is None:
            counts["skipped"] += 1
            log.append({"id": d["id"], "result": "skipped", "note": note})
            continue
        if store.update(d["id"], "REVIEW", status, content):
            counts[result] += 1
            log.append({"id": d["id"], "result": result, "note": note, "title": (cur.get("content") or {}).get("title"),
                        "before_status": "REVIEW", "before_content": cur.get("content"), "after_status": status})
        else:
            counts["skipped"] += 1
            log.append({"id": d["id"], "result": "skipped", "note": "쓰는 사이 상태가 바뀜"})
    for d in decisions:   # 판단에 쓴 포스터 사본은 지운다(원본은 저장소에 그대로)
        try:
            os.remove(os.path.join(CACHE_DIR, f"{d['id']}.jpg"))
        except OSError:
            pass
    remaining = len(targets(store.review_rows()))
    os.makedirs(LOG_DIR, exist_ok=True)
    path = os.path.join(LOG_DIR, f"applied_{datetime.now(KST).strftime('%Y%m%d_%H%M%S')}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"request_id": req_id, "at": now, "decisions": decisions, "applied": log}, f, ensure_ascii=False, indent=1)
    try:
        shown = os.path.relpath(path, HERE).replace("\\", "/")
    except ValueError:  # 다른 드라이브(테스트 임시 폴더)
        shown = path
    summary = {**counts, "remaining": remaining, "log": shown}
    store.set_request(req_id, "running", {"status": "done", "finished_at": now_iso(), "summary": summary})
    return True, f"✅ 자동판단 저장: 공개 승인 {counts['publish']} · 제외 {counts['reject']} · 보류 {counts['hold']} · 건너뜀 {counts['skipped']} · 남은 대상 {remaining} · 기록 {summary['log']}"


def cmd_fail(store, req_id, reason):
    ok = store.set_request(req_id, "running", {"status": "failed", "finished_at": now_iso(), "error": reason[:500]})
    return ok, ("✅ 실패로 닫음: " if ok else "⚠️ 닫지 못함(running 이 아님): ") + reason


def cmd_undo(store, log_path):
    data = json.load(open(log_path, encoding="utf-8"))
    done = skip = 0
    for e in data.get("applied", []):
        if "before_content" not in e:
            continue
        cur = store.get(e["id"])
        mine = cur and cur["status"] == e["after_status"] and ((cur.get("content") or {}).get("auto_judge") or {}).get("request_id") == data["request_id"]
        if mine and store.update(e["id"], e["after_status"], e["before_status"], e["before_content"]):
            done += 1
        else:
            skip += 1
    return True, f"✅ 되돌림 {done} · 건너뜀 {skip}(그사이 바뀐 줄)"


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--pending", action="store_true")
    g.add_argument("--save")
    g.add_argument("--fail")
    g.add_argument("--undo")
    ap.add_argument("--file")
    ap.add_argument("--reason", default="")
    ap.add_argument("--limit", type=int, default=LIMIT)
    args = ap.parse_args()
    store = make_store()
    if args.pending:
        out, line = cmd_pending(store, args.limit)
        print(json.dumps(out, ensure_ascii=False))
        print(line)
        return
    if args.save:
        if not args.file:
            sys.exit("--save 에는 --file 이 필요")
        ok, line = cmd_save(store, args.save, json.load(open(args.file, encoding="utf-8")))
    elif args.fail:
        ok, line = cmd_fail(store, args.fail, args.reason or "이유 없음")
    else:
        ok, line = cmd_undo(store, args.undo)
    print(line)
    if not ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
