"""운영자가 대기함 글에 남긴 코멘트 모아 보기 (specs/019 A7).

관리자 › 대기함의 «자세히 · 코멘트» 창에서 쓴 글은 raw_posts.content.admin_notes 에 쌓인다
(줄마다 {at, by, text, bucket, reason} — bucket·reason 은 코멘트를 쓴 때의 갈래와 분류 이유).
분류 규칙(tools/triage_review.py)이나 공개 검증(tools/publish_verified.py)을 손보기 전에 이 목록을 읽는다.
이 도구는 DB 를 읽기만 한다. 코멘트 칸(admin_notes)을 통째로 고쳐 쓰지 않는 것은 운영자 화면·다른 세션이 같은 칸을 고쳐 쓰다
서로 지우는 일을 막기 위해서다.

처리됨 기록 (운영자 2026-12-07 «메모에는 네가 처리했으면 처리됨이라는 기록을 남기는게 좋겠어»)
  코멘트를 처리한 세션은 admin_notes 끝에 한 줄을 덧붙인다(통째로 쓰지 말고 SQL 의 jsonb 이어 붙이기로):
  {at, by: "세션: <세션 이름>", text: "[처리] 처리됨 <날짜> — <한 일>"} 그다음 --mark-read 로 읽음 표시.
  인스타 업로드 대기열(insta_queue.note)의 운영자 메모도 같다: 메모 뒤에 « → [처리됨 <날짜>] <한 일>»을 붙인다.

읽음 표시 (운영자 2026-11-28 «이전에 읽었던 내용 이후로 읽을 수 있도록 읽은건들을 표시해»)
  처리한 운영자 코멘트는 review/notes_read.json 에 «글 id|코멘트 시각»으로 적어 둔다.
  --unread 는 아직 읽음 표시가 없는 운영자 코멘트가 달린 글만 보여 준다. 세션이 남긴 처리 기록
  ([처리]·[조치]·[검토] 로 시작하거나 by 가 «세션:» 인 줄)은 운영자 코멘트로 세지 않는다.

사용 (collector 폴더에서)
  python tools/review_notes.py                 코멘트가 있는 글을 최근 코멘트 순으로 출력
  python tools/review_notes.py --unread        읽음 표시가 없는 운영자 코멘트만(처리할 것)
  python tools/review_notes.py --mark-read <글id> [...]   그 글들의 지금 운영자 코멘트를 읽음으로 표시
  python tools/review_notes.py --mark-read --all-shown     --unread 에 나오는 것을 모두 읽음으로 표시
  python tools/review_notes.py --json <파일>    같은 내용을 JSON 으로 저장
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")

PAGE = 1000
READ_PATH = os.path.join(HERE, "review", "notes_read.json")
SESSION_MARKS = ("[처리]", "[조치]", "[검토]")


def is_session_note(n):
    """세션이 남긴 처리 기록인가(운영자 코멘트가 아니다)"""
    return (n.get("by") or "").startswith("세션") or (n.get("text") or "").lstrip().startswith(SESSION_MARKS)


def note_key(post_id, n):
    return f"{post_id}|{n.get('at') or ''}"


def load_read(path=READ_PATH):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {"read": {}}


def save_read(doc, path=READ_PATH):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)


def unread(items, read):
    """읽음 표시가 없는 운영자 코멘트가 있는 글만, 그 코멘트에 unread=True 를 붙여 돌려준다"""
    out = []
    for it in items:
        notes = [dict(n, unread=not is_session_note(n) and note_key(it["id"], n) not in read) for n in it["notes"]]
        if any(n["unread"] for n in notes):
            out.append(dict(it, notes=notes))
    return out


def mark_read(items, ids, read, now, by="세션"):
    """ids 글들의 운영자 코멘트를 읽음으로. 새로 표시한 수를 돌려준다"""
    n_new = 0
    for it in items:
        if it["id"] not in ids:
            continue
        for n in it["notes"]:
            k = note_key(it["id"], n)
            if not is_session_note(n) and k not in read:
                read[k] = {"read_at": now, "by": by, "title": it["title"][:40], "text": n["text"][:80]}
                n_new += 1
    return n_new


def collect(rows):
    """raw_posts 줄들 → 코멘트가 있는 글 목록(최근 코멘트가 위). 테스트에서 바로 부른다"""
    out = []
    for r in rows:
        c = r.get("content") or {}
        notes = [n for n in (c.get("admin_notes") or []) if isinstance(n, dict) and (n.get("text") or "").strip()]
        if not notes:
            continue
        a = c.get("ai_suggestion") or {}
        out.append({
            "id": r["id"], "status": r.get("status"), "source": r.get("source"), "source_url": r.get("source_url"),
            "title": c.get("title") or "", "account": a.get("account") or "", "role": a.get("role") or "",
            "bucket": c.get("review_bucket") or "", "reason": c.get("review_reason") or "",
            "notes": [{"at": n.get("at") or "", "text": n["text"].strip(), "bucket": n.get("bucket") or "", "reason": n.get("reason") or "",
                       **({"by": n["by"]} if n.get("by") else {})}
                      for n in notes],
        })
    out.sort(key=lambda x: max(n["at"] for n in x["notes"]), reverse=True)
    return out


def read_rows(sb):
    rows, start = [], 0
    while True:
        page = (sb.table("raw_posts").select("id,status,source,source_url,content")
                .not_.is_("content->admin_notes", "null").order("id").range(start, start + PAGE - 1).execute().data or [])
        rows += page
        if len(page) < PAGE:
            return rows
        start += PAGE


def main(argv):
    from database import Database
    items = collect(read_rows(Database().supabase))
    doc = load_read()
    if "--mark-read" in argv:
        from datetime import datetime, timedelta, timezone
        now = datetime.now(timezone(timedelta(hours=9))).isoformat(timespec="minutes")
        ids = set(a for a in argv[argv.index("--mark-read") + 1:] if not a.startswith("--"))
        if "--all-shown" in argv:
            ids = {it["id"] for it in unread(items, doc["read"])}
        if not ids:
            print("❌ 읽음으로 표시할 글 id 가 없음 (--mark-read <글id> 또는 --all-shown)")
            return 1
        n = mark_read(items, ids, doc["read"], now, by=os.environ.get("REVIEW_NOTES_BY", "세션"))
        save_read(doc)
        left = len(unread(items, doc["read"]))
        print(f"✅ 읽음 표시 {n}개 (글 {len(ids)}건) → 아직 안 읽은 운영자 코멘트가 있는 글 {left}건")
        return 0
    if "--unread" in argv:
        items = unread(items, doc["read"])
    if "--json" in argv:
        path = argv[argv.index("--json") + 1]
        with open(path, "w", encoding="utf-8") as f:
            json.dump(items, f, ensure_ascii=False, indent=1)
    for it in items:
        who = f"@{it['account']}({it['role']})" if it["account"] else it["source"]
        print(f"■ {it['title'][:50]} | {who} | 지금: {it['status']} {it['bucket']} {it['reason']}")
        for n in it["notes"]:
            mark = "🆕 " if n.get("unread") else ""
            print(f"   - {mark}{n['at'][:16]} [{n['bucket']} {n['reason']}] {n['text']}")
    if "--unread" in argv:
        print(f"아직 안 읽은 운영자 코멘트가 있는 글 {len(items)}건, 🆕 {sum(1 for i in items for n in i['notes'] if n.get('unread'))}개"
              f" — 처리한 뒤 --mark-read <글id> 로 읽음 표시")
    else:
        print(f"코멘트가 있는 글 {len(items)}건, 코멘트 {sum(len(i['notes']) for i in items)}개")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
