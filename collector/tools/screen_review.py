"""Claude 판별: 새로 수집한 대기함 글을 Claude 회차가 한 번 더 읽고 나서 대기열(공개 후보·동의 필요·사람 판단)에 넣는다.

운영자 2026-12-04 «자동 py로만 수집하면 안되고 … 수집 판별 단계에서 키워드만 가지고 하면 안되고 네가(클로드앱)이 한번 더 해서
대기열(사람판단)으로 넣어야지». 수집 스크립트가 넣은 새 글은 대기함 정리(triage_review.py)가 «판별 대기»(review_bucket=screen)에
둔다. 관리자 대기함에는 보이지 않는다. 이 도구가 판별할 글을 내주고, Claude 가 본문·포스터를 읽어 정한 결과를 저장한다.
판단은 이 PC 의 Claude 예약작업(피카 1회차·2회차)이 한다. 지시문: collector/prompts/screen_review.md

결정 (글마다 하나)
  event      행사다 → 제목·날짜·장소·지역·갈래를 바로잡아(넣은 것만) 대기함 정리 규칙으로 무더기를 단다
             (작가·단체 → 동의 필요, 기관 + 날짜·장소 → 공개 후보, 그 밖 → 사람 판단). 끝났거나 이미 공개된 행사면 만료·중복.
             제보 계정 글이면 performer(공연·전시를 하는 쪽 @계정)·performer_role(group·artist·official)을 넣는다:
             작가·단체면 동의 필요(허락 DM 은 그 계정에), 2026-12-06 운영자 «사람판단도 1차적으로 선별이 되서 올라와야지»
  reject     다루지 않는 글 → REJECTED(code: not_event·out_of_region·ended·no_poster·no_date_venue·other)
  duplicate  이미 공개된 행사(dup_of: events.id) → DUPLICATE

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8. 첫 줄 JSON, 마지막 줄 한 줄 요약)
  python tools/screen_review.py --pending [--limit 30]
      판별 대기 글을 오래된 것부터 내준다: {"run": "<실행 id>", "today", "total", "items": [...]}. 항목마다 포스터를
      .cache/auto_judge/<id>.jpg 로 받아 poster_file 로 준다. checks = 끝남·날짜 있음·중복 후보(같은 시작일 비슷한 제목)·포스터
  python tools/screen_review.py --save <실행 id> --file <결정 JSON>
      [{id, decision, reason, code?, dup_of?, title?, date_start?, date_end?, venue?, region?, category?, evidence?,
        performer?, performer_role?}] 를
      엄격히 검사하고(틀리면 하나도 저장 안 함) 글마다 최신 행을 다시 읽어 반영한다. 기록 logs/screen/applied_<시각>.json
  python tools/screen_review.py --pending --part 2/4
      판별 대기를 글 id 로 네 몫으로 나눈 것 중 두 번째만 내준다(여러 에이전트가 겹치지 않게 나눠 판별)
  python tools/screen_review.py --requeue [--apply]
      판별 전에 들어와 이미 무더기(공개 후보·동의 필요·사람 판단)에 있는 글을 «판별 대기»로 되돌린다(운영자 12/4 «지금 다시 판별»).
      빼는 것: 공개 승인된 글, 운영자가 손으로 옮긴 글, 허락 DM 을 보낸 글(consent_ask), 이미 판별한 글.
      --apply 없으면 수만 센다. 되돌리기 목록 logs/screen/requeue_<시각>.json (--undo 로 되돌림)
  python tools/screen_review.py --find "<행사 이름 일부>"
      공개 행사(events)에서 이름이 겹치는 것을 찾는다(날짜 상관없이, 최대 10건): 중복 확인용
  python tools/screen_review.py --undo <기록 파일>
      그 저장으로 바뀐 줄을 이전 상태·content 로 되돌린다(그사이 다른 쪽이 바꾼 줄은 건너뜀)
"""
import argparse
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.append(os.path.join(HERE, "tools"))
import triage_review as tr  # noqa: E402
import auto_judge as aj  # noqa: E402

KST = timezone(timedelta(hours=9))
ISO = re.compile(r"^20\d\d-\d\d-\d\d$")
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
LOG_DIR = os.path.join(HERE, "logs", "screen")
LIMIT = 30
BY = "claude:screen"
BUCKET = "screen"
DECISIONS = ("event", "reject", "duplicate")
CODES = ("not_event", "out_of_region", "ended", "no_poster", "no_date_venue", "other")
KEYS = {"id", "decision", "reason", "code", "dup_of", "title", "date_start", "date_end", "venue", "region", "category", "evidence",
        "performer", "performer_role"}
