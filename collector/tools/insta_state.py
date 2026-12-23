"""인스타 활동 기록(docs/insta/*.json)에서 필요한 줄만 꺼내고, 한 줄씩 더하는 도구.

에이전트가 기록 파일을 통째로 읽지 않게 하려고 만들었다(파일 합계가 매일 커진다).
여러 에이전트가 같은 계정·행사를 두 번 처리하지 않도록 「맡아 두기(claim)」도 여기서 한다.
출력은 모두 한 줄 JSON(ensure_ascii=False)이다. 실패하면 {"ok": false, "error": ...} 와 종료 코드 1.

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8):
  python tools/insta_state.py summary                     오늘 숫자·남은 후보·허락 대기
  python tools/insta_state.py candidates --n 12           안 쓴 ok 후보(오늘 다른 에이전트가 맡은 계정 제외)
  python tools/insta_state.py recent-texts --days 7       지난 n일 피카가 쓴 댓글·답글 문장(되풀이 방지)
  python tools/insta_state.py approved                    허락(yes)받고 아직 안 올린 행사
  python tools/insta_state.py consent-queue [--n 40]      대기함 «동의 필요»에서 허락 DM 보낼 차례(계정별, 안 물어본 계정 먼저)
  python tools/insta_state.py add-consent <게시물 주소> --account @x --title .. --start YYYY-MM-DD --end YYYY-MM-DD [--venue --region --category --role group|artist --text 본문]
                                                          인스타에서 찾은 DM 대상을 대기함 «동의 필요»에 넣기(DM 보내기 전에)
  python tools/insta_state.py approve-review <게시물 주소> --by 허락DM  허락받은 «동의 필요» 글을 중복 검사 → 공개 승인 → 바로 공개(--no-publish 면 다음 정기 실행)
  python tools/insta_state.py threads-today               오늘 Threads 로도 공유한 피드 수와 남은 수(하루 3개)
  python tools/insta_state.py can-post <event_id>          이 행사를 피드·스토리에 올려도 되는지(허락·상시 동의·운영자 등록/선택). 카드 도구가 먼저 부른다
  python tools/insta_state.py allow-post <event_id> --by "운영자 말"   운영자가 올리라고 고른 행사 적기(공공 업로드 제안에서 고른 것 등)
  python tools/insta_state.py recent-sources [--account @x]  지난 7일 피드에 올린 행사의 출처 계정(같은 계정은 7일에 1건) · --account 면 올려도 되는지(ok)
  python tools/insta_state.py posted-ids                  올린 event_id + 최근 7일 묶음·릴스에 든 event_id(게시 후보에서 뺀다)
  python tools/insta_state.py standing-due [--n 3]        한 달 넘게 안 가 본 상시 동의 계정(오래된 순)
  python tools/insta_state.py standing-visited @계정 --found n  상시 동의 계정을 다녀온 기록
  python tools/insta_state.py bookmarks-new <코드|주소> ...  책갈피 중 아직 확인 안 한 것(확인 기록·피카 DB 대조)
  python tools/insta_state.py post-done <게시물 주소>       이미 댓글·허락 댓글을 달았거나 소개한 게시물인지(댓글 전에 부른다)
  python tools/insta_state.py ask-mark <게시물 주소> --account @계정 [--status sent|yes|no]  허락 물은 글 표시(관리자 «답장 받는 중»)
  python tools/insta_state.py publish-contacts            계정별 DM 기록을 관리자 «동의 필요»에 올리기(dm 을 고치면 저절로 올라간다)
  python tools/insta_state.py template permission_dm   인스타 문안 원본(관리자 앱 «인스타 › 문안», DB insta_templates). all 이면 전부
  python tools/insta_state.py standing                    상시 동의(앱 협약 확정) 계정 — DB whitelist.consent='standing'(협약은 앱에서만 받는다)
  python tools/insta_state.py find-ask @계정               알림에 뜬 답글이 어느 허락 댓글 건인지(게시물 다시 안 열기)
  python tools/insta_state.py liked-recently @계정         지난 7일 그 계정에 답례 좋아요를 했는지
  python tools/insta_state.py has-account candidates @계정 목록에 이미 있는지(feedback·engaged·dm·candidates)
  python tools/insta_state.py known @계정 …                새 단체 발굴: 출처(whitelist)·candidates·dm 어디에도 없으면 new=true
  python tools/insta_state.py discovered [--date D]       오늘 발굴로 넣은 새 단체 수(목표 20)
  python tools/insta_state.py claim account @계정 --by 참여  오늘 이 계정을 맡는다(다른 에이전트가 맡았으면 실패)
  python tools/insta_state.py claim event <event_id> --by 게시
  python tools/insta_state.py claim story <event_id> --by 게시   스토리로 올릴 행사를 맡는다(피드에 나간 행사도 되고, 같은 날만 막힌다)
  python tools/insta_state.py add engaged '<json>'        한 줄 더하기(posted·engaged·dm·feedback·candidates·stats)
  python tools/insta_state.py add-many feedback '[...]'   여러 줄 한 번에 더하기(문제 있는 줄만 빠짐)
  python tools/insta_state.py liked-many @a @b ...        여러 계정의 7일 안 답례 좋아요 여부
  python tools/insta_state.py last-check [--set "11/24 2차"]  지난 반응 처리 시각(알림에서 이 뒤 것만 처리)
  python tools/insta_state.py mark-used @계정             candidates 의 used 를 오늘로
  python tools/insta_state.py update dm --match '{"account":"@x","post_url":"..."}' --set '{"status":"yes"}'
  python tools/insta_state.py withdraw @계정 --reply "받은 글"  허락 철회: 상시 동의 해제, 다시 묻지 않음, 내릴 게시물 주소

posted 줄에 "format": "story" 가 있으면 스토리 기록이다(2026-11-27 피드 5건 + 스토리). 스토리 줄은 피드 중복 점검·posted-ids·DB 반영에서
빠지고, 같은 행사를 같은 날 피드와 스토리로 겹쳐 올리는 것만 막는다. format 이 없으면 피드다.

posted 피드 줄의 "threads": true 는 인스타 공유 화면에서 Threads 공유를 켠 게시물이다. 올리기 전에 threads-today 로 남은 수를 보고
켤지 정한다. 넘겨서 기록하면 받되 "threads_over_limit": true 를 붙이고 경고를 낸다(기록을 버리면 같은 행사가 다시 뽑히므로).
"facebook_url" 은 같은 카드를 페이스북 페이지(피카 pica)에 올린 주소다(2026-11-27 운영자 지시: 인스타에 올리면 페이스북도 같이).

feedback.kind 는 맞팔로우·새 팔로워·댓글 답글·댓글 좋아요·게시물 좋아요·DM 답장·멘션·기타 중 하나(영어 값은 바꿔 넣는다).
engaged 의 comment·reply 줄에는 liked(true|false)가 있어야 한다.

데이터 폴더는 기본 docs/insta. 시험할 때는 환경변수 INSTA_DIR 로 사본 폴더를 가리킨다.
"""
import argparse
import json
import os
import re
import sys
import tempfile
import time
from contextlib import contextmanager
from datetime import date, datetime, timedelta

BASE = os.environ.get("INSTA_DIR") or os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "docs", "insta"))
FILES = {"posted": "posted.json", "engaged": "engaged.json", "dm": "dm.json",
         "feedback": "feedback.json", "candidates": "candidates.json", "stats": "stats.json",
         "claims": "claims.json", "bookmarks": "bookmarks.json"}
# 더할 때 반드시 있어야 하는 칸
REQUIRED = {
    "posted": ["event_id", "title", "region", "posted_at", "post_url", "scale"],
    "engaged": ["date", "type", "account"],
    "dm": ["date", "account", "post_url", "event", "text", "status"],
    "feedback": ["date", "kind", "account", "detail"],
    "candidates": ["account", "name", "found", "from", "region", "scale", "role", "status"],
    "stats": ["date"],
    # 책갈피(운영자가 @picka.news 로 저장한 게시물)를 확인한 기록 — 행사가 아니었던 것도 남겨 매일 다시 열지 않는다(2026-11-29)
    "bookmarks": ["date", "code", "result"],
}
BOOKMARK_RESULTS = ["공개", "대기함", "허락 요청 목록", "이미 있음", "출처 추가", "행사 아님", "끝난 행사", "부산·경남 아님"]
# 각 파일의 들여쓰기(기존 모양 유지)
INDENT = {"feedback": 2}
# feedback.kind 에 쓰는 값(2026-11-25 한국어로 통일). 영어 값은 더할 때 한국어로 바꾼다.
FEEDBACK_KINDS = ["맞팔로우", "새 팔로워", "댓글 답글", "댓글 좋아요", "게시물 좋아요", "DM 답장", "멘션", "기타"]
FEEDBACK_ALIAS = {"reply": "댓글 답글", "comment": "댓글 답글", "post_like": "게시물 좋아요",
                  "comment_like": "댓글 좋아요", "dm": "DM 답장", "mention": "멘션", "other": "기타"}


def today() -> str:
    return date.today().isoformat()


def out(obj, code=0):
    print(json.dumps(obj, ensure_ascii=False))
    sys.exit(code)


def fail(msg):
    out({"ok": False, "error": msg}, 1)


def path(name):
    return os.path.join(BASE, FILES[name])


def load(name):
    p = path(name)
    if not os.path.exists(p):
        return []
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def save(name, rows):
    p = path(name)
    fd, tmp = tempfile.mkstemp(dir=BASE, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, indent=INDENT.get(name, 1))
        f.write("\n")
    os.replace(tmp, p)


