"""운영자 메모 전부 훑기 — 메모가 남는 모든 자리에서, 지난 훑기 이후(시간 기준) 새로 생긴 메모와 아직 처리 표시가 없는 메모를 한 번에 본다.

운영자 2026-12-15 «사람판단에 1개 남은거 왜 메모처리(포스터없음)가 안됐어?» → «메모가 있는 모든 곳의 메모를 확인해야지
(시간 기준으로 새로 추가된 메모를 모두 확인)». 회차는 시작할 때 한 번만 메모를 읽어서, 회차가 도는 동안 달린 메모
(12/15 2회차 17:21 시작 → 17:28 «포스터 없음»)는 다음 날까지 남았다. 그래서 회차 시작과 **마무리에 한 번 더** 이 도구를 부른다.

훑는 자리
  대기함 글 코멘트      raw_posts.content.admin_notes   (운영자 줄 중 읽음 표시 없는 것 — tools/review_notes.py 와 같은 기준)
  업로드 대기열 메모    insta_queue.note                («처리됨» 없는 것 — insta_queue.py notes 와 같은 기준)
  단체 메모             org_admin_notes.note            (지난 훑기 뒤 고친 것. «협약 신청 … 확인» 자동 기록은 뺀다)
  협약 신청 메모        partner_agreements.admin_note   (지난 훑기 뒤 처리·신청된 것)
  신고·제보 메모        reports.admin_note              (〃)
  리플렛 제출 메모      leaflet_submissions.admin_note  (〃)
  새 행사 주소 요청     event_url_requests              (status queued·held·failed)
«지난 훑기» 시각은 collector/logs/memo_sweep.json 에 둔다. 처음이면 7일 전부터 본다.

사용(collector 폴더, PYTHONIOENCODING=utf-8)
  python tools/memo_sweep.py                  처리할 메모 목록(JSON). since 는 지난 훑기 시각
  python tools/memo_sweep.py --since <ISO>    그 시각 뒤 것(예: 이번 회차 시작 시각 — 마무리에서 회차 중에 달린 메모만 보기)
  python tools/memo_sweep.py --mark           지금을 «지난 훑기» 시각으로 적는다(다 처리한 뒤)
메모 처리 표시는 자리마다 원래 방식대로: 대기함 코멘트 = admin_notes 끝에 «[처리] …» 줄 + review_notes.py --mark-read,
대기열 = insta_queue.py note-done. 뜻이 둘로 읽히는 메모는 처리하지 않고 그 자리에 «[검토] 확인 필요 — <무엇을 물을지>» 줄을
남긴다(운영자가 카드에서 바로 본다 — 12/15 «포스터 첨부할것»을 회차 보고에만 «확인 필요»로 적고 카드에는 아무것도 안 남겨 운영자가 몰랐다).
"""
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "tools"))
STATE = os.path.join(HERE, "logs", "memo_sweep.json")
KST = timezone(timedelta(hours=9))
AUTO_ORG = re.compile(r"협약 신청 \w+ 확인")


def now_kst():
    return datetime.now(KST)


def load_since(path=STATE):
    try:
        return json.load(open(path, encoding="utf-8")).get("last")
    except (OSError, ValueError):
        return None


def save_since(ts, path=STATE):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump({"last": ts}, open(path, "w", encoding="utf-8"), ensure_ascii=False)


def _iso(v):
    return str(v or "")


def _ts(v):
    """여러 모양의 시각 글(…Z · +00:00 · +09:00 · 날짜만) → 비교할 수 있는 UTC datetime. 못 읽으면 None"""
    s = str(v or "").strip().replace(" ", "T", 1)
    if not s:
        return None
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    s = re.sub(r"\.(\d{1,6})\d*(?=[+-]|$)", lambda m: "." + m.group(1).ljust(6, "0"), s)
    s = re.sub(r"([+-]\d\d)$", r"\1:00", s)
    try:
        d = datetime.fromisoformat(s)
    except ValueError:
        return None
    return (d if d.tzinfo else d.replace(tzinfo=KST)).astimezone(timezone.utc)