HANDLE = re.compile(r"^@[A-Za-z0-9._]{1,30}$")
PERFORMER_ROLES = ("group", "artist", "official")
CATEGORIES = ("공연", "전시", "축제", "행사", "체험")
PREFIX = "Claude 판별: "


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def today_kst() -> str:
    return datetime.now(KST).date().isoformat()


class Store(tr.Store):
    """대기함 정리의 Store(review_rows·events·standing_accounts·get·update) + 안내 그림 지문"""

    def placeholder_shas(self):
        return {r["sha256"] for r in self._all(self.sb.table("placeholder_images").select("sha256").order("sha256"))}

    def review_rows(self):
        return self._all(self.sb.table("raw_posts").select("id,status,source,source_url,content,image_urls,collected_at")
                         .eq("status", "REVIEW").order("id"))


def make_store():
    os.chdir(HERE)
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    from database import Database
    return Store(Database())


def targets(rows, part=None):
    out = [r for r in rows if (r.get("content") or {}).get("review_bucket") == BUCKET]
    if part:
        k, n = part
        out = [r for r in out if int(r["id"].replace("-", "")[-6:], 16) % n == k - 1]
    out.sort(key=lambda r: r.get("collected_at") or "")
    return out


def requeue_targets(rows):
    out = []
    for r in rows:
        c = r.get("content") or {}
        if c.get("review_bucket") not in ("candidate", "consent", "human") or c.get("screen"):
            continue
        if aj.waiting(c) or c.get("publish_approved_at") or c.get("consent_ask") or c.get("review_moved_by")                 or str(c.get("review_reason") or "").startswith("admin_"):
            continue
        out.append(r)
    return out