@contextmanager
def lock():
    """오전·오후 회차가 겹쳐도 한 번에 한 쪽만 쓰게 한다."""
    lp = os.path.join(BASE, ".state.lock")
    for _ in range(100):
        try:
            fd = os.open(lp, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except FileExistsError:
            if time.time() - os.path.getmtime(lp) > 120:  # 2분 넘게 남은 잠금은 죽은 것
                os.remove(lp)
                continue
            time.sleep(0.2)
    else:
        fail("잠금 파일을 얻지 못함: " + lp)
    try:
        yield
    finally:
        os.close(fd)
        os.remove(lp)


def norm(acc: str) -> str:
    acc = (acc or "").strip()
    return acc if acc.startswith("@") or not acc else "@" + acc


def day_of(r) -> str:
    return str(r.get("date") or r.get("posted_at") or "")[:10]


def claims_today():
    return [c for c in load("claims") if c.get("date") == today()]


def accounts_acted_today():
    """오늘 이미 댓글·허락 댓글을 단 계정(한 계정 하루 1개 규칙)."""
    t = today()
    acted = {norm(r["account"]) for r in load("engaged") if r.get("date") == t and r.get("type") == "comment"}
    acted |= {norm(r["account"]) for r in load("dm") if r.get("date") == t}
    return acted


# ---------- 읽기 ----------

def cmd_summary(a):
    t = today()
    eng = load("engaged")
    dm = load("dm")
    cand = load("candidates")
    posted = load("posted")
    cnt = lambda typ: sum(1 for r in eng if r.get("date") == t and r.get("type") == typ)
    out({
        "date": t,
        # 순회공연은 회차마다 줄이 있고 게시물은 하나다 → 게시물 주소로 센다
        "posted_today": len({r.get("post_url") for r in posted if day_of(r) == t}),
        "posted_today_small": len({r.get("post_url") for r in posted if day_of(r) == t and r.get("scale") == "소규모"}),
        "follow_today": cnt("follow"), "comment_today": cnt("comment"),
        "like_back_today": cnt("like_back"), "reply_today": cnt("reply"),
        "ask_today": sum(1 for r in dm if r.get("date") == t and r.get("channel") == "comment"),
        "candidates_ok_unused": sum(1 for r in cand if r.get("status") == "ok" and not r.get("used")),
        "approved_unposted": len(_approved(dm)),
        "asks_waiting": sum(1 for r in dm if r.get("channel") == "comment" and r.get("status") == "sent"),
        "claims_today": len(claims_today()),
    })


def cmd_candidates(a):
    taken = {norm(c["key"]) for c in claims_today() if c.get("kind") == "account"} | accounts_acted_today()
    rows = [r for r in load("candidates")
            if r.get("status") == "ok" and not r.get("used") and norm(r["account"]) not in taken]
    keep = ["account", "name", "region", "role", "scale", "last_post", "from"]
    out({"n": len(rows[:a.n]), "left_after": max(0, len(rows) - a.n),
         "rows": [{k: r.get(k) for k in keep} for r in rows[:a.n]]})


def cmd_recent_texts(a):
    since = (date.today() - timedelta(days=a.days)).isoformat()
    texts = [r["text"] for r in load("engaged")
             if r.get("text") and day_of(r) >= since and r.get("type") in ("comment", "reply")]
    out({"since": since, "texts": sorted(set(texts))})


def _approved(dm):
    posted_ids = {r.get("event_id") for r in load("posted")}
    gone = _withdrawn_accounts(dm)
    rows = []
    for r in dm:
        if r.get("status") == "yes" and not r.get("posted_url") and norm(r.get("account")) not in gone:
            rows.append(r)
    return [r for r in rows if r.get("event_id") not in posted_ids or not r.get("event_id")]


def _picked_rows(sb=None):
    """관리자 공개 판단에서 «인스타 대기열로» 넘긴 글(raw_posts.content.insta_pick) 가운데 아직 게시하지 않은 것.
    허락(dm.json yes)과 같은 모양의 줄로 돌려 게시 회차가 같이 뽑게 한다. DB 에 못 닿으면 빈 목록"""
    try:
        sb = sb or _sb()
        rows = (sb.table("raw_posts").select("id,status,source_url,content").not_.is_("content->insta_pick", "null")
                .not_.in_("status", ["REJECTED", "DUPLICATE", "EXPIRED"]).execute().data or [])
    except Exception:
        return []
    posted_ids = {r.get("event_id") for r in load("posted")}
    out_rows = []
    for r in rows:
        c = r.get("content") or {}
        ev = sb.table("events").select("id").eq("raw_post_id", r["id"]).limit(1).execute().data or []
        if ev and ev[0]["id"] in posted_ids:
            continue
        a, pick = c.get("ai_suggestion") or {}, c.get("insta_pick") or {}
        out_rows.append({"date": str(pick.get("at") or "")[:10], "account": norm(a.get("account") or ""), "name": a.get("author") or "",
                         "post_url": r.get("source_url"), "event": c.get("title"), "reply": "운영자 선택(관리자 «인스타 대기열로»)",
                         "channel": "관리자", "event_id": ev[0]["id"] if ev else None,
                         "post_note": "앱에 아직 공개 전 — 공개 판단에서 승인하거나 큐레이션으로 먼저 넣는다" if not ev else None})
    return out_rows


def cmd_approved(a):
    # post_note: 다른 세션·운영자가 게시 회차에 넘기는 메모(카드 완성 여부·주의점). 2026-11-28 «4건 내일 올려»
    # 관리자 공개 판단에서 «인스타 대기열로» 넘긴 글도 함께(운영자 2026-12-07)
    # 업로드 대기열 ①의 단추(운영자 2026-12-08): «카드뉴스 제작»(content.insta_make) 한 글은 맨 앞에 «먼저 만든다»,
    # «빼기»(content.insta_skip) 한 글은 빼다. 둘 다 원 게시물 주소(게시물 코드)로 dm 줄과 맞춘다
    keep = ["date", "account", "name", "post_url", "event", "reply", "channel", "post_note", "event_id", "make_request"]
    rows = _approved(load("dm")) + _picked_rows()
    make, skip = _queue_requests()
    out_rows = []
    for r in rows:
        code = _code(r.get("post_url"))
        if code and code in skip:
            continue
        if code and code in make:
            r = dict(r, make_request=make[code], post_note="운영자가 «카드뉴스 제작»을 눌렀다 — 이번 회차에 먼저 만든다" + (f" · {r['post_note']}" if r.get("post_note") else ""))
        out_rows.append(r)
    out_rows.sort(key=lambda r: 0 if r.get("make_request") else 1)
    out({"rows": [{k: r.get(k) for k in keep} for r in out_rows]})


def _queue_requests(sb=None):
    """raw_posts.content.insta_make·insta_skip 이 있는 글 → ({게시물 코드: 요청 시각}, {뺀 게시물 코드}). DB 에 못 닿으면 빈 것"""
    try:
        sb = sb or _sb()
        rows = (sb.table("raw_posts").select("source_url,content->insta_make,content->insta_skip")
                .or_("content->insta_make.not.is.null,content->insta_skip.not.is.null").execute().data or [])
    except Exception:
        return {}, set()
    make, skip = {}, set()
    for r in rows:
        code = _code(r.get("source_url"))
        if not code:
            continue
        if r.get("insta_skip"):
            skip.add(code)
        elif r.get("insta_make"):
            make[code] = str((r.get("insta_make") or {}).get("at") or "")
    return make, skip


def _withdrawn_accounts(dm=None):
    """허락을 철회한 계정(withdraw 로 적은 줄이 하나라도 있으면)."""
    return {norm(r.get("account")) for r in (load("dm") if dm is None else dm) if r.get("withdrawn")}


def _db_standing():
    """앱 협약(/partners 확정)으로 상시 동의가 된 인스타 계정 — DB whitelist.consent='standing'.
    협약은 앱에서만 받는다(2026-11-29 운영자). DB 에 못 닿으면 None."""
    try:
        sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
        from dotenv import load_dotenv
        load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env.local"))
        from database import Database
        rows = Database().supabase.table("whitelist").select("value").eq("type", "instagram")             .eq("consent", "standing").execute().data or []
    except Exception:
        return None
    return {norm(r["value"].rstrip("/").split("/")[-1]) for r in rows}


def cmd_template(a):
    """인스타 문안 원본(DB insta_templates, 관리자 앱 «인스타 › 문안»에서 고친다). 2026-11-29 운영자 «문안을 저장하고 … 수정 가능하도록».
    〈행사명〉 자리는 보낼 때 그 행사의 실제 이름으로 바꾼다. DB 에 못 닿으면 실패(ok:false) — 문안을 지어 쓰지 말고 멈춘다."""
    try:
        sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
        from dotenv import load_dotenv
        load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env.local"))
        from database import Database
        q = Database().supabase.table("insta_templates").select("key,title,body,note,updated_at,updated_by").order("sort")
        rows = (q.eq("key", a.key) if a.key != "all" else q).execute().data or []
    except Exception as e:
        fail(f"문안을 DB 에서 읽지 못함: {e}")
    if not rows:
        fail(f"문안 없음: {a.key} (all 로 목록을 본다)")
    out(rows[0] if a.key != "all" else {"templates": rows})


def cmd_ask_mark(a):
    """허락을 물은 글에 표시를 남긴다: raw_posts.content.consent_ask = {status, channel, at, account}
    (2026-11-29 운영자 «DM보내도 답장없으면 리스트에서 답장 받는중 표시»). 관리자 «동의 필요»가 이 칸으로 «답장 받는 중»을 보인다.
    status: sent(보냄·답 기다림) · yes(허락) · no(거절). 같은 게시물 코드의 REVIEW 글 모두에 쓴다."""
    code = _short(a.url)
    try:
        sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
        from dotenv import load_dotenv
        load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env.local"))
        from database import Database
        sb = Database().supabase
        rows = sb.table("raw_posts").select("id,content,status").ilike("source_url", f"%{code}%").execute().data or []
        n = 0
        for r in rows:
            c = r.get("content") or {}
            prev = c.get("consent_ask") or {}
            c["consent_ask"] = {"status": a.status, "channel": a.channel, "account": norm(a.account) if a.account else prev.get("account"),
                                "first_at": prev.get("first_at") or datetime.now().astimezone().isoformat(timespec="seconds"),
                                "at": datetime.now().astimezone().isoformat(timespec="seconds")}
            sb.table("raw_posts").update({"content": c}).eq("id", r["id"]).execute()
            n += 1
    except Exception as e:
        fail(f"DB 에 쓰지 못함: {e}")
    res = {"ok": True, "post": code, "rows": n, "status": a.status}
    if a.status == "yes" and a.account:
        res["source_consent"] = _sync_source_consent(a.account)
    out(res)


def cmd_standing(a):
    """상시 동의 계정 = 앱 협약을 확정한 계정(DB whitelist.consent='standing'). 철회한 계정은 뺀다.
    DB 에 못 닿을 때만 옛 방식(dm.json 의 standing 표시)으로 센다."""
    dm = load("dm")
    gone = _withdrawn_accounts(dm)
    db = _db_standing()
    if db is None:
        yes = [r for r in dm if r.get("status") in ("yes", "posted") and norm(r.get("account")) not in gone]
        standing, source = sorted({norm(r["account"]) for r in yes if r.get("standing")}), "dm.json (DB 못 닿음)"
    else:
        standing, source = sorted(db - gone), "앱 협약(DB)"
    out({"standing": standing, "count": len(standing), "source": source, "withdrawn": sorted(gone)})


def _short(u):
    m = re.search(r"/(?:p|reel)/([A-Za-z0-9_-]+)", u or "")
    return m.group(1) if m else (u or "").rstrip("/")


def cmd_post_done(a):
    """이 게시물에 이미 댓글·허락 댓글을 달았거나, 그 행사를 이미 소개했으면 done=true (댓글 전에 부른다)."""
    k = _short(a.url)
    hits = [f"댓글 {r.get('date')}" for r in load("engaged")
            if r.get("type") in ("comment", "reply") and _short(r.get("post_url")) == k]
    hits += [f"허락 댓글/DM {r.get('date')} {r.get('status')}" for r in load("dm") if _short(r.get("post_url")) == k]
    hits += [f"소개함 {r.get('posted_at', '')[:10]}" for r in load("dm") if r.get("posted_url") and _short(r.get("post_url")) == k]
    out({"post": k, "done": bool(hits), "why": hits})


def _db_hits(codes):
    """게시물 코드 → 피카 DB에 있는 곳(행사·대기함). DB에 못 닿으면 None."""
    try:
        sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
        from dotenv import load_dotenv
        load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env.local"))
        from database import Database
        sb = Database().supabase
    except Exception:
        return None
    hits = {}
    for c in codes:
        try:
            ev = sb.table("events").select("status,title").or_(
                f"original_url.ilike.%{c}%,insta_post_url.ilike.%{c}%").limit(1).execute().data
            if ev:
                hits[c] = f"행사 {ev[0]['status']} {ev[0]['title']}"
                continue
            rp = sb.table("raw_posts").select("status").ilike("source_url", f"%{c}%").limit(1).execute().data
            if rp:
                hits[c] = f"대기함 {rp[0]['status']}"
        except Exception:
            return None
    return hits


def cmd_bookmarks_new(a):
    """책갈피 화면에서 뽑은 게시물 코드(또는 주소) 중 아직 확인 안 한 것. 확인 기록(bookmarks)과 피카 DB 둘 다 본다."""
    codes = list(dict.fromkeys(_short(x) for x in a.codes))
    seen = {r.get("code") for r in load("bookmarks")}
    left = [c for c in codes if c not in seen]
    hits = _db_hits(left)
    new = [c for c in left if not (hits or {}).get(c)]
    out({"new": new, "in_db": hits or {}, "seen": [c for c in codes if c in seen],
         "db_checked": hits is not None,
         "note": "in_db 는 확인 끝 — add-many bookmarks 로 result «이미 있음» 기록" if hits else ""})


def _visits():
    p = os.path.join(BASE, "standing_visits.json")
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {}


def cmd_standing_due(a):
    """상시 동의 계정 중 마지막 방문 뒤 30일이 지난(또는 아직 안 간) 계정. 오래된 순."""
    dm = load("dm")
    gone = _withdrawn_accounts(dm)
    db = _db_standing()  # 앱 협약(DB)이 기준. DB 에 못 닿을 때만 dm.json 표시로
    standing = sorted((db if db is not None else
                       {norm(r["account"]) for r in dm if r.get("standing") and r.get("status") in ("yes", "posted")}) - gone)
    v = _visits()
    cut = (date.today() - timedelta(days=a.days)).isoformat()
    due = sorted([acc for acc in standing if (v.get(acc, {}).get("at") or "") < cut], key=lambda x: v.get(x, {}).get("at") or "")
    out({"due": due[:a.n], "due_total": len(due), "standing_total": len(standing)})


def cmd_standing_visited(a):
    acc = norm(a.account)
    with lock():
        v = _visits()
        v[acc] = {"at": today(), "found": a.found}
        p = os.path.join(BASE, "standing_visits.json")
        with open(p, "w", encoding="utf-8") as f:
            json.dump(v, f, ensure_ascii=False, indent=1)
    out({"ok": True, "account": acc, "next_after": (date.today() + timedelta(days=30)).isoformat()})


THREADS_PER_DAY = 3  # Threads 에는 하루 3개만 함께 올린다(2026-11-27 운영자 지시)
ROUNDUP_GAP_DAYS = 7  # 묶음(roundup)·릴스에 든 행사는 7일 지나야 단독으로 다시 올린다(2026-11-26 운영자 결정)


def is_story(r) -> bool:
    """posted.json 의 스토리 줄인지. format 이 없으면 피드다."""
    return (r.get("format") or "feed") == "story"


def posted_on(event_id, day, story=None):
    """그 행사를 그날 올린 줄이 있는지. story=True 스토리만, False 피드만, None 둘 다."""
    return any(r.get("event_id") == event_id and (r.get("posted_at") or "")[:10] == day
               and (story is None or is_story(r) == story) for r in load("posted"))


def threads_today() -> int:
    """오늘 Threads 로도 공유한 피드 게시물 수(게시물 주소 기준, 순회 묶음의 여러 줄은 하나로 센다)."""
    return len({r.get("post_url") for r in load("posted")
                if r.get("threads") is True and not is_story(r) and (r.get("posted_at") or "")[:10] == today()})


def cmd_threads_today(a):
    n = threads_today()
    out({"date": today(), "threads": n, "limit": THREADS_PER_DAY, "left": max(0, THREADS_PER_DAY - n)})


def cmd_posted_ids(a):
    """피드로 올린 event_id + 오늘 스토리로 올린 event_id + 최근 7일 묶음·릴스(roundups.json)에 든 event_id. 피드 후보에서 뺄 목록이다.
    스토리로 올린 행사는 다음 날부터 다시 피드 후보가 된다."""
    rows = load("posted")
    ids = [r["event_id"] for r in rows if r.get("event_id") and not is_story(r)]
    ids += [r["event_id"] for r in rows if r.get("event_id") and is_story(r)
            and (r.get("posted_at") or "")[:10] == today() and r["event_id"] not in ids]
    p = os.path.join(BASE, "roundups.json")
    since = (date.today() - timedelta(days=ROUNDUP_GAP_DAYS - 1)).isoformat()
    recent = []
    if os.path.exists(p):
        for r in json.load(open(p, encoding="utf-8")):
            if (r.get("date") or (r.get("posted_at") or "")[:10]) >= since:
                recent += [i for i in r.get("event_ids") or [] if i not in ids and i not in recent]
    out({"ids": ids + recent, "roundup_recent": recent})


PICKS = "post_picks"   # 운영자가 «이건 올려»라고 고른 행사(공공 업로드 제안에서 고른 것 등) — docs/insta/post_picks.json


def _name_words(text):
    """허락 기록과 행사 이름을 맞출 때 쓰는 낱말(한글 2자·영문 3자 이상, 흔한 낱말 제외)"""
    generic = set("공연 전시 전시회 개인전 단체전 초대전 기획전 콘서트 음악회 연주회 독주회 축제 페스티벌 행사 부산 경남 함께 the and with".split())
    return {w.lower() for w in re.findall(r"[가-힣]{2,}|[A-Za-z]{3,}", text or "")} - generic


def post_permission(event_id, sb=None):
    """이 행사를 @picka.news 피드·스토리에 올려도 되는가 → {"ok", "why", "account"}.
    docs/INSTA_DAILY.md «올리는 대상: 허락받은 것만»(2026-11-28 운영자): 허락(DM·댓글 yes) · 상시 동의(협약) 계정 · 운영자가 직접
    등록(events.source='manual')했거나 고른 행사(allow-post)만. 공공 행사도 허락·운영자 선택이 없으면 올리지 않는다.
    카드 도구(make_insta_cards.py)가 카드를 만들기 전에 부른다(2026-12-05 운영자 «허락도 안받은 공공데이터로 카드뉴스를 만들지 않나»)."""
    sb = sb or _sb()
    ev = sb.table("events").select("id,title,source,original_url,raw_post_id,event_date_start,event_date_end").eq("id", event_id).execute().data
    if not ev:
        return {"ok": False, "why": "행사 번호가 DB 에 없음"}
    ev = ev[0]
    if ev.get("source") == "manual":
        return {"ok": True, "why": "운영자가 직접 등록한 행사"}
    p = os.path.join(BASE, PICKS + ".json")
    if os.path.exists(p):
        for r in json.load(open(p, encoding="utf-8")):
            if r.get("event_id") == event_id:
                return {"ok": True, "why": f"운영자 선택({r.get('date')}: {r.get('by')})"}
    dm = load("dm")
    gone = {g.lower() for g in _withdrawn_accounts(dm)}
    standing = {x.lower() for x in (_db_standing() or set())} - gone
    raw = None
    if ev.get("raw_post_id"):
        got = sb.table("raw_posts").select("source_url,content").eq("id", ev["raw_post_id"]).execute().data
        raw = got[0] if got else None
    c = (raw or {}).get("content") or {}
    ai = c.get("ai_suggestion") or {}
    # 제보 계정 글이면 허락 주체는 공연자(performer, 2026-12-06)
    acc = norm(ai.get("performer") or ai.get("account") or "").lower()
    if acc and acc in standing:
        return {"ok": True, "why": f"상시 동의 {acc}", "account": acc}
    if (c.get("consent_ask") or {}).get("status") == "yes":
        return {"ok": True, "why": "대기함 «허락받음»", "account": acc}
    # 관리자 공개 판단의 «인스타 대기열로»(content.insta_pick, 운영자 2026-12-07 «공개판단에서, 인스타그램 대기열로 넘기기 버튼 만들어»)
    pick = c.get("insta_pick") or {}
    if pick.get("at"):
        return {"ok": True, "why": f"운영자 선택(관리자 «인스타 대기열로» {str(pick.get('at'))[:10]}, {pick.get('by') or '운영자'})", "account": acc}
    codes = {_code(ev.get("original_url")), _code((raw or {}).get("source_url"))} - {None, ""}
    words = _name_words(ev.get("title"))
    by_name = None
    for r in dm:
        if r.get("status") not in ("yes", "posted") or norm(r.get("account")).lower() in gone:
            continue
        if r.get("event_id") == event_id or (_code(r.get("post_url")) in codes):
            return {"ok": True, "why": f"허락 {r.get('account')} ({r.get('date')})", "account": r.get("account")}
        # 허락은 인스타 글로 받았는데 행사는 다른 출처(KOPIS·다봄·웹)로 공개된 경우: 허락 줄의 행사 이름으로 맞춘다
        hit = words & _name_words((r.get("event") or "") + " " + (r.get("permitted_event") or ""))
        if not by_name and len(hit) >= 2 and sum(len(w) for w in hit) >= 6:
            by_name = r
    if by_name:
        return {"ok": True, "why": f"허락 {by_name.get('account')} ({by_name.get('date')}, 행사 이름으로 맞춤 — dm 줄에 event_id 를 적어 두면 확실하다)",
                "account": by_name.get("account")}
    return {"ok": False, "why": f"허락 기록 없음 (출처 {ev.get('source')}" + (f", 계정 {acc}" if acc else "") + ")",
            "next": "허락받은 행사면 그 dm 줄에 event_id 를 적는다(update dm --match … --set '{\"event_id\":\"…\"}') · 운영자가 올리라고 한 행사면 allow-post <event_id> --by \"운영자 말\" · 그 밖은 올리지 않는다(공공 행사는 업로드 제안 목록으로)"}


def cmd_can_post(a):
    out({"event_id": a.event_id, **post_permission(a.event_id)})


def cmd_allow_post(a):
    """운영자가 «이 행사는 올려»라고 한 행사를 적는다(공공 업로드 제안에서 고른 것 등). --by 에 운영자 말을 그대로 넣는다."""
    if not re.match(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", a.event_id):
        fail("event_id 는 DB 행사 번호(UUID)")
    if len(a.by.strip()) < 4:
        fail("--by 에 운영자 말을 그대로 적는다")
    p = os.path.join(BASE, PICKS + ".json")
    rows = json.load(open(p, encoding="utf-8")) if os.path.exists(p) else []
    if not any(r.get("event_id") == a.event_id for r in rows):
        rows.append({"event_id": a.event_id, "date": today(), "by": a.by.strip()})
        fd, tmp = tempfile.mkstemp(dir=BASE, suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(rows, fh, ensure_ascii=False, indent=1)
        os.replace(tmp, p)
    out({"ok": True, "event_id": a.event_id, "picks": len(rows)})


SOURCE_GAP_DAYS = 7   # 같은 출처 계정의 행사는 피드에 7일에 1건(2026-12-05 운영자 «출처 모퉁이극장 너무 많이 올리지마 … 한주에 1개만 올려»)


def _source_of_event():
    """event_id → 출처 계정(@소문자). 날짜 폴더의 queue.json 에서 consent.account, 없으면 mentions 첫 계정"""
    out_map = {}
    for d in sorted(os.listdir(BASE)):
        p = os.path.join(BASE, d, "queue.json")
        if not (re.match(r"^20\d\d-\d\d-\d\d$", d) and os.path.exists(p)):
            continue
        try:
            rows = json.load(open(p, encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for r in rows if isinstance(rows, list) else []:
            eid = r.get("event_id")
            acc = ((r.get("consent") or {}).get("account") or (r.get("mentions") or [""])[0] or "").strip().lower()
            if eid and acc:
                out_map[eid] = acc if acc.startswith("@") else "@" + acc
    return out_map


def cmd_recent_sources(a):
    """지난 n일(기본 7) 피드에 올린 행사의 출처 계정. 같은 계정 행사는 그 기간에 피드로 다시 올리지 않는다.
    --account @x 를 주면 그 계정을 지금 올려도 되는지(ok)만 답한다. 스토리는 세지 않는다."""
    since = (date.today() - timedelta(days=a.days - 1)).isoformat()
    src = _source_of_event()
    acc_rows = {}
    for r in load("posted"):
        if is_story(r) or (r.get("posted_at") or "")[:10] < since:
            continue
        acc = src.get(r.get("event_id"))
        if acc:
            acc_rows.setdefault(acc, []).append({"date": (r.get("posted_at") or "")[:10], "title": r.get("title")})
    if a.account:
        acc = norm(a.account).lower()
        out({"account": acc, "ok": acc not in acc_rows, "posted": acc_rows.get(acc, []), "days": a.days})
    out({"days": a.days, "since": since, "accounts": acc_rows, "blocked": sorted(acc_rows)})


def cmd_find_ask(a):
    """알림에 뜬 답글이 어느 허락 댓글에 대한 것인지 찾는다(게시물을 다시 열지 않기 위해)."""
    acc = norm(a.account)
    keep = ["date", "account", "post_url", "event", "status"]
    rows = [r for r in load("dm") if norm(r.get("account")) == acc]
    out({"account": acc, "rows": [{k: r.get(k) for k in keep} for r in rows]})



def cmd_liked_recently(a):
    acc = norm(a.account)
    since = (date.today() - timedelta(days=7)).isoformat()
    hits = [r for r in load("engaged") if norm(r.get("account")) == acc
            and r.get("type") == "like_back" and day_of(r) >= since]
    out({"account": acc, "liked_within_7d": bool(hits), "last": day_of(hits[-1]) if hits else None})


def cmd_has_account(a):
    acc = norm(a.account)
    out({"account": acc, "in": a.file, "exists": any(norm(r.get("account")) == acc for r in load(a.file))})


def _db_whitelist_ig():
    """출처(DB whitelist)에 이미 있는 인스타 계정 전부. DB 에 못 닿으면 None."""
    try:
        sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
        from dotenv import load_dotenv
        load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env.local"))
        from database import Database
        rows = Database().supabase.table("whitelist").select("value").eq("type", "instagram").limit(5000).execute().data or []
    except Exception:
        return None
    return {norm(r["value"].rstrip("/").split("/")[-1]) for r in rows if r.get("value")}


def cmd_known(a):
    """새 단체 발굴(2026-12-07 운영자 «하루에 20개 정도 새로 발굴»): 계정마다 이미 아는 곳인지.
    whitelist(출처)·candidates·dm 어디에도 없으면 new=true — 발굴 수로 센다."""
    wl = _db_whitelist_ig()
    cand = {norm(r.get("account")) for r in load("candidates")}
    dm = {norm(r.get("account")) for r in load("dm")}
    res = {}
    for acc in a.accounts:
        n = norm(acc)
        where = [k for k, s in (("whitelist", wl or set()), ("candidates", cand), ("dm", dm)) if n in s]
        res[n] = {"new": not where, "in": where}
    out({"whitelist_checked": wl is not None, "accounts": res})


def cmd_discovered(a):
    """오늘(또는 --date) 발굴로 넣은 새 단체 수 — candidates 의 from 이 «발굴»로 시작하는 줄."""
    day = a.date or date.today().isoformat()
    rows = [r for r in load("candidates") if r.get("found") == day and str(r.get("from") or "").startswith("발굴")]
    out({"date": day, "count": len(rows), "target": 20, "accounts": [r.get("account") for r in rows]})


# ---------- 쓰기 ----------


def _dup_posted(event_id, title=None, region=None):
    """이미 올린 행사와 같은 행사인지(2026-11-26: 함안 「라 트라비아타」 KOPIS·누리집 두 행이 둘 다 게시됨).
    posted.json 에서 느슨한 제목이 비슷한 줄을 고르고, DB 에서 시작일·지역을 맞춰 본다. 같으면 그 줄을, 아니면 None.
    DB 를 못 읽으면 제목·지역만으로 판단한다(게시를 막는 쪽이 안전)."""
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    from dedupe import loose, similar
    rows = [r for r in load("posted") if r.get("event_id") and r.get("event_id") != event_id and not is_story(r)]
    try:
        from dotenv import load_dotenv
        load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env.local"))
        from database import Database
        sb = Database().supabase
        me = sb.table("events").select("title,region,event_date_start").eq("id", event_id).limit(1).execute().data
        me = me[0] if me else {"title": title, "region": region, "event_date_start": None}
    except Exception:
        sb, me = None, {"title": title, "region": region, "event_date_start": None}
    a = loose(me.get("title") or title or "")
    cands = [r for r in rows if similar(a, loose(r.get("title") or "")) and (r.get("region") or "") == (me.get("region") or region or "")]
    if not cands:
        return None
    if sb is None or not me.get("event_date_start"):
        return cands[0]
    ids = [r["event_id"] for r in cands]
    starts = {e["id"]: e["event_date_start"] for e in sb.table("events").select("id,event_date_start").in_("id", ids).execute().data}
    for r in cands:
        if starts.get(r["event_id"]) == me["event_date_start"]:
            return r
    return None

def cmd_claim(a):
    key = norm(a.key) if a.kind == "account" else a.key
    with lock():
        rows = load("claims")
        rows = [c for c in rows if c.get("date", "") >= (date.today() - timedelta(days=14)).isoformat()]
        for c in rows:
            if c.get("date") == today() and c.get("kind") == a.kind and c.get("key") == key:
                if c.get("by") == a.by:
                    out({"ok": True, "already": True, "key": key})
                fail(f"{key} 는 오늘 「{c.get('by')}」 가 맡았다")
        if a.kind == "account" and key in accounts_acted_today():
            fail(f"{key} 에는 오늘 이미 댓글·허락 댓글을 달았다")
        if a.kind in ("event", "story") and any(c.get("date") == today() and c.get("kind") in ("event", "story")
                                                and c.get("key") == key for c in rows):
            fail(f"{key} 는 오늘 이미 피드나 스토리로 맡아 둔 행사다(같은 날 겹쳐 올리지 않는다)")
        if a.kind in ("event", "story") and posted_on(key, today()):
            fail(f"{key} 는 오늘 이미 피드나 스토리로 올린 행사다(같은 날 겹쳐 올리지 않는다)")
        if a.kind == "event" and key in {r.get("event_id") for r in load("posted") if not is_story(r)}:
            fail(f"{key} 는 이미 올린 행사다")
        if a.kind == "event":
            dup = _dup_posted(key)
            if dup:
                fail(f"{key} 는 이미 올린 행사와 같은 행사다(제목·시작일·지역): {dup.get('title')} {dup.get('post_url')}")
        rows.append({"date": today(), "kind": a.kind, "key": key, "by": a.by,
                     "at": datetime.now().strftime("%H:%M")})
        save("claims", rows)
    out({"ok": True, "key": key})


def _check_new(file, rec, rows):
    """더할 한 줄을 검사하고 고친다. 문제가 있으면 이유 문자열, 없으면 None."""
    if not isinstance(rec, dict):
        return "한 줄(객체)이 아니다"
    miss = [k for k in REQUIRED[file] if rec.get(k) in (None, "")]
    if miss:
        return f"빠진 칸: {miss}"
    if "account" in rec:
        rec["account"] = norm(rec["account"])
    if file == "bookmarks":
        rec["code"] = _short(str(rec["code"]))
        if rec["result"] not in BOOKMARK_RESULTS:
            return f"result 는 {BOOKMARK_RESULTS} 중 하나"
        if any(r.get("code") == rec["code"] for r in rows):
            return "이미 확인한 책갈피"
    if file in ("engaged", "dm", "feedback") and not rec.get("at"):
        rec["at"] = datetime.now().astimezone().isoformat(timespec="seconds")  # 리포트에 실제 시각이 나오게
    if file == "posted" and not re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", str(rec["event_id"])):
        return "event_id 가 피카 DB 행사 번호(UUID)가 아니다 — 먼저 DB에 넣고 그 번호로 올린다"
    if file == "posted" and rec.get("format") not in (None, "feed", "story"):
        return "format 은 feed(생략 가능) 또는 story"
    if file == "posted" and "threads" in rec and not isinstance(rec["threads"], bool):
        return "threads 칸은 true 또는 false"
    if file == "posted" and any(r.get("event_id") == rec["event_id"] and (r.get("posted_at") or "")[:10] == str(rec["posted_at"])[:10]
                                for r in rows):
        return "같은 날 이미 피드나 스토리로 올린 행사(같은 날 겹쳐 올리지 않는다)"
    if file == "posted" and is_story(rec):
        return None  # 스토리는 피드에 나간 행사도 올릴 수 있다(다른 날)
    if file == "posted" and any(r.get("event_id") == rec["event_id"] for r in rows if not is_story(r)):
        return "이미 posted.json 에 있는 event_id"
    if file == "posted":
        dup = _dup_posted(rec["event_id"], rec.get("title"), rec.get("region"))
        if dup:
            return f"이미 올린 행사와 같은 행사다(제목·시작일·지역): {dup.get('title')} {dup.get('post_url')}"
    if file == "candidates" and any(norm(r.get("account")) == rec["account"] for r in rows):
        return "이미 후보 목록에 있는 계정"
    if file == "feedback":
        k = FEEDBACK_ALIAS.get(rec["kind"], rec["kind"])
        if k == "follow":  # 피카가 먼저 팔로우한 계정이면 맞팔로우, 아니면 새 팔로워
            followed = {norm(r.get("account")) for r in load("engaged") if r.get("type") == "follow"}
            k = "맞팔로우" if rec["account"] in followed else "새 팔로워"
        if k not in FEEDBACK_KINDS:
            return f"kind 는 {FEEDBACK_KINDS} 중 하나"
        rec["kind"] = k
    if file == "engaged" and rec.get("type") in ("comment", "reply") and not isinstance(rec.get("liked"), bool):
        # 댓글 단 게시물·답글 단 댓글에는 좋아요(2026-11-21). 누른 뒤 하트 아이콘 aria-label 이 「좋아요 취소」로 바뀌었는지 본 값
        return "liked 칸(true|false)이 없다 — 하트 aria-label 이 「좋아요 취소」인지 확인하고 넣는다"
    if file == "dm" and rec["account"] in _withdrawn_accounts():
        return "허락을 철회한 계정이다(withdraw) — 다시 묻지 않는다"
    if file == "feedback" and any(r.get("account") == rec["account"] and r.get("kind") == rec["kind"]
                                  and r.get("detail") == rec["detail"] for r in rows):
        return "이미 적힌 반응"
    return None


def cmd_add(a):
    try:
        rec = json.loads(a.record)
    except json.JSONDecodeError as e:
        fail(f"JSON 이 아니다: {e}")
    with lock():
        rows = load(a.file)
        if a.file == "stats" and isinstance(rec, dict):
            rows = [r for r in rows if r.get("date") != rec.get("date")]  # 같은 날짜는 고친다
        err = _check_new(a.file, rec, rows)
        if err:
            fail(err)
        rows.append(rec)
        if a.file == "stats":
            rows.sort(key=lambda r: r["date"])
        save(a.file, rows)
    out({"ok": True, "file": a.file, "count": len(rows), **({"contacts": publish_contacts()} if a.file == "dm" else {})})


def cmd_add_many(a):
    """여러 줄을 한 번에 더한다(JSON 배열). 문제 있는 줄만 빼고 나머지는 더한다."""
    try:
        recs = json.loads(a.records)
    except json.JSONDecodeError as e:
        fail(f"JSON 이 아니다: {e}")
    if not isinstance(recs, list):
        fail("JSON 배열이어야 한다")
    added, skipped = 0, []
    with lock():
        rows = load(a.file)
        for i, rec in enumerate(recs):
            err = _check_new(a.file, rec, rows)
            if err:
                skipped.append({"i": i, "why": err}); continue
            rows.append(rec); added += 1
        save(a.file, rows)
    out({"ok": True, "file": a.file, "added": added, "skipped": skipped,
         **({"contacts": publish_contacts()} if a.file == "dm" and added else {})})


def cmd_withdraw(a):
    """허락 철회(「내려 주세요」 「이제 올리지 마세요」)를 그 계정의 dm 줄 모두에 적는다.
    standing=false, withdrawn=오늘, withdraw_reply=받은 글. 답 대기(sent)·허락(yes)은 no 로, 이미 올린 줄(posted)은 그대로 둔다.
    결과에 내릴 게시물 주소(posts_to_review)와 앱에서 숨길 DB 행사 번호(events_to_hide)를 돌려준다.
    앱 행사는 hide_events.py 로 숨기고(지우지 않음), 인스타 게시물은 운영자에게 알린 뒤 내린다(2026-11-26 운영자 결정)."""
    acc = norm(a.account)
    with lock():
        rows = load("dm")
        hit = [r for r in rows if norm(r.get("account")) == acc]
        if not hit:
            fail(f"{acc} 는 dm.json 에 없다")
        for r in hit:
            r["standing"] = False
            r["withdrawn"] = today()
            r["withdraw_reply"] = a.reply
            if r.get("status") in ("sent", "yes"):
                r["status"] = "no"
        save("dm", rows)
    publish_contacts()
    posted = load("posted")
    posts = sorted({r.get("post_url") for r in posted if acc in (r.get("source") or "")} |
                   {r.get("posted_url") for r in hit if r.get("posted_url")})
    # 그 계정 출처로 앱 DB 에 넣은 행사(게시물 기준). 2026-11-26 운영자 결정: 앱에서는 숨기고(hide_events.py), 게시물은 알린 뒤 내린다
    events = sorted({r.get("event_id") for r in posted if r.get("post_url") in posts and r.get("event_id")})
    out({"ok": True, "account": acc, "rows": len(hit), "posts_to_review": posts, "events_to_hide": events,
         "next": "① events_to_hide 를 hide_events.py hide 로 숨긴다(백업 docs/insta/backup_<날짜>/withdraw_<계정>.json) "
                 "② 보고 맨 위와 갈무리 add_finding 에 계정·게시물 주소를 올린다 — 인스타 게시물은 운영자에게 알린 뒤 내린다(자동 삭제 안 함)"})


def cmd_liked_many(a):
    """여러 계정의 7일 안 답례 좋아요 여부를 한 번에."""
    since = (date.today() - timedelta(days=7)).isoformat()
    done = {norm(r.get("account")) for r in load("engaged") if r.get("type") == "like_back" and day_of(r) >= since}
    # 비공개·게시물 없음으로 답례를 건너뛴 계정은 다시 열지 않는다(2026-11-25: 같은 비공개 계정을 두 번 열었다)
    skip = {norm(r.get("account")) for r in load("feedback")
            if any(w in (r.get("detail") or "") for w in ("비공개", "게시물 없음", "답례 못 함", "답례 건너뜀"))}
    out({norm(x): (norm(x) in done or norm(x) in skip) for x in a.accounts})


def cmd_last_check(a):
    """지난 반응 처리 시각. --set 이면 지금으로 고친다. 알림에서 이 시각 이후 것만 처리한다."""
    p = os.path.join(BASE, "last_check.json")
    if a.set:
        with lock():
            with open(p, "w", encoding="utf-8") as f:
                json.dump({"at": datetime.now().astimezone().isoformat(timespec="seconds"), "by": a.set}, f, ensure_ascii=False)
    out(json.load(open(p, encoding="utf-8")) if os.path.exists(p) else {"at": None})


def cmd_mark_used(a):
    acc = norm(a.account)
    with lock():
        rows = load("candidates")
        hit = [r for r in rows if norm(r.get("account")) == acc]
        if not hit:
            fail(f"{acc} 는 후보 목록에 없다")
        for r in hit:
            r["used"] = today()
        save("candidates", rows)
    out({"ok": True, "account": acc})


def cmd_update(a):
    match = json.loads(a.match)
    sets = json.loads(a.set)
    if "account" in match:
        match["account"] = norm(match["account"])
    with lock():
        rows = load(a.file)
        hit = [r for r in rows if all((norm(r.get(k)) if k == "account" else r.get(k)) == v
                                      for k, v in match.items())]
        if len(hit) != 1:
            fail(f"맞는 줄이 {len(hit)}개다(1개여야 고친다)")
        hit[0].update(sets)
        save(a.file, rows)
    res = {"ok": True, "file": a.file, "row": hit[0]}
    if a.file == "dm" and sets.get("status") in ("yes", "posted"):
        res["source_consent"] = _sync_source_consent(hit[0].get("account"))
    if a.file == "dm":
        res["contacts"] = publish_contacts()
    out(res)


def _sync_source_consent(account):
    """허락을 적으면 출처(whitelist)의 동의 단계도 임시로 맞춘다(2026-12-06 운영자 «채워» — 화면 «댓글로 받은 허락»이
    26곳만 보이던 일. tools/consent_sync.py). 실패해도 허락 기록은 그대로 두고 이유만 돌려준다"""
    try:
        import consent_sync
        r = consent_sync.sync(apply=True, only=account)
        return {"updated": r["updated"], "inserted": r["inserted"], "raw_marked": len(r["raw_marked"])}
    except Exception as e:  # noqa: BLE001
        return {"error": f"출처 동의 단계를 못 맞춤: {e}"}


# ---------- 대기함 «동의 필요» (2026-11-29 운영자 «dm목록을 먼저 읽어야지») ----------
def _sb():
    sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env.local"))
    from database import Database
    return Database().supabase


def _code(url):
    m = re.search(r"/(?:p|reel)/([^/?#]+)", url or "")
    return m.group(1) if m else None


def _asked_codes(dm):
    """허락을 이미 물은 게시물 코드. DM 으로 물었거나(앞선 대화로 갈음한 것 포함) 답(허락·거절)을 받은 것만 친다.
    11/27 전에 댓글로만 묻고 답이 없던 글은 다시 DM 으로 물어야 한다
    (2026-12-01 운영자 «'동의 필요' 6건 정도는 왜 dm 안보냈어?» — 댓글만 단 6건이 «이미 물음»으로 빠져 DM 이 안 나갔다)"""
    return {_code(r.get("post_url")) for r in dm
            if str(r.get("channel") or "").startswith("DM") or r.get("status") in ("yes", "no", "posted")} - {None}


def cmd_consent_queue(a):
    """대기함 «동의 필요»에서 허락 DM 을 보낼 차례인 글을 계정별로 묶어 꺼낸다.
    빼는 것: 이미 그 글로 물은 것(dm.json 게시물 주소), 승인한 것, 끝났거나 3일 안에 끝나는 것, 날짜 없는 것,
    철회한 계정, 오늘 이미 DM·댓글을 했거나 다른 에이전트가 맡은 계정,
    앞서 물었는데 아직 답이 없는 계정(다른 행사라도 다시 묻지 않음, 2026-12-05), dm.json 에 no_dm 표시가 있는 계정.
    순서: 한 번도 묻지 않은 계정 먼저(asked_before=false), 그다음 전에 허락한 계정의 새 행사. 같은 안에서는 시작일 순."""
    sb = _sb()
    rows = sb.table("raw_posts").select(
        "id,source_url,title:content->>title,bucket:content->>review_bucket,"
        "appr:content->>publish_approved_at,ai:content->ai_suggestion").eq("status", "REVIEW").limit(2000).execute().data or []
    dm = load("dm")
    asked_codes = _asked_codes(dm)
    asked_acc = {norm(r.get("account")) for r in dm}
    # 2026-12-05 운영자 «응답없는 계정에 왜 3개나 연속으로 dm 보냈어? 이러면 너무 ai 동작이잖아»:
    # 앞서 물은 DM·댓글에 아직 답이 없는 계정은 다른 행사라도 다시 묻지 않는다(답이 오면 «반응»이 처리한다).
    # 한 번이라도 허락(yes·posted)한 계정만 새 행사로 다시 묻는다. no_dm 표시 계정은 아예 묻지 않는다.
    answered = {norm(r.get("account")) for r in dm if r.get("status") in ("yes", "posted", "covered")}
    waiting = asked_acc - answered
    no_dm = {norm(r.get("account")) for r in dm if r.get("no_dm")}
    gone = _withdrawn_accounts(dm)
    taken = {norm(c["key"]) for c in claims_today() if c.get("kind") == "account"} | accounts_acted_today()
    soon = (date.today() + timedelta(days=3)).isoformat()
    skipped = {"이미 물음": 0, "날짜 없음": 0, "끝났거나 곧 끝남": 0, "철회·오늘 처리": 0, "답 기다림·DM 제외": 0}
    by_acc = {}
    for r in rows:
        if r.get("bucket") != "consent" or r.get("appr"):
            continue
        ai = r.get("ai") or {}
        # 제보 계정 글(2026-12-06 운영자 «동의필요로 보내고 dm을 보내야지»): 허락 DM 은 글쓴이가 아니라 공연자(performer)에게
        acc = norm(str(ai.get("performer") or ai.get("account") or "").rstrip("/").split("/")[-1])
        s, e = ai.get("date_start") or "", ai.get("date_end") or ai.get("date_start") or ""
        if _code(r["source_url"]) in asked_codes:
            skipped["이미 물음"] += 1; continue
        if not re.match(r"^20\d\d-\d\d-\d\d$", s):
            skipped["날짜 없음"] += 1; continue
        if e < soon:
            skipped["끝났거나 곧 끝남"] += 1; continue
        if not acc or acc in gone or acc in taken:
            skipped["철회·오늘 처리"] += 1; continue
        if acc in waiting or acc in no_dm:
            skipped["답 기다림·DM 제외"] += 1; continue
        g = by_acc.setdefault(acc, {"account": acc, "asked_before": acc in asked_acc, "posts": []})
        g["posts"].append({"raw_id": r["id"], "post_url": r["source_url"], "title": r.get("title"),
                           **({"via_informant": norm(str(ai.get("account") or ""))} if ai.get("performer") else {}),
                           "start": s, "end": e, "venue": ai.get("venue"), "region": ai.get("region")})
    groups = sorted(by_acc.values(), key=lambda g: (g["asked_before"], min(p["start"] for p in g["posts"])))
    for g in groups:
        g["posts"].sort(key=lambda p: p["start"])
    out({"accounts": len(groups), "posts": sum(len(g["posts"]) for g in groups), "skipped": skipped,
         "rows": groups[:a.n]})


# ---------- 계정별 DM 기록을 관리자 화면에 ----------
CONTACTS_SNAPSHOT = "insta_dm_contacts"
OK_STATUS = ("yes", "posted", "covered")


def _survey_rows():
    """공간 설문 DM 기록(docs/partner/venue_survey_sent.json). 없으면 빈 목록"""
    p = os.path.join(BASE, "..", "partner", "venue_survey_sent.json")
    if not os.path.exists(p):
        return []
    with open(p, encoding="utf-8") as f:
        rows = json.load(f)
    return rows if isinstance(rows, list) else []


def dm_contacts(dm, surveys=()):
    """계정별로 허락 DM 을 어디까지 했는지. 관리자 «동의 필요»가 읽는다.
    2026-12-23 운영자 «이전에 dm을 보냈는데 왜 보낸걸로 표시가 안돼»: «답장 받는 중»은 물어본 게시물 한 건(raw_posts.content.consent_ask)에만
    적혀서, 그 글이 만료·중복·반려로 닫히고 같은 계정의 새 글이 오면 처음 보는 계정처럼 보였다.
    state 는 consent-queue 와 같은 기준이다: ok(한 번이라도 허락) · waiting(DM 으로 물었고 허락 없음) · failed(DM 이 안 감) ·
    no(거절) · withdrawn(철회) · None(댓글로만 물음). asked 는 그 게시물로 이미 물은 것(게시물 코드 → 상태)."""
    gone = _withdrawn_accounts(dm)
    by = {}
    for r in dm:
        acc = norm(r.get("account")).lstrip("@").lower()
        if acc:
            by.setdefault(acc, []).append(r)
    res = {}
    for acc, rows in by.items():
        c = {"asked": {}}
        for r in rows:
            code = _code(r.get("post_url"))
            if code and code in _asked_codes([r]):
                c["asked"][code] = r.get("status")
        asked = sorted((r for r in rows if r.get("channel") != "comment"), key=day_of)
        last = asked[-1] if asked else None
        if any(norm(r.get("account")) in gone for r in rows):
            c["state"] = "withdrawn"
        elif any(r.get("status") in OK_STATUS for r in rows):
            c["state"] = "ok"
        elif last:
            c["state"] = last["status"] if last.get("status") in ("failed", "no") else "waiting"
        else:
            c["state"] = None
        if last:
            c["at"] = day_of(last)
            c["event"] = str(last.get("event") or "")[:80]
            if str(last.get("reply") or "").strip():
                c["replied"] = True
        if any(r.get("no_dm") for r in rows):
            c["no_dm"] = True
        res[acc] = c
    for r in surveys:
        acc = norm(r.get("account")).lstrip("@").lower()
        if acc:
            c = res.setdefault(acc, {"asked": {}, "state": None})
            c["survey_at"] = max(c.get("survey_at") or "", day_of(r))
    return res


def publish_contacts():
    """dm.json 을 고친 뒤 계정별 기록을 ops_snapshots 에 올린다(관리자만 읽는 표). 실패해도 기록 자체는 그대로 두고 이유만 돌려준다.
    INSTA_DIR 로 사본을 쓰는 시험에서는 올리지 않는다."""
    if os.environ.get("INSTA_DIR"):
        return None
    try:
        dm = load("dm")
        if not dm:  # dm.json 은 운영 PC 폴더에만 있다(git 제외). 다른 작업 폴더에서 빈 목록으로 덮어쓰지 않는다
            return {"error": "이 폴더에 DM 기록(dm.json)이 없어 올리지 않음"}
        contacts = dm_contacts(dm, _survey_rows())
        now = datetime.now().astimezone().isoformat(timespec="seconds")
        _sb().table("ops_snapshots").upsert(
            {"name": CONTACTS_SNAPSHOT, "data": {"accounts": contacts}, "updated_at": now}, on_conflict="name").execute()
        return {"accounts": len(contacts)}
    except Exception as e:  # noqa: BLE001
        return {"error": f"계정별 DM 기록을 못 올림: {e}"}


def cmd_publish_contacts(a):
    r = publish_contacts()
    out({"ok": bool(r) and "error" not in r, **(r or {})}, 0 if r and "error" not in r else 1)


def _dup_check(sb, row, exclude_id=None):
    """triage_review.dup_check(공개 행사·공개 전 수집분·승인한 글과 같은 행사인가). 그 모듈은 읽을 때 작업 폴더를 바꾸므로 되돌린다"""
    cwd = os.getcwd()
    sys.path.insert(0, os.path.abspath(os.path.dirname(__file__)))
    try:
        import triage_review
    finally:
        os.chdir(cwd)
    return triage_review.dup_check(sb, row, exclude_id)


def _publish_now(rid):
    """승인한 글 하나를 바로 공개한다(2026-12-05 운영자 «공개 승인하면 바로 승인하면 되지, 다음 회차에 공개 하도록 하지 말고»).
    정기 실행의 승인 후보 공개와 같은 검증(날짜·원문 링크·중복·포스터)을 publish_verified --ids 로 거친다. 마지막 줄을 돌려준다"""
    import subprocess
    here = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    today = datetime.now().astimezone().date()
    p = subprocess.run([sys.executable, os.path.join(here, "tools", "publish_verified.py"), "--ids", rid,
                        today.isoformat(), (today + timedelta(days=60)).isoformat()],
                       cwd=here, capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env={**os.environ, "PYTHONIOENCODING": "utf-8"})
    lines = [x for x in p.stdout.strip().splitlines() if x.strip()]
    summary = next((x for x in reversed(lines) if "발행" in x), lines[-1] if lines else "")
    return summary or ("공개 실패: " + (p.stderr.strip().splitlines() or ["알 수 없음"])[-1])


def cmd_approve_review(a):
    """허락을 받은 «동의 필요» 글을 공개 승인하고(content.publish_approved_at) 바로 공개한다.
    승인 전에 중복을 먼저 본다: 공개 행사·공개 전 수집분·이미 승인한 글과 같으면 승인하지 않고 «중복»으로 닫는다.
    같은 장소·같은 기간 행사만 있으면(이름은 글에 없음) 승인하지 않고 알려 준다 — 부른 쪽이 견줘 보고 다른 행사면 --not-same
    (2026-12-05 운영자 «먼저 중복 확인하고 승인하도록»). 공개는 publish_verified 가 날짜·원문 링크·중복·포스터를 확인한 뒤 한다.
    --no-publish 면 승인만 하고 공개는 다음 정기 실행에 맡긴다."""
    code = _code(a.post_url)
    if not code:
        fail("인스타 게시물 주소가 아니다: " + a.post_url)
    sb = _sb()
    rows = sb.table("raw_posts").select("id,status,source_url,content").eq("status", "REVIEW")         .ilike("source_url", f"%{code}%").execute().data or []
    if len(rows) != 1:
        fail(f"대기함(REVIEW)에서 맞는 글이 {len(rows)}개다(1개여야 승인한다)")
    r = rows[0]
    c = dict(r.get("content") or {})
    if c.get("publish_approved_at"):
        out({"ok": True, "already": True, "raw_id": r["id"], "approved_at": c["publish_approved_at"]})
    d = _dup_check(sb, r, exclude_id=r["id"])
    now = datetime.now().astimezone().isoformat()
    if d.get("dup_of"):
        c.update({"review_reason": "published_same" if d["against"] == "event" else "pending_same",
                  "review_note": f"승인 전 중복 검사: «{d['dup_of']}»와 같은 행사({ {'event': '공개 행사', 'collected': '공개 전 수집분', 'approved': '이미 승인한 글'}[d['against']] })"})
        c.setdefault("admin_notes", []).append({"at": now, "by": "approve-review", "text": "[처리] 승인 전 중복 검사로 중복 — " + c["review_note"],
                                                "bucket": c.get("review_bucket")})
        sb.table("raw_posts").update({"status": "DUPLICATE", "content": c}).eq("id", r["id"]).eq("status", "REVIEW").execute()
        out({"ok": True, "approved": False, "duplicate_of": d["dup_of"], "against": d["against"], "raw_id": r["id"]})
    if d.get("same_place") and not a.not_same:
        # 같은 장소·같은 기간 행사가 이미 있다(이름은 글에 없음). 사람 판단으로 넘기지 않는다(2026-12-05 운영자 «중복검사를 먼저 해서
        # 사람판단으로 오는거 아니야?») — 부른 쪽(Claude 회차)이 그 행사와 견줘 정한다: 같은 행사면 중복으로 닫고, 다르면 --not-same
        out({"ok": True, "approved": False, "same_place": d["same_place"], "raw_id": r["id"],
             "next": "같은 행사면: update 로 닫지 말고 «python tools/screen_review.py --find» 로 행사 id 를 찾아 중복 처리 · 다른 행사면 같은 명령에 --not-same 을 붙여 다시"})
    c["publish_approved_at"] = now
    c["publish_approved_by"] = a.by
    sb.table("raw_posts").update({"content": c}).eq("id", r["id"]).execute()
    published = "다음 정기 실행이 공개(--no-publish)" if a.no_publish else _publish_now(r["id"])
    out({"ok": True, "raw_id": r["id"], "title": c.get("title"), "bucket": c.get("review_bucket"),
         "approved_at": c["publish_approved_at"], "same_place": d.get("same_place"), "publish": published})


def _self(*args):
    """이 도구의 다른 명령을 한 번 부르고 결과(JSON 한 줄)를 돌려준다. out/fail 이 프로세스를 끝내므로 따로 띄운다"""
    import subprocess
    p = subprocess.run([sys.executable, os.path.abspath(__file__), *args], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", env={**os.environ, "PYTHONIOENCODING": "utf-8"})
    line = (p.stdout.strip().splitlines() or [""])[-1]
    try:
        return json.loads(line)
    except ValueError:
        return {"ok": False, "error": (line or p.stderr.strip()[-300:] or "결과 없음")}


def cmd_dm_replies(a):
    """DM 답 여러 건을 한 번에 기록한다(2026-12-08 운영자 «왜 이렇게 오래걸려? 그냥 전체 대화를 읽고 어떻게 응답할지 결정 하면 되잖아»).
    DM 1건마다 update dm → approve-review → update dm(event_id) → ask-mark 를 따로 부르던 것을 한 번에.
    records: JSON 배열(또는 그 JSON 파일 경로). 줄마다
      {"account": "@계정", "post_url": "<허락을 물은 게시물>",       ← dm 줄을 찾는 열쇠(post_url 없으면 계정만으로, 그 계정 줄이 1개여야)
       "status": "yes|no|posted|…"(없으면 상태는 그대로), "reply": "<받은 글>", "set": {덧붙일 칸},
       "approve": true(기본: status=yes 면 대기함 승인·공개), "not_same": false}
    status=yes 면 standing=false·consent=temporary·replied_at 를 함께 적고, 승인·공개 뒤 공개 행사 번호(event_id)도 적는다.
    status=yes|no 면 대기함 «동의 필요» 표시(ask-mark)도 맞춘다. 한 줄이 실패해도 나머지는 계속한다."""
    src = a.records
    recs = json.load(open(src, encoding="utf-8")) if os.path.isfile(src) else json.loads(src)
    now = datetime.now().astimezone().isoformat(timespec="seconds")
    results = []
    for rec in recs:
        acc, url, st = rec.get("account"), rec.get("post_url"), rec.get("status")
        res = {"account": acc, "post_url": url}
        match = {"account": acc, **({"post_url": url} if url else {})}
        sets = dict(rec.get("set") or {})
        if rec.get("reply"):
            sets["reply"] = rec["reply"]
        if st:
            sets["status"] = st
            sets.setdefault("replied_at", now)
        if st == "yes":
            sets.update({"standing": False, "consent": "temporary"})
        if sets:
            r = _self("update", "dm", "--match", json.dumps(match, ensure_ascii=False), "--set", json.dumps(sets, ensure_ascii=False))
            res["dm"] = "ok" if r.get("ok") else r.get("error")
            if not r.get("ok"):
                results.append(res)
                continue
        if st == "yes" and url and rec.get("approve", True):
            r = _self("approve-review", url, "--by", "허락DM", *(["--not-same"] if rec.get("not_same") else []))
            res["approve"] = {k: r.get(k) for k in ("ok", "approved", "already", "duplicate_of", "same_place", "publish", "error", "title") if r.get(k) is not None}
            if r.get("raw_id"):
                try:
                    ev = _sb().table("events").select("id,title").eq("raw_post_id", r["raw_id"]).limit(1).execute().data or []
                except Exception as e:  # noqa: BLE001
                    ev, res["event_error"] = [], str(e)
                if ev:
                    _self("update", "dm", "--match", json.dumps(match, ensure_ascii=False), "--set", json.dumps({"event_id": ev[0]["id"]}))
                    res["event_id"] = ev[0]["id"]
        if st in ("yes", "no") and url:
            r = _self("ask-mark", url, "--account", acc or "", "--status", st)
            res["ask_mark_rows"] = r.get("rows", r.get("error"))
        results.append(res)
    out({"ok": all(x.get("dm") in (None, "ok") for x in results), "n": len(results), "results": results})


def highlight_name(ev):
    """행사 → 프로필 하이라이트 이름. 하이라이트는 «피카란? · 부산 공연 · 부산 전시 · 경남 공연 · 경남 전시» 다섯 개뿐이다
    (2026-12-08 운영자 «피카란? 부산공연, 부산전시, 경남공연, 경남전시» — 12/7 의 지역 × 7분야를 줄임).
    지역: region 부산 → 부산, 나머지 → 경남. 공연(클래식·음악·연극 등 공연 갈래 모두) → 공연, 전시 → 전시.
    행사·축제·체험은 하이라이트에 넣지 않는다(None)"""
    region = "부산" if (ev.get("region") or "").startswith("부산") else "경남"
    cat = ev.get("category") or ""
    if cat == "전시":
        return f"{region} 전시"
    if cat == "공연":
        return f"{region} 공연"
    return None


def cmd_highlights(a):
    """스토리에 올린 행사마다 넣을 하이라이트 이름. --digest <날짜> 면 그날 앞장 스토리(digest_stories.json)의 행사 순서대로.
    끝난 행사(event_date_end 가 오늘 전)는 ended=true — 하이라이트에 넣지 않고, 이미 있으면 뺀다"""
    ids = list(a.event_ids or [])
    if a.digest:
        dp = os.path.join(BASE, "digest_stories.json")
        for r in (json.load(open(dp, encoding="utf-8")) if os.path.exists(dp) else []):
            if r.get("date") == a.digest:
                ids += [i for i in r.get("event_ids") or [] if i not in ids]
    if not ids:
        fail("행사 번호가 없다(event_id 들 또는 --digest <날짜>)")
    rows = _sb().table("events").select("id,title,region,category,subcategory,event_date_end").in_("id", ids).execute().data or []
    by = {r["id"]: r for r in rows}
    today = datetime.now().astimezone().date().isoformat()
    items = []
    for i in ids:
        ev = by.get(i)
        if not ev:
            items.append({"event_id": i, "error": "행사 없음"})
            continue
        items.append({"event_id": i, "title": ev.get("title"), "highlight": highlight_name(ev),  # None = 넣지 않음(행사·축제·체험)
                      "ended": bool(ev.get("event_date_end") and str(ev["event_date_end"])[:10] < today)})
    groups = {}
    for it in items:
        if it.get("highlight") and not it["ended"]:
            groups.setdefault(it["highlight"], []).append(it["title"])
    out({"ok": True, "items": items, "groups": groups})


def cmd_add_consent(a):
    """인스타에서 찾은 허락 DM 대상 글을 대기함 «동의 필요»에 넣는다(운영자 2026-11-29 «dm 보낼 대상은 동의필요로 가는 거잖아» → «바꿔»).
    DM 을 보내기 전에 부른다. 그래야 모든 DM 대상이 한 목록(동의 필요)에 모이고, 허락을 받으면 approve-review 로 같은 길을 간다.
    이미 raw_posts 에 있으면 새로 넣지 않는다: REVIEW 의 사람 판단·미분류는 동의 필요로 옮기고, 그 밖(공개 후보·공개됨·중복·거절·만료)은 그대로 두고 알린다."""
    code = _code(a.post_url)
    if not code:
        fail("인스타 게시물 주소가 아니다: " + a.post_url)
    for d in (a.start, a.end):
        if not re.match(r"^20\d\d-\d\d-\d\d$", d or ""):
            fail("날짜는 YYYY-MM-DD 로: " + str(d))
    if a.end < a.start:
        fail("끝나는 날이 시작일보다 앞이다")
    acc = norm(a.account).lstrip("@")
    url = f"https://www.instagram.com/p/{code}/"
    now = datetime.now().astimezone().isoformat()
    sb = _sb()
    have = sb.table("raw_posts").select("id,status,content").ilike("source_url", f"%{code}%").execute().data or []
    if have:
        r = have[0]
        c = dict(r.get("content") or {})
        bucket = c.get("review_bucket")
        if r["status"] == "REVIEW" and bucket in (None, "", "human"):
            c.update({"review_bucket": "consent", "review_reason": "small_needs_consent", "review_bucket_at": now,
                      "review_note": "허락 DM 대상(인스타 작업이 옮김)"})
            sb.table("raw_posts").update({"content": c}).eq("id", r["id"]).execute()
            out({"ok": True, "raw_id": r["id"], "moved": f"{bucket or '미분류'} → consent"})
        out({"ok": True, "raw_id": r["id"], "exists": True, "status": r["status"], "bucket": bucket,
             "note": {"consent": "이미 동의 필요에 있음", "candidate": "공개 후보(허락 없이 앱 공개 가능)"}.get(bucket)
             or ("이미 앱에 공개됨" if r["status"] == "PUBLISHED" else "대기함 밖(" + r["status"] + ") — 바꾸지 않음")})
    row = {
        "source": "인스타그램", "source_id": f"ig_{code}_0", "source_url": url, "image_urls": [], "status": "REVIEW",
        "content": {
            "title": a.title, "description": a.text or "",
            "ai_suggestion": {"role": a.role, "account": acc, "author": acc, "category": a.category, "venue": a.venue or "",
                              "region": a.region or "", "date_start": a.start, "date_end": a.end, "date_parsed": True,
                              "image_only": False, "poster_url": f"https://www.instagram.com/p/{code}/media/?size=l",
                              "extracted_by": "insta_dm_target"},
            "review_bucket": "consent", "review_reason": "small_needs_consent", "review_bucket_at": now,
            "review_note": "허락 DM 대상(인스타 작업이 넣음)"},
    }
    # 넣기 전에 중복부터(2026-12-05 운영자 «먼저 중복 확인하고 승인하도록»): 이미 공개됐거나 공개 전 수집분·승인한 글과 같으면
    # 대기함에 넣지 않는다 — 넣으면 허락 DM 을 보내고 승인까지 한 뒤에야 중복이 드러난다(12/4 어컴퍼니 〈파괴의 숭고〉)
    d = _dup_check(sb, row)
    if d.get("dup_of"):
        out({"ok": True, "added": False, "duplicate_of": d["dup_of"], "against": d["against"],
             "note": "이미 있는 행사 — 넣지 않음, 허락 DM 도 보내지 않는다"})
    if d.get("same_place") and not a.not_same:
        # 같은 장소·같은 기간 행사가 있다(이름은 글에 없음). 사람 판단에 넣지 않고 부른 쪽이 정한다: 같은 행사면 넣지 않고, 다르면 --not-same
        out({"ok": True, "added": False, "same_place": d["same_place"],
             "next": "그 행사와 같은 행사면 넣지 않는다(책갈피 result «이미 있음») · 다른 행사면 같은 명령에 --not-same 을 붙여 다시"})
    res = sb.table("raw_posts").insert(row).execute()
    rid = res.data[0]["id"]
    # 관리자 카드에 포스터가 보이게 바로 저장소로 옮긴다(store_review_posters 첫머리: 손으로 넣은 직후 --ids 로)
    import subprocess
    here = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    p = subprocess.run([sys.executable, os.path.join(here, "tools", "store_review_posters.py"), "--apply", "--ids", rid],
                       cwd=here, capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env={**os.environ, "PYTHONIOENCODING": "utf-8"})
    last = (p.stdout.strip().splitlines() or [""])[-1]
    out({"ok": True, "raw_id": rid, "added": True, "bucket": row["content"]["review_bucket"], "poster": last})


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("summary").set_defaults(f=cmd_summary)
    p = sub.add_parser("candidates"); p.add_argument("--n", type=int, default=12); p.set_defaults(f=cmd_candidates)
    p = sub.add_parser("recent-texts"); p.add_argument("--days", type=int, default=7); p.set_defaults(f=cmd_recent_texts)
    sub.add_parser("approved").set_defaults(f=cmd_approved)
    sub.add_parser("posted-ids").set_defaults(f=cmd_posted_ids)
    p = sub.add_parser("can-post"); p.add_argument("event_id"); p.set_defaults(f=cmd_can_post)
    p = sub.add_parser("allow-post"); p.add_argument("event_id"); p.add_argument("--by", required=True); p.set_defaults(f=cmd_allow_post)
    p = sub.add_parser("recent-sources"); p.add_argument("--days", type=int, default=SOURCE_GAP_DAYS); p.add_argument("--account", default="")
    p.set_defaults(f=cmd_recent_sources)
    sub.add_parser("threads-today").set_defaults(f=cmd_threads_today)
    sub.add_parser("standing").set_defaults(f=cmd_standing)
    p = sub.add_parser("publish-contacts"); p.set_defaults(f=cmd_publish_contacts)
    p = sub.add_parser("ask-mark"); p.add_argument("url"); p.add_argument("--status", choices=["sent", "yes", "no"], default="sent")
    p.add_argument("--channel", default="DM"); p.add_argument("--account", default=""); p.set_defaults(f=cmd_ask_mark)
    p = sub.add_parser("template"); p.add_argument("key", help="permission_dm | permission_thanks | partners_followup | all"); p.set_defaults(f=cmd_template)
    p = sub.add_parser("standing-due"); p.add_argument("--n", type=int, default=3); p.add_argument("--days", type=int, default=30)
    p.set_defaults(f=cmd_standing_due)
    p = sub.add_parser("standing-visited"); p.add_argument("account"); p.add_argument("--found", type=int, default=0)
    p.set_defaults(f=cmd_standing_visited)
    p = sub.add_parser("post-done"); p.add_argument("url"); p.set_defaults(f=cmd_post_done)
    p = sub.add_parser("bookmarks-new"); p.add_argument("codes", nargs="+"); p.set_defaults(f=cmd_bookmarks_new)
    p = sub.add_parser("find-ask"); p.add_argument("account"); p.set_defaults(f=cmd_find_ask)
    p = sub.add_parser("liked-recently"); p.add_argument("account"); p.set_defaults(f=cmd_liked_recently)
    p = sub.add_parser("liked-many"); p.add_argument("accounts", nargs="+"); p.set_defaults(f=cmd_liked_many)
    p = sub.add_parser("add-many"); p.add_argument("file", choices=list(REQUIRED)); p.add_argument("records")
    p.set_defaults(f=cmd_add_many)
    p = sub.add_parser("last-check"); p.add_argument("--set", help="처리한 회차 이름(예: 11/24 2차)"); p.set_defaults(f=cmd_last_check)
    p = sub.add_parser("has-account"); p.add_argument("file", choices=["candidates", "engaged", "dm", "feedback"])
    p.add_argument("account"); p.set_defaults(f=cmd_has_account)
    p = sub.add_parser("known"); p.add_argument("accounts", nargs="+"); p.set_defaults(f=cmd_known)
    p = sub.add_parser("discovered"); p.add_argument("--date"); p.set_defaults(f=cmd_discovered)
    p = sub.add_parser("claim"); p.add_argument("kind", choices=["account", "event", "story"]); p.add_argument("key")
    p.add_argument("--by", required=True); p.set_defaults(f=cmd_claim)
    p = sub.add_parser("add"); p.add_argument("file", choices=list(REQUIRED)); p.add_argument("record")
    p.set_defaults(f=cmd_add)
    p = sub.add_parser("mark-used"); p.add_argument("account"); p.set_defaults(f=cmd_mark_used)
    p = sub.add_parser("withdraw"); p.add_argument("account"); p.add_argument("--reply", required=True, help="받은 철회 글")
    p.set_defaults(f=cmd_withdraw)
    p = sub.add_parser("update"); p.add_argument("file", choices=["dm", "engaged", "candidates", "posted", "feedback"])  # feedback: 11/30 지어 적은 계정을 바로잡으려고
    p.add_argument("--match", required=True); p.add_argument("--set", required=True); p.set_defaults(f=cmd_update)
    p = sub.add_parser("consent-queue"); p.add_argument("--n", type=int, default=40); p.set_defaults(f=cmd_consent_queue)
    p = sub.add_parser("add-consent"); p.add_argument("post_url"); p.add_argument("--account", required=True)
    p.add_argument("--title", required=True); p.add_argument("--start", required=True); p.add_argument("--end", required=True)
    p.add_argument("--venue", default=""); p.add_argument("--region", default=""); p.add_argument("--category", default="행사")
    p.add_argument("--role", default="group", choices=["group", "artist"]); p.add_argument("--text", default="")
    p.add_argument("--not-same", action="store_true", help="같은 장소·같은 기간 행사가 있지만 다른 행사임을 확인했다")
    p.set_defaults(f=cmd_add_consent)
    p = sub.add_parser("highlights"); p.add_argument("event_ids", nargs="*"); p.add_argument("--digest", help="그날 앞장 스토리 날짜(YYYY-MM-DD)")
    p.set_defaults(f=cmd_highlights)
    p = sub.add_parser("dm-replies"); p.add_argument("records", help="JSON 배열 또는 그 파일 경로"); p.set_defaults(f=cmd_dm_replies)
    p = sub.add_parser("approve-review"); p.add_argument("post_url"); p.add_argument("--by", required=True)
    p.add_argument("--no-publish", action="store_true", help="승인만 하고 공개는 다음 정기 실행에")
    p.add_argument("--not-same", action="store_true", help="같은 장소·같은 기간 행사가 있지만 다른 행사임을 확인했다")
    p.set_defaults(f=cmd_approve_review)
    a = ap.parse_args()
    if not os.path.isdir(BASE):
        fail("데이터 폴더 없음: " + BASE)
    a.f(a)


if __name__ == "__main__":
    main()