def _after(at, since):
    a, b = _ts(at), _ts(since)
    return bool(a and b and a > b)


def review_items(rows, read, since):
    """대기함 코멘트: 읽음 표시 없는 운영자 줄 전부(+ since 뒤 것은 new 표시)"""
    import review_notes as rn
    out = []
    for it in rn.unread(rn.collect(rows), read):
        for n in it["notes"]:
            if n.get("unread"):
                out.append({"where": "대기함 코멘트", "id": it["id"], "title": it["title"][:60], "at": n["at"],
                            "text": n["text"], "status": f"{it['status']} {it['bucket']}".strip(), "new": _after(n["at"], since)})
    return out


def queue_items(rows, since):
    return [{"where": "업로드 대기열", "id": r["id"], "title": (r.get("title") or "")[:60], "at": _iso(r.get("updated_at")),
             "text": r["note"], "status": f"{r.get('kind')}/{r.get('status')}", "new": _after(r.get("updated_at"), since)}
            for r in rows if r.get("note") and "처리됨" not in r["note"]]


def since_items(where, rows, text_key, at_keys, since, skip=None):
    """since 뒤에 생기거나 고친 메모(시간 기준)"""
    out = []
    for r in rows:
        t = (r.get(text_key) or "").strip()
        stamps = [x for x in (_ts(r.get(k)) for k in at_keys) if x]
        at = max(stamps).isoformat() if stamps else ""
        if not t or (skip and skip.search(t)) or not _after(at, since):
            continue
        out.append({"where": where, "id": str(r.get("id") or r.get("org_id")), "title": (r.get("org_name") or r.get("title") or "")[:60],
                    "at": at, "text": t, "status": r.get("status") or "", "new": True})
    return out


def sweep(sb, since):
    import review_notes as rn
    raw = rn.read_rows(sb)
    items = review_items(raw, rn.load_read()["read"], since)
    q = (sb.table("insta_queue").select("id,status,kind,title,note,updated_at").neq("note", "")
         .order("updated_at", desc=True).limit(300).execute().data or [])
    items += queue_items(q, since)
    if since:
        items += since_items("단체 메모", sb.table("org_admin_notes").select("org_id,note,updated_at").gt("updated_at", since).execute().data or [],
                             "note", ["updated_at"], since, AUTO_ORG)
        for table, where, name in (("partner_agreements", "협약 신청 메모", "org_name"), ("reports", "신고·제보 메모", None),
                                   ("leaflet_submissions", "리플렛 제출 메모", None)):
            cols = "id,status,admin_note,created_at,handled_at" + (f",{name}" if name else "")
            rows = sb.table(table).select(cols).neq("admin_note", "").execute().data or []
            items += since_items(where, rows, "admin_note", ["created_at", "handled_at"], since)
    reqs = sb.table("event_url_requests").select("id,status,note,created_at").in_("status", ["queued", "held", "failed"]).execute().data or []
    items += [{"where": "새 행사 주소 요청", "id": r["id"], "title": "", "at": _iso(r.get("created_at")), "text": r.get("note") or "",
               "status": r["status"], "new": _after(r.get("created_at"), since)} for r in reqs]
    items.sort(key=lambda x: _ts(x["at"]) or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    return items


def main(argv):
    if "--mark" in argv:
        ts = now_kst().isoformat(timespec="seconds")
        save_since(ts)
        print(json.dumps({"ok": True, "last": ts}, ensure_ascii=False))
        return 0
    since = argv[argv.index("--since") + 1] if "--since" in argv else (load_since() or (now_kst() - timedelta(days=7)).isoformat(timespec="seconds"))
    from dotenv import load_dotenv
    load_dotenv(os.path.join(HERE, ".env.local"))
    from database import Database
    items = sweep(Database().supabase, since)
    by = {}
    for it in items:
        by[it["where"]] = by.get(it["where"], 0) + 1
    print(json.dumps({"since": since, "total": len(items), "new_since": sum(1 for i in items if i["new"]), "by_place": by, "items": items},
                     ensure_ascii=False, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
