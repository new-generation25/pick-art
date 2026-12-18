"""관리자 화면의 «지금 제작»·«예약 등록하기» 요청을 PC 에서 처리한다.

운영자 2026-12-16 «고를것에는 제작요청함 다음버튼으로 '지금제작'도 넣어서 누르면 클로드로 연결되게», «올라갈것은 예약 등록하기
버튼은 없어?» → «10분으로». 화면은 DB insta_now_requests 에 줄을 적기만 한다. 윈도 작업 스케줄러 «pick-art 지금 요청»이
10분마다 `check` 를 부르고, 기다리는 줄이 있을 때만 Claude(`claude -p --chrome`)를 띄워 처리한다. 줄이 없으면 DB 를 한 번
읽고 바로 끝난다(Claude 를 쓰지 않는다).

  kind=make      카드 만들기 — 그 행사 카드·캡션을 만들어 업로드 대기열 «올라갈 것»(승인함)에 넣는다(1회차 SKILL «웹 「카드」»와 같은 방법)
  kind=schedule  Business Suite 예약 — 그 대기열 줄을 예약 게시로 건다(docs/INSTA_DAILY.md 4-0)
  kind=memo      메모 바로 처리 — 그 카드(대기함 글 raw_post_id 또는 대기열 줄 queue_id)의 운영자 메모를 회차를 기다리지 않고 처리한다
                 (운영자 2026-12-18 «메모 옆에 '바로처리' 버튼 만들어». 1회차 SKILL «웹 「코멘트」» 기준과 같다)

사용(collector 폴더, PYTHONIOENCODING=utf-8)
  python tools/now_requests.py check            기다리는 줄이 있으면 running 으로 바꾸고 Claude 를 띄운다(--dry 면 띄우지 않고 지시문만 출력)
  python tools/now_requests.py list             최근 줄
  python tools/now_requests.py done <id> --result "<한 일>"
  python tools/now_requests.py fail <id> --result "<이유>"
Claude 실행 기록은 collector/logs/now_requests/<시각>.log
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
KST = timezone(timedelta(hours=9))
LOGDIR = os.path.join(HERE, "logs", "now_requests")
STALE_MIN = 90          # running 으로 이만큼 지나면 멈춘 것으로 보고 failed
SEND_UNTIL_HOUR = 21    # 예약 등록도 인스타·페북 화면을 만지므로 21시 뒤에는 다음 날 10시 회차로 넘긴다
ALLOWED_TOOLS = [
    "Bash(python:*)", "Bash(PYTHONIOENCODING=utf-8 python:*)", "Bash(cd:*)", "Bash(ls:*)",
    "Read", "Glob", "Grep", "Write", "Edit",
    "mcp__claude-in-chrome",
]


def db():
    from dotenv import load_dotenv
    load_dotenv(os.path.join(HERE, ".env.local"))
    from database import Database
    return Database().supabase


def out(x):
    print(json.dumps(x, ensure_ascii=False, default=str))


def build_prompt(rows):
    """기다리는 줄 → Claude 에게 줄 지시문(한 번에 모아서). 순수 함수 — 테스트한다."""
    make = [r for r in rows if r["kind"] == "make"]
    sched = [r for r in rows if r["kind"] == "schedule"]
    memo = [r for r in rows if r["kind"] == "memo"]
    lines = [
        "피카(pick-art) 관리자 화면에서 운영자가 «지금» 해 달라고 누른 일이다. 한국어로 일하고, 끝나면 짧게 보고한다.",
        "작업 폴더 F:\\projects\\pick-art\\collector (명령은 여기서 PYTHONIOENCODING=utf-8 python tools/...).",
        "요청 줄마다 끝나면 반드시 `python tools/now_requests.py done <요청 id> --result \"<한 일 한 줄>\"`,"
        " 못 하면 `python tools/now_requests.py fail <요청 id> --result \"<이유>\"` 를 부른다(관리자 화면에 그대로 보인다).",
        "push·배포·설정 변경·DM·댓글·팔로우는 하지 않는다. 비밀값을 출력하지 않는다.",
        "",
    ]
    if make:
        lines += [
            "## 카드 만들기 (kind=make)",
            "C:\\Users\\user4\\.claude\\scheduled-tasks\\pick-art-insta-daily\\SKILL.md 의 «웹 「카드」 — 맡길 글» 절을 읽고 그 방법대로,"
            " 아래 행사만 카드·캡션을 만들어(make_insta_cards.py) 업로드 대기열에 넣는다(insta_queue.py push)."
            " 운영자가 제작을 요청한 행사라 승인한 것으로 넣는다(«올라갈 것»). 먼저 `insta_state.py can-post <event_id>` 가 ok 인지 본다 — 아니면 fail."
            " 이 경로는 운영자가 카드를 보기 전에 승인되므로 facts 에 `pica_note`(피카가 본 이유) 초안을 새로 쓰지 않는다 — 키를 넣지 않으면"
            " 사이트에 이미 승인된 값만 쓰인다(2026-12-17 운영자 «AI 초안 쓰고 내가 승인하는 방식으로 해», 승인 전 초안은 나가지 않게).",
        ]
        for r in make:
            lines.append(f"- 요청 {r['id']} · 행사 {r.get('event_id') or '?'} · 대기함 글 {r.get('raw_post_id') or '?'} · {r.get('title') or ''}")
        lines.append("")
    if sched:
        lines += [
            "## Business Suite 예약 등록 (kind=schedule)",
            "F:\\projects\\pick-art\\docs\\INSTA_DAILY.md 의 «4-0. 올릴 시각을 정한 카드 — Meta Business Suite 예약 게시» 절대로,"
            " 아래 대기열 줄만 예약을 건다. 줄마다 `insta_queue.py prepare <대기열 id>` 로 시작하고, `mode` 가 schedule 이 아니면(시각이 20분 안·지남·승인 안 됨) 예약하지 말고 fail 에 그 이유를 적는다."
            " 브라우저는 Claude in Chrome 의 pica 브라우저(deviceId 03e1d81e-a112-4388-8679-3b38082b7a95)만 쓰고, 새 탭에서 일한 뒤 연 탭만 닫는다."
            " «예약» 단추는 실제 클릭으로 누르고 예약됨 안내를 확인한 뒤 `insta_queue.py mark <대기열 id> --scheduled` 를 적는다."
            " 「작업이 차단됨」·로그인 화면이 나오면 멈추고 fail.",
        ]
        for r in sched:
            lines.append(f"- 요청 {r['id']} · 대기열 {r.get('queue_id') or '?'} · {r.get('title') or ''}")
        lines.append("")
    if memo:
        lines += [
            "## 메모 바로 처리 (kind=memo)",
            "운영자가 카드 메모 옆 «바로 처리»를 눌렀다 — 다음 회차를 기다리지 않고 그 카드의 메모만 지금 처리한다."
            " C:\\Users\\user4\\.claude\\scheduled-tasks\\pick-art-insta-daily\\SKILL.md 의 «웹 「코멘트」 — 맡길 글» 절과 «웹 공통 규칙»을 읽고 그 기준대로 한다"
            " (메모 뜻대로 값 고침·공개·내림·카드 다시 만들기 등. 뜻이 둘로 읽히면 고치지 말고 그 자리에 «[검토] 확인 필요 — …»를 남기고 fail 에 이유).",
            " - 대기함 글(raw_post_id)이면 raw_posts.content.admin_notes 의 아직 처리 안 된 메모를 처리하고, 끝나면 admin_notes 에 «[처리] 처리됨 <날짜> — <한 일>» 메모를 남긴 뒤(review_notes.py 머리말 방식) `python tools/review_notes.py --mark-read <글 id>`.",
            " - 대기열 줄(queue_id)이면 insta_queue.note 를 처리하고, 끝나면 `python tools/insta_queue.py note-done <줄 id> \"<한 일>\"`.",
            " 인스타 글·포스터를 봐야 하면 `ig_slides.py` 를 먼저 쓰고, 브라우저가 꼭 필요하면 Claude in Chrome 의 pica 브라우저(deviceId 03e1d81e-a112-4388-8679-3b38082b7a95)에서 읽기만 한다."
            " 게시·예약은 이 요청에서 하지 않는다(카드를 다시 만들었으면 대기열에 넣는 데까지).",
        ]
        for r in memo:
            target = f"대기함 글 {r['raw_post_id']}" if r.get("raw_post_id") else f"대기열 {r.get('queue_id') or '?'}"
            lines.append(f"- 요청 {r['id']} · {target} · 행사 {r.get('event_id') or '?'} · {r.get('title') or ''}")
        lines.append("")
    return "\n".join(lines)


def cmd_check(a):
    sb = db()
    now = datetime.now(timezone.utc)
    # 멈춘 줄 정리
    running = sb.table("insta_now_requests").select("id,started_at").eq("status", "running").execute().data or []
    alive = []
    for r in running:
        st = datetime.fromisoformat(r["started_at"]) if r.get("started_at") else now
        if now - st > timedelta(minutes=STALE_MIN):
            sb.table("insta_now_requests").update({"status": "failed", "done_at": now.isoformat(), "result": f"{STALE_MIN}분 넘게 끝나지 않아 멈춘 것으로 봄"}).eq("id", r["id"]).execute()
        else:
            alive.append(r["id"])
    pending = sb.table("insta_now_requests").select("*").eq("status", "pending").order("requested_at").execute().data or []
    if not pending:
        return out({"ok": True, "pending": 0, "running": len(alive)})
    if alive:
        return out({"ok": True, "pending": len(pending), "running": len(alive), "note": "앞 요청이 처리 중 — 다음 확인 때"})
    if datetime.now(KST).hour >= SEND_UNTIL_HOUR or datetime.now(KST).hour < 9:
        # 밤에는 예약 등록을 미룬다(카드 만들기는 화면을 만지지 않으므로 한다)
        pending = [r for r in pending if r["kind"] == "make"]
        if not pending:
            return out({"ok": True, "pending": 0, "note": "밤이라 예약 등록은 내일 오전 확인 때"})
    prompt = build_prompt(pending)
    if a.dry:
        return out({"ok": True, "pending": len(pending), "prompt": prompt})
    exe = shutil.which("claude") or os.path.expanduser(r"~\.local\bin\claude.exe")
    if not os.path.exists(exe):
        return out({"ok": False, "error": "claude 명령을 찾지 못함"})
    ids = [r["id"] for r in pending]
    if not cli_logged_in(exe):
        # 12/16 첫 시험: «OAuth session expired» 로 바로 끝났다 — 띄우지 않고 실패로 적어 화면에 보이게 한다.
        # 카드 만들기는 제작 요청(insta_make)을 걸어 두어 다음 회차(10:00·16:00)가 만들게 한다.
        why = "PC의 claude 명령 로그인이 풀려 시작하지 못함 — 운영자가 PC 터미널에서 `claude auth login` 을 해야 함. 다음 회차(10:00·16:00)가 대신 처리"
        for r in pending:
            if r["kind"] == "make" and r.get("raw_post_id"):
                ensure_make_request(sb, r["raw_post_id"])
        sb.table("insta_now_requests").update({"status": "failed", "done_at": now.isoformat(), "result": why}).in_("id", ids).execute()
        return out({"ok": False, "error": why, "failed": ids})
    sb.table("insta_now_requests").update({"status": "running", "started_at": now.isoformat()}).in_("id", ids).execute()
    os.makedirs(LOGDIR, exist_ok=True)
    log = os.path.join(LOGDIR, datetime.now(KST).strftime("%Y%m%d_%H%M%S") + ".log")
    with open(log, "w", encoding="utf-8") as f:
        f.write(prompt + "\n\n---\n")
    flags = 0
    if os.name == "nt":
        flags = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.DETACHED_PROCESS | subprocess.CREATE_NO_WINDOW
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    subprocess.Popen([exe, "-p", prompt, "--chrome", "--allowedTools", *ALLOWED_TOOLS],
                     cwd=HERE, stdout=open(log, "a", encoding="utf-8"), stderr=subprocess.STDOUT,
                     stdin=subprocess.DEVNULL, creationflags=flags, env=env)
    out({"ok": True, "started": ids, "log": log})


def cli_logged_in(exe):
    """`claude auth status` 의 loggedIn. 확인하지 못하면 False."""
    try:
        r = subprocess.run([exe, "auth", "status"], capture_output=True, text=True, encoding="utf-8", timeout=60)
        return bool(json.loads(r.stdout or "{}").get("loggedIn"))
    except Exception:
        return False


def ensure_make_request(sb, raw_id):
    """대기함 글에 카드뉴스 제작 요청(content.insta_make)이 없으면 건다 — 정기 회차가 만들게."""
    row = sb.table("raw_posts").select("content").eq("id", raw_id).maybe_single().execute()
    c = (row.data or {}).get("content") or {} if row else {}
    if c.get("insta_make"):
        return
    c["insta_make"] = {"at": datetime.now(timezone.utc).isoformat(), "by": "now_requests(지금 제작 대신)"}
    sb.table("raw_posts").update({"content": c}).eq("id", raw_id).execute()


def _finish(a, status):
    sb = db()
    res = sb.table("insta_now_requests").update({"status": status, "done_at": datetime.now(timezone.utc).isoformat(), "result": a.result}).eq("id", a.id).execute().data
    out({"ok": bool(res), "id": a.id, "status": status})


def cmd_list(a):
    rows = db().table("insta_now_requests").select("id,kind,title,status,requested_at,requested_by,done_at,result").order("requested_at", desc=True).limit(a.n).execute().data
    out({"rows": rows})


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check"); c.add_argument("--dry", action="store_true"); c.set_defaults(f=cmd_check)
    l = sub.add_parser("list"); l.add_argument("--n", type=int, default=10); l.set_defaults(f=cmd_list)
    for name, st in (("done", "done"), ("fail", "failed")):
        x = sub.add_parser(name); x.add_argument("id"); x.add_argument("--result", default=""); x.set_defaults(f=lambda a, st=st: _finish(a, st))
    a = p.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