def cmd_requeue(store, apply=False):
    rows = requeue_targets(store.review_rows())
    by = {}
    for r in rows:
        b = r["content"]["review_bucket"]
        by[b] = by.get(b, 0) + 1
    desc = " · ".join(f"{k} {v}" for k, v in sorted(by.items()))
    if not apply:
        return True, f"판별 대기로 되돌릴 글 {len(rows)}건({desc}) — --apply 로 적용"
    now = now_iso()
    run = "requeue_" + datetime.now(KST).strftime("%Y%m%d_%H%M%S")
    log = []
    for r in rows:
        c = json.loads(json.dumps(r["content"]))
        c["screen_requeue"] = {"from": c.get("review_bucket"), "reason": c.get("review_reason"), "at": now, "run": run}
        c["review_bucket"], c["review_reason"] = BUCKET, "requeued_for_screen"
        if store.update(r["id"], "REVIEW", "REVIEW", c):
            log.append({"id": r["id"], "before_status": "REVIEW", "before_content": r["content"], "after_status": "REVIEW"})
    os.makedirs(LOG_DIR, exist_ok=True)
    path = os.path.join(LOG_DIR, f"{run}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"run": run, "at": now, "applied": log}, f, ensure_ascii=False, indent=1)
    return True, f"✅ 판별 대기로 되돌림 {len(log)}건({desc}) · 되돌리기 목록 {path}"


def cmd_pending(store, limit=LIMIT, fetch=aj.fetch_poster, part=None):
    rows = targets(store.review_rows(), part)
    pick = rows[:limit]
    events = store.events()
    placeholders = store.placeholder_shas() if hasattr(store, "placeholder_shas") else set()
    items = []
    for r in pick:
        it = aj.item_of(r, events, placeholders, fetch)
        for k in ("bucket", "previous_auto_judge", "review_note"):
            it.pop(k, None)
        it["source"] = r.get("source")
        items.append(it)
    run = datetime.now(KST).strftime("%Y%m%d_%H%M%S")
    out = {"run": run, "today": today_kst(), "total": len(rows), "items": items}
    return out, f"판별 대기 {len(rows)}건 중 {len(items)}건을 내줌(실행 {run})" if items else "판별 대기 없음"


def validate(decisions):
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
            errs.append(f"{tag} id 중복")
        seen.add(d.get("id"))
        dec = d.get("decision")
        if dec not in DECISIONS:
            errs.append(f"{tag} decision 은 event·reject·duplicate 중 하나")
        if not str(d.get("reason") or "").strip():
            errs.append(f"{tag} reason 이 비었음")
        if dec == "reject" and d.get("code") not in CODES:
            errs.append(f"{tag} reject 에는 code({'·'.join(CODES)})")
        if dec == "duplicate" and not UUID.match(str(d.get("dup_of") or "")):
            errs.append(f"{tag} duplicate 에는 dup_of(공개 행사 events.id)")
        if dec != "event" and any(d.get(k) for k in ("title", "date_start", "date_end", "venue", "region", "category")):
            errs.append(f"{tag} 칸 고치기(title·date·venue·region·category)는 event 일 때만")
        for k in ("date_start", "date_end"):
            if d.get(k) not in (None, "") and not ISO.match(str(d[k])):
                errs.append(f"{tag} {k} 는 YYYY-MM-DD")
        if bool(d.get("date_start")) != bool(d.get("date_end")):
            errs.append(f"{tag} date_start·date_end 는 함께 넣는다")
        if d.get("date_start") and d.get("date_end") and str(d["date_end"]) < str(d["date_start"]):
            errs.append(f"{tag} date_end 가 date_start 보다 앞")
        if (d.get("date_start") or d.get("venue")) and not str(d.get("evidence") or "").strip():
            errs.append(f"{tag} 날짜·장소를 넣으면 evidence(본문·포스터에서 읽은 근거 글)가 필요")
        if d.get("category") not in (None, "") and d["category"] not in CATEGORIES:
            errs.append(f"{tag} category 는 {'·'.join(CATEGORIES)} 중 하나")
        if d.get("performer") or d.get("performer_role"):
            if dec != "event":
                errs.append(f"{tag} performer 는 event 일 때만")
            if not HANDLE.match(str(d.get("performer") or "")):
                errs.append(f"{tag} performer 는 «@계정»(인스타 계정 하나)")
            if d.get("performer_role") not in PERFORMER_ROLES:
                errs.append(f"{tag} performer 에는 performer_role({'·'.join(PERFORMER_ROLES)})")
    return errs


def apply_one(d, cur, run, now, ctx):
    """(새 status, 새 content, 결과 이름) 또는 (None, None, 건너뛴 이유)"""
    if not cur or cur.get("status") != "REVIEW":
        return None, None, "이미 REVIEW 가 아님"
    c = json.loads(json.dumps(cur.get("content") or {}))
    if c.get("review_bucket") != BUCKET:
        return None, None, "판별 대기가 아님(그사이 옮겨짐)"
    reason = str(d["reason"]).strip()
    rec = {"decision": d["decision"], "reason": reason, "at": now, "by": BY, "run": run}
    if d.get("evidence"):
        rec["evidence"] = d["evidence"]
    if d["decision"] == "reject":
        rec["code"] = d["code"]
        c["screen"] = rec
        c["rejected_reason_code"] = d["code"]
        c["rejected_reason"] = PREFIX + reason
        c["rejected_comment"] = reason
        c["rejected_by"] = BY
        c["rejected_at"] = now
        c["rejected_from"] = {"status": "REVIEW", "bucket": BUCKET, "review_reason": c.get("review_reason")}
        c.pop("review_bucket", None)
        return "REJECTED", c, "reject"
    if d["decision"] == "duplicate":
        rec["dup_of"] = d["dup_of"]
        c["screen"] = rec
        c["dup_of"] = d["dup_of"]
        c["review_reason"] = "claude_duplicate"
        c["review_note"] = PREFIX + reason
        c.pop("review_bucket", None)
        return "DUPLICATE", c, "duplicate"
    # event: 넣은 칸만 고치고 고치기 전 값을 남긴다
    a = dict(c.get("ai_suggestion") or {})
    changed = {}
    if str(d.get("title") or "").strip() and d["title"].strip() != (c.get("title") or ""):
        changed["title"] = [c.get("title"), d["title"].strip()]
        c["title"] = d["title"].strip()
    for k in ("date_start", "date_end", "venue", "region", "category"):
        v = str(d.get(k) or "").strip()
        if v and v != (a.get(k) or ""):
            changed[k] = [a.get(k), v]
            a[k] = v
    if d.get("date_start"):
        a["date_parsed"] = True
    # 제보 계정 글의 공연·전시를 하는 쪽(2026-12-06): 소규모면 대기함 정리가 «동의 필요»로 보내고 허락 DM 은 이 계정에 간다
    if d.get("performer"):
        changed["performer"] = [a.get("performer"), d["performer"]]
        a["performer"], a["performer_role"] = d["performer"], d["performer_role"]
    c["ai_suggestion"] = a
    if changed:
        rec["changed"] = changed
    c["screen"] = rec
    c.pop("review_bucket", None)
    c.pop("review_bucket_at", None)
    row = {"id": cur["id"], "status": "REVIEW", "source_url": cur.get("source_url"), "content": c}
    t = tr.classify(row, ctx["today"], ctx["by_day"], ctx["standing"], ctx["extra"])
    c = tr.new_content(row, t, now)
    if t["status"] == "REVIEW" and t.get("bucket") in ("candidate", "consent", "human"):
        return "REVIEW", c, t["bucket"]
    if t["status"] in ("EXPIRED", "DUPLICATE", "REJECTED"):
        return t["status"], c, t["status"].lower()
    # 그 밖(이론상 없음): 사람이 보게 둔다
    c["review_bucket"], c["review_reason"] = "human", "screened_event"
    return "REVIEW", c, "human"


def cmd_save(store, run, decisions):
    errs = validate(decisions)
    if errs:
        return False, "❌ 검사 실패(하나도 저장 안 함): " + "; ".join(errs[:10])
    events = store.events()
    ctx = {"today": today_kst(), "by_day": tr.published_index(events), "extra": tr.published_extra(events),
           "standing": getattr(store, "standing_accounts", lambda: set())()}
    now = now_iso()
    log, counts = [], {}
    for d in decisions:
        cur = store.get(d["id"])
        status, content, result = apply_one(d, cur, run, now, ctx)
        if status is None:
            counts["skipped"] = counts.get("skipped", 0) + 1
            log.append({"id": d["id"], "result": "skipped", "note": result})
            continue
        if store.update(d["id"], "REVIEW", status, content):
            counts[result] = counts.get(result, 0) + 1
            log.append({"id": d["id"], "result": result, "title": (content or {}).get("title"),
                        "before_status": "REVIEW", "before_content": cur.get("content"), "after_status": status})
        else:
            counts["skipped"] = counts.get("skipped", 0) + 1
            log.append({"id": d["id"], "result": "skipped", "note": "쓰는 사이 상태가 바뀜"})
    for d in decisions:   # 판별에 쓴 포스터 사본은 지운다(원본은 저장소에 그대로)
        try:
            os.remove(os.path.join(aj.CACHE_DIR, f"{d['id']}.jpg"))
        except OSError:
            pass
    os.makedirs(LOG_DIR, exist_ok=True)
    path = os.path.join(LOG_DIR, f"applied_{datetime.now(KST).strftime('%Y%m%d_%H%M%S')}.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"run": run, "at": now, "decisions": decisions, "applied": log}, f, ensure_ascii=False, indent=1)
    remaining = len(targets(store.review_rows()))
    names = {"candidate": "공개 후보", "consent": "동의 필요", "human": "사람 판단", "reject": "반려", "duplicate": "중복",
             "expired": "만료(끝남)", "rejected": "반려(규칙)", "skipped": "건너뜀"}
    parts = " · ".join(f"{names.get(k, k)} {v}" for k, v in counts.items())
    try:
        shown = os.path.relpath(path, HERE).replace("\\", "/")
    except ValueError:
        shown = path
    return True, f"✅ Claude 판별 저장: {parts} · 남은 판별 대기 {remaining} · 기록 {shown}"


def cmd_find(store, words):
    from dedupe import loose
    q = loose(words or "")
    if len(q) < 2:
        return [], "찾을 말이 너무 짧음"
    hits = []
    for e in store.events():
        t = loose(e.get("title") or "")
        if t and (q in t or t in q):
            hits.append({"id": e["id"], "title": e.get("title"), "start": e.get("event_date_start"),
                         "end": e.get("event_date_end"), "venue": e.get("venue")})
    hits.sort(key=lambda h: h.get("start") or "", reverse=True)
    return hits[:10], f"공개 행사 {len(hits)}건이 «{words}»와 겹침"


def cmd_undo(store, log_path):
    data = json.load(open(log_path, encoding="utf-8"))
    done = skip = 0
    for e in data.get("applied", []):
        if "before_content" not in e:
            continue
        cur = store.get(e["id"])
        cc = (cur or {}).get("content") or {}
        mine = cur and cur.get("status") == e["after_status"] and (
            (cc.get("screen") or {}).get("run") == data["run"]
            or ((cc.get("screen_requeue") or {}).get("run") == data["run"] and cc.get("review_bucket") == BUCKET))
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
    g.add_argument("--undo")
    g.add_argument("--find")
    g.add_argument("--requeue", action="store_true")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--part", default="")
    ap.add_argument("--file")
    ap.add_argument("--limit", type=int, default=LIMIT)
    args = ap.parse_args()
    store = make_store()
    if args.pending:
        part = tuple(int(x) for x in args.part.split("/")) if args.part else None
        out, line = cmd_pending(store, args.limit, part=part)
        print(json.dumps(out, ensure_ascii=False))
        print(line)
        return
    if args.requeue:
        ok, line = cmd_requeue(store, args.apply)
        print(line)
        return
    if args.find:
        hits, line = cmd_find(store, args.find)
        print(json.dumps(hits, ensure_ascii=False))
        print(line)
        return
    if args.save:
        if not args.file:
            sys.exit("--save 에는 --file 이 필요")
        ok, line = cmd_save(store, args.save, json.load(open(args.file, encoding="utf-8")))
    else:
        ok, line = cmd_undo(store, args.undo)
    print(line)
    if not ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
