"""인스타 업로드 대기열(DB insta_queue) — PC 쪽: 카드 올리기·자동 배정·그날 게시분·게시 결과 (specs/032-insta-upload-queue).

운영자 2026-12-05 «인스타 업로드 대기열 기능을 피카에 넣어 거기서 검토하고 배정할수 있도록», 미배정은 «자동 배정, 바꿀 수 있게».
운영자는 관리자 «인스타 › 업로드 대기열»에서 날짜·순서·캡션을 바꾸고 보류·반려한다. 운영자가 손댄 줄(assigned_by ≠ auto)은
자동 배정이 옮기지 않는다.

자동 배정 규칙: 피드 하루 8건(2026-12-02) · 스토리 하루 5건 · 같은 출처 계정 피드 7일에 1건(2026-12-05) ·
행사 끝나는 날 뒤로는 배정 안 함(못 들어가면 hold + 사유) · 급한 순(끝나는 날 → 시작일 → 만든 순).

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8)
  python tools/insta_queue.py push <queue.json> [--slug s1,s2]   카드 그림을 저장소에 올리고 대기열에 넣은 뒤 자동 배정
  python tools/insta_queue.py backfill                            지난 7일 게시(posted.json)를 posted 줄로 옮긴다(한 번)
  python tools/insta_queue.py arrange [--after-run]               자동 배정을 다시 맞춘다(--after-run: 오늘 게시가 끝났으면 내일부터)
  python tools/insta_queue.py today [--date YYYY-MM-DD] [--download]  예약할 줄(운영자가 승인하고 «예약 등록하기»까지 누른 줄만) — 회차가 schedule 만 예약으로 건다. 승인만 한 줄은 not_requested 에 제목만 준다(예약하지 않고 시각도 바꾸지 않음). feed·story(바로 올림)는 늘 비어 있다(2026-12-21).
                                                                  부를 때 시각이 지났거나 붙어 있는 승인 줄을 2시간 간격으로 다시 놓고 DB 에 적는다(respaced).
                                                                  승인 안 된 그날 줄(queued)은 unapproved 에 제목만 준다(올리지 않음, 보고용).
                                                                  2026-12-06 운영자 «승인한 줄만 게시» — 12/6 호랑소가 대기열에 들어간 지 13분 만에 승인 없이 올라갔다.
                                                                  --download: 카드 그림을 .cache/insta_queue/<id>/ 에 받아 card_files 로 준다
                                                                  올릴 시각(planned_time)을 정한 승인 줄은 schedule 에 따로 준다(앞날 것 포함, schedule_at) —
                                                                  Business Suite 예약 게시로 건다(2026-12-09 운영자 «업로드 시간도 설정할수 있도록»).
  python tools/insta_queue.py prepare <id>                      올리기 직전 한 줄: DB 를 다시 읽어 승인 여부·지금 캡션·카드 파일을 준다.
                                                                  카드가 오전 뒤에 바뀌었으면 새로 받는다(cards_changed:true). ok:false 면 올리지 않는다.
                                                                  2026-12-06 무필무묵이 미리 받아 둔 옛 카드로 올라가 지우고 다시 올렸다.
                                                                  mode: 늘 schedule(schedule_at 으로 Business Suite 예약). 바로 올리지 않는다
  python tools/insta_queue.py mark <id> --posted <게시 주소> | --skipped <사유> | --scheduled
                                                                  --scheduled: Business Suite 예약을 건 뒤(게시함·예약 시각으로 적음, 주소는 올라간 뒤 --posted)
  python tools/insta_queue.py reschedule-info <id> <새 시각 ISO>  «예약 수정» 직전: 바꿀 수 있는지·지금 예약 시각·캡션 첫 줄(ok:false 면 바꾸지 않는다)
  python tools/insta_queue.py rescheduled <id> <새 시각 ISO>      Business Suite 예약 시각을 바꾼 뒤 대기열에 새 시각을 적는다
  python tools/insta_queue.py notes                             메모 칸에 «처리됨» 표시가 없는 줄(운영자 메모·반려 이유·세션 기록) — 회차 «코멘트»가 매번 본다
  python tools/insta_queue.py note-done <id> "<한 일>"           그 줄 메모 끝에 « → [처리됨 M/D] <한 일>» 을 붙인다
                                                                  (2026-12-15 운영자 «넣어» — 대기열 메모가 회차 지시문에 없어 처리되지 않았다)
"""
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "tools"))

TABLE = "insta_queue"
CAP = {"feed": 8, "story": 5}
SOURCE_GAP_DAYS = 7
HORIZON_DAYS = 14          # 오늘부터 이 날수 안에서만 배정한다
LIVE = ("queued", "approved")
POSTABLE = "approved"       # 게시는 운영자가 승인한 줄만(2026-12-06 운영자 «승인한 줄만 게시»)


def _d(x):
    if not x:
        return None
    if isinstance(x, date):
        return x
    return date.fromisoformat(str(x)[:10])


def norm(acc):
    a = (acc or "").strip().lower()
    return a if not a or a.startswith("@") else "@" + a


def arrange(rows, today, ends, history=None, start_day=None):
    """자동 배정. rows: 대기열 줄(dict). ends: {event_id: (start, end)}. history: [(날짜, 출처 계정)] 지난 피드 게시.
    돌려주는 값: [(id, {바꿀 칸})] — 운영자가 손댄 줄·게시/반려 줄은 건드리지 않는다.
    배정할 날이 없으면 status=hold, skipped_reason 에 이유."""
    start_day = start_day or today
    count = {}            # (kind, day) → 배정 수
    used_src = []         # (day, source) 피드 출처 사용(지난 게시 + 고정 줄 + 이번 배정)
    for d, s in history or []:
        if d and s:
            used_src.append((_d(d), norm(s)))
    fixed, keep, movable = [], [], []
    for r in rows:
        st = r.get("status")
        if st in ("posted", "rejected"):
            if st == "posted":
                # 이미 올린 것도 그날 칸을 차지한다(12/5: 오늘 피드가 8건을 넘었는데 새 카드를 오늘로 배정했다)
                pday = _d(r.get("planned_date")) or _d(r.get("posted_at"))
                k = (r.get("kind") or "feed", pday)
                count[k] = count.get(k, 0) + 1
                if r.get("kind", "feed") == "feed":
                    used_src.append((pday, norm(r.get("source_account"))))
            continue
        pd = _d(r.get("planned_date"))
        manual = (r.get("assigned_by") or "auto") != "auto"
        if manual:
            if st in LIVE and pd and pd >= today:
                fixed.append(r)
            continue          # 운영자가 손댄 줄(보류 포함)은 옮기지 않는다
        if st in LIVE and pd and pd >= start_day:
            keep.append(r)    # 이미 앞으로의 날에 자동 배정된 줄은 칸이 남으면 그대로 둔다(매 회차 순서가 흔들리지 않게)
        elif st in LIVE + ("skipped", "hold"):
            movable.append(r)
    for r in fixed:
        k = (r.get("kind") or "feed", _d(r["planned_date"]))
        count[k] = count.get(k, 0) + 1
        if r.get("kind", "feed") == "feed":
            used_src.append((k[1], norm(r.get("source_account"))))
    for r in sorted(keep, key=lambda x: (str(x.get("planned_date")), x.get("slot") or 99)):
        # 그날 칸이 이미 찼거나(게시·운영자 배정이 먼저) 같은 출처가 겹치면 다시 배정한다
        kind = r.get("kind") or "feed"
        k = (kind, _d(r["planned_date"]))
        src = norm(r.get("source_account"))
        clash = kind == "feed" and src and any(us == src and abs((ud - k[1]).days) < SOURCE_GAP_DAYS for ud, us in used_src)
        if count.get(k, 0) >= CAP[kind] or clash:
            movable.append(r)
            continue
        count[k] = count.get(k, 0) + 1
        if kind == "feed" and src:
            used_src.append((k[1], src))

    def urgency(r):
        s, e = ends.get(r.get("event_id"), (None, None))
        e, s = _d(e), _d(s)
        return (e or s or date.max, s or date.max, str(r.get("created_at") or ""))

    out = []
    for r in sorted(movable, key=urgency):
        kind = r.get("kind") or "feed"
        s, e = ends.get(r.get("event_id"), (None, None))
        last = min(_d(e) or date.max, today + timedelta(days=HORIZON_DAYS))
        src = norm(r.get("source_account"))
        got, why = None, "행사가 끝났거나 배정할 날이 없음"
        d = start_day
        while d <= last:
            if count.get((kind, d), 0) >= CAP[kind]:
                why = f"{kind} 하루 {CAP[kind]}건이 끝날 때까지 찼음"
            elif kind == "feed" and src and any(us == src and abs((ud - d).days) < SOURCE_GAP_DAYS for ud, us in used_src):
                why = f"같은 출처 {src} 피드 7일 1건"
            else:
                got = d
                break
            d += timedelta(days=1)
        if got:
            count[(kind, got)] = count.get((kind, got), 0) + 1
            if kind == "feed" and src:
                used_src.append((got, src))
            # 날을 옮겨도 승인은 그대로 둔다(운영자 제작 요청으로 바로 승인된 줄이 자동 배정으로 풀리지 않게, 2026-12-09)
            out.append((r["id"], {"planned_date": got.isoformat(), "slot": count[(kind, got)],
                                  "status": "approved" if r.get("status") == "approved" else "queued",
                                  "assigned_by": "auto", "skipped_reason": None}))
        else:
            out.append((r["id"], {"planned_date": None, "slot": None, "status": "hold", "assigned_by": "auto",
                                  "skipped_reason": "자동 배정 못 함: " + why}))
    return out


# ---------- DB ----------
def _sb():
    from dotenv import load_dotenv
    load_dotenv(os.path.join(HERE, ".env.local"))
    from database import Database
    return Database().supabase


def _rows(sb):
    return sb.table(TABLE).select("*").neq("status", "rejected").limit(2000).execute().data or []


def _ends(sb, ids):
    ids = [i for i in set(ids) if i]
    out = {}
    for i in range(0, len(ids), 200):
        for e in sb.table("events").select("id,event_date_start,event_date_end").in_("id", ids[i:i + 200]).execute().data or []:
            out[e["id"]] = (e.get("event_date_start"), e.get("event_date_end"))
    return out


def _history():
    """지난 7일 피드 게시 출처(posted.json, insta_state.recent-sources 와 같은 기준)"""
    import insta_state as st
    since = (date.today() - timedelta(days=SOURCE_GAP_DAYS)).isoformat()
    src = st._source_of_event()
    out = []
    for r in st.load("posted"):
        if st.is_story(r) or (st.day_of(r) or "") < since:
            continue
        acc = src.get(r.get("event_id")) if r.get("event_id") else None
        if acc:
            out.append((st.day_of(r), acc))
    return out


def run_arrange(sb, after_run=False, today=None):
    today = today or date.today()
    rows = _rows(sb)
    ends = _ends(sb, [r.get("event_id") for r in rows])
    start = today + timedelta(days=1) if after_run else today
    changes = arrange(rows, today, ends, _history(), start)
    now = datetime.now().astimezone().isoformat(timespec="seconds")
    for rid, upd in changes:
        upd["updated_at"], upd["updated_by"] = now, "auto"
        sb.table(TABLE).update(upd).eq("id", rid).eq("assigned_by", "auto").execute()
    held = sum(1 for _, u in changes if u["status"] == "hold")
    return {"arranged": len(changes) - held, "hold": held}


def consent_type(why):
    """can-post 의 why → 동의 종류(관리자 화면 표시·우선순위 판단용, 운영자 12/5 «상시동의, 임시동의, 출처 등 … 같이 표시»)"""
    w = why or ""
    if w.startswith("운영자가 직접 등록"):
        return "manual"          # 운영자 등록
    if w.startswith("운영자 선택"):
        return "operator_pick"   # 운영자 선택(공공 업로드 제안 등)
    if w.startswith("상시 동의"):
        return "standing"        # 상시 동의(/partners 협약 확정)
    return "temporary"           # 임시 동의(DM·댓글 허락, 그 행사 한 건)


def priority_info(ev, today=None):
    """행사 기간으로 «남은 날» 설명을 만든다: 시작 전이면 D-n 시작, 진행 중이면 종료 D-n"""
    today = today or date.today()
    s, e = _d(ev.get("event_date_start")), _d(ev.get("event_date_end")) or _d(ev.get("event_date_start"))
    if s and s > today:
        return f"시작 D-{(s - today).days}", (s - today).days
    if e:
        return (f"오늘 끝남" if e == today else f"진행 중 · 종료 D-{(e - today).days}"), (e - today).days
    return "기간 모름", 999


def upload_cards(sb, files, day, slug):
    """카드 그림을 저장소 posters 버킷 insta-cards/<날짜>/<slug>/NN.jpg 에 올리고 공개 주소 목록을 돌려준다"""
    import re
    # 저장소 경로는 영문·숫자만 받는다(«q1_드리운» → «q1»). 같은 날 같은 앞글자가 겹치지 않게 호출하는 쪽이 행사 번호를 붙인다
    safe = re.sub(r"[^A-Za-z0-9_-]+", "", slug).strip("_-") or "card"
    urls = []
    for i, f in enumerate(files, 1):
        path = f"insta-cards/{day}/{safe}/{i:02d}.jpg"
        with open(f, "rb") as fh:
            sb.storage.from_("posters").upload(path=path, file=fh.read(),
                                                file_options={"content-type": "image/jpeg", "upsert": "true"})
        urls.append(sb.storage.from_("posters").get_public_url(path).rstrip("?"))
    return urls


MAX_CARDS = 20  # 인스타 캐러셀 최대 장수


def card_files(feed_dir, slug):
    """feed_dir/jpeg_for_api 에서 이 행사(slug)의 카드 jpg 만 고른다.
    날짜 폴더 하나에 여러 행사 카드가 함께 있으면(«a1_hehuang_01.jpg», «n3_romance_01.jpg» …) 이름이 «<slug>_» 로 시작하는 것만.
    12/7: 이 거르기가 없어 한 줄에 10개 행사 카드 70장이 올라가 운영자가 «포스터 다름»을 봤다.
    고를 수 없으면(여러 행사가 섞였는데 slug 로 시작하는 파일이 없음) ValueError — 섞인 카드를 올리지 않는다."""
    import re
    jd = os.path.join(feed_dir, "jpeg_for_api")
    if not os.path.isdir(jd):
        return []
    names = sorted(f for f in os.listdir(jd) if f.lower().endswith(".jpg") and "_story" not in f)
    if slug:
        mine = [f for f in names if f.startswith(f"{slug}_")]
        if mine:
            return [os.path.join(jd, f) for f in mine]
    prefixes = {re.sub(r"_?\d+\.jpg$", "", f, flags=re.I) for f in names}
    if len(prefixes) > 1:
        raise ValueError(f"jpeg_for_api 에 여러 행사 카드가 섞여 있고 «{slug}_» 로 시작하는 파일이 없음")
    return [os.path.join(jd, f) for f in names]


def operator_requested(sb, event_id, item=None, perm_why=""):
    """운영자가 이 행사 카드를 만들라고 고른 것인가 — 제작 요청이 곧 승인이다(운영자 2026-12-09 «카드 만들기는 이미 승인한건데 왜 승인 기다림으로 다시 내려간거야»).
    관리자 «카드뉴스 제작»(raw_posts.content.insta_make) · 공개 판단 «인스타 대기열로»(insta_pick) · allow-post(«운영자 선택») · queue.json 의 operator_request:true.
    돌려주는 값: 근거 한 줄(아니면 "")"""
    if item and item.get("operator_request"):
        return str(item.get("operator_request")) if not isinstance(item.get("operator_request"), bool) else "운영자 지시"
    if (perm_why or "").startswith("운영자 선택"):
        return perm_why
    try:
        ev = (sb.table("events").select("raw_post_id").eq("id", event_id).limit(1).execute().data or [{}])[0]
        if not ev.get("raw_post_id"):
            return ""
        c = (sb.table("raw_posts").select("content->insta_make,content->insta_pick").eq("id", ev["raw_post_id"])
             .limit(1).execute().data or [{}])[0]
    except Exception:  # noqa: BLE001  (DB 에 못 닿으면 승인하지 않는다 — 운영자가 ①에서 고른다)
        return ""
    if c.get("insta_make"):
        return f"운영자 «카드뉴스 제작» {str((c['insta_make'] or {}).get('at') or '')[:16]}"
    if c.get("insta_pick"):
        return f"운영자 «인스타 대기열로» {str((c['insta_pick'] or {}).get('at') or '')[:16]}"
    return ""


def push(sb, queue_file, slugs=None, by="제작 세션"):
    import insta_state as st
    q = json.load(open(queue_file, encoding="utf-8"))
    day = os.path.basename(os.path.dirname(os.path.abspath(queue_file)))[:10]
    live = {(r["event_id"], r.get("kind")): r for r in _rows(sb)}
    posted_ids = {r.get("event_id") for r in st.load("posted") if r.get("event_id") and not st.is_story(r)}
    res = {"added": [], "updated": [], "refused": []}
    for item in q:
        if slugs and item.get("slug") not in slugs:
            continue
        if item.get("skipped") or not item.get("event_id"):
            continue
        if item["event_id"] in posted_ids:
            res["refused"].append({"title": item.get("title"), "why": "이미 게시함(posted.json)"})
            continue
        perm = st.post_permission(item["event_id"], sb)
        if not perm.get("ok"):
            res["refused"].append({"title": item.get("title"), "why": perm.get("why")})
            continue
        kind = "story" if item.get("format") == "story" else "feed"
        files = item.get("feed_files") or []
        if not files and item.get("feed_dir"):
            try:
                files = card_files(item["feed_dir"], item.get("slug"))
            except ValueError as e:
                res["refused"].append({"title": item.get("title"), "why": str(e)})
                continue
        if len(files) > MAX_CARDS:
            res["refused"].append({"title": item.get("title"), "why": f"카드 {len(files)}장 — 최대 {MAX_CARDS}장"})
            continue
        slug = item.get("slug") or os.path.basename(item.get("feed_dir") or "") or item["event_id"][:8]
        urls = upload_cards(sb, files, day, f"{slug}_{item['event_id'][:8]}") if files else []
        src = (item.get("consent") or {}).get("account") or (item.get("mentions") or [None])[0] or perm.get("account")
        ev = (sb.table("events").select("event_date_start,event_date_end,source,venue").eq("id", item["event_id"])
              .limit(1).execute().data or [{}])[0]
        when, _left = priority_info(ev)
        row = {"event_id": item["event_id"], "kind": kind, "title": item.get("title"), "region": item.get("region"),
               "source_account": norm(src) or None, "mentions": item.get("mentions") or [], "caption": item.get("caption") or "",
               "card_urls": urls, "why": item.get("why"), "consent_basis": perm.get("why"),
               "consent_type": consent_type(perm.get("why")), "origin": ev.get("source"), "venue": ev.get("venue"),
               "event_start": ev.get("event_date_start"), "event_end": ev.get("event_date_end"),
               "scale": item.get("scale"), "urgency": when, "created_by": by}
        old = live.get((item["event_id"], kind))
        if old and old.get("status") in ("posted",):
            res["refused"].append({"title": item.get("title"), "why": "이미 게시함"})
            continue
        row["updated_at"], row["updated_by"] = datetime.now().astimezone().isoformat(timespec="seconds"), "auto"
        req = operator_requested(sb, item["event_id"], item, perm.get("why"))
        if old:
            if (old.get("assigned_by") or "auto") != "auto":
                row.pop("caption", None)   # 운영자가 손댄 줄(assigned_by ≠ auto)의 캡션은 덮어쓰지 않는다
            if old.get("status") == POSTABLE and urls:
                # 승인한 뒤 카드를 다시 올리면 운영자가 본 것과 올라갈 것이 달라진다 → 다시 승인받는다
                # (카드 주소는 날짜·slug 로 정해져 그림이 바뀌어도 주소가 같을 수 있어 주소로 비교하지 않는다)
                # (2026-12-07 운영자 «포스터가 전혀 다른건데 … 내가 수락한게 아닌것 같은데»: 15:10 승인 뒤 23:01 카드 교체)
                row["status"] = "queued"
                row["note"] = ("승인 풀림: 승인 뒤 카드를 다시 올림 — 바뀐 카드를 보고 다시 승인해 주세요"
                               + (("\n" + old["note"]) if old.get("note") else ""))
                res.setdefault("unapproved", []).append(item.get("title"))
            elif old.get("status") == "queued" and req:
                row.update({"status": POSTABLE, "updated_by": f"제작 요청 승인: {req}"})
                res.setdefault("approved_by_request", []).append(item.get("title"))
            sb.table(TABLE).update(row).eq("id", old["id"]).execute()
            res["updated"].append(item.get("title"))
        else:
            # 운영자가 제작을 요청한 카드는 바로 ③ 승인함, 아니면 ① 승인 기다림
            row.update({"status": POSTABLE if req else "queued", "assigned_by": "auto"})
            if req:
                row["updated_by"] = f"제작 요청 승인: {req}"
                res.setdefault("approved_by_request", []).append(item.get("title"))
            sb.table(TABLE).insert(row).execute()
            res["added"].append(item.get("title"))
    res["arrange"] = run_arrange(sb)
    return res


def backfill(sb, days=SOURCE_GAP_DAYS):
    """대기열 이전에 올린 게시(docs/insta/posted.json, 지난 days 일)를 status=posted 줄로 옮긴다.
    관리자 화면의 «출처 계정 마지막 피드 게시일»과 7일 규칙 경고가 처음부터 맞게(대기열 이전 게시는 «기록 없음»이 됐다)."""
    import insta_state as st
    since = (date.today() - timedelta(days=days)).isoformat()
    src = st._source_of_event()
    have = {(r.get("event_id"), r.get("kind")) for r in _rows(sb)}
    added = []
    for r in st.load("posted"):
        day = st.day_of(r) or ""
        eid = r.get("event_id")
        if day < since or not eid:
            continue
        kind = "story" if st.is_story(r) else "feed"
        if (eid, kind) in have:
            continue
        acc = src.get(eid) or st.post_permission(eid, sb).get("account")
        at = r.get("posted_at") or day
        if len(str(at)) == 10:
            at = f"{at}T12:00:00+09:00"
        elif not re.search(r"(Z|[+-]\d\d:?\d\d)$", str(at)):
            at = f"{at}+09:00"  # posted.json 의 시각은 한국 시각(시간대 없이 적힌 줄이 있다 — UTC 로 들어가 9시간 늦게 보였다, 2026-12-05)
        row = {"event_id": eid, "kind": kind, "title": r.get("title"), "region": r.get("region"), "scale": r.get("scale"),
               "source_account": norm(acc) or None, "status": "posted", "posted_url": r.get("post_url") or r.get("url"),
               "posted_at": at, "planned_date": day, "assigned_by": "auto", "created_by": "기록 옮김(posted.json)",
               "updated_at": datetime.now().astimezone().isoformat(timespec="seconds"), "updated_by": "auto"}
        try:
            sb.table(TABLE).insert(row).execute()
            have.add((eid, kind))
            added.append(r.get("title"))
        except Exception as e:  # noqa: BLE001  (행사가 지워졌거나 같은 줄이 이미 있음)
            print(f"   (옮기지 못함) {r.get('title')}: {str(e)[:80]}")
    return {"backfilled": len(added)}


def download_cards(rows, base=None):
    """게시 단계용: 줄마다 card_urls 를 .cache/insta_queue/<id>/NN.jpg 로 받아 card_files 에 넣는다(게시 브라우저가 올릴 PC 파일).

    받은 주소 목록을 urls.json 에 함께 적어 두고, 다음에 부를 때 DB 의 card_urls 가 그것과 다르면 옛 그림을 지우고 다시 받는다.
    2026-12-06 무필무묵: 11:36 에 받아 둔 카드가 11:53 교체 뒤에도 그대로 남아 12:13 에 옛 포스터로 올라갔다(지우고 다시 올림).
    r["cards_changed"] = True 면 이번에 새 그림으로 바꿔 받은 것이다."""
    import requests
    base = base or os.path.join(HERE, ".cache", "insta_queue")
    for r in rows:
        d = os.path.join(base, r["id"])
        os.makedirs(d, exist_ok=True)
        urls = list(r.get("card_urls") or [])
        man = os.path.join(d, "urls.json")
        try:
            had = json.load(open(man, encoding="utf-8"))
        except (OSError, ValueError):
            had = None
        changed = had is not None and had != urls
        if had != urls:  # 처음 받거나(목록 없음) 카드가 바뀌었다 → 남은 그림을 비우고 새로 받는다
            for fn in os.listdir(d):
                if fn.endswith(".jpg"):
                    os.remove(os.path.join(d, fn))
        files = []
        for i, u in enumerate(urls, 1):
            fn = os.path.join(d, f"{i:02d}.jpg")
            if not os.path.exists(fn):
                resp = requests.get(u, timeout=60)
                if resp.status_code != 200:
                    continue
                with open(fn, "wb") as fh:
                    fh.write(resp.content)
            files.append(fn)
        if len(files) == len(urls):
            json.dump(urls, open(man, "w", encoding="utf-8"), ensure_ascii=False)
        elif os.path.exists(man):
            os.remove(man)  # 덜 받았으면 다음에 처음부터 다시 받는다
        r["card_files"] = files
        r["cards_changed"] = changed
    return rows


def prepare(sb, rid):
    """올리기 직전 한 줄: DB 에서 그 줄을 다시 읽어 지금 상태·캡션·카드를 준다.

    오전에 today --download 로 받아 둔 뒤 운영자·다른 세션이 카드나 캡션을 바꿨거나 승인을 거뒀을 수 있다.
    승인(approved)이 아니거나 운영자가 «예약 등록하기»를 누르지 않았으면 ok:false. 카드가 바뀌었으면 새로 받아 card_files 를 바꾸고 cards_changed:true 를 준다.
    예약 걸기 직전에도 간격을 다시 보고, 시각이 지났으면 새로 잡는다. 바로 올리는 mode=now 는 없다(운영자 2026-12-21) — 잡을 시각이 없으면 ok:false."""
    respace(sb)
    rows = sb.table(TABLE).select("*").eq("id", rid).execute().data or []
    if not rows:
        return {"ok": False, "id": rid, "reason": "대기열에 없는 줄"}
    r = rows[0]
    if r.get("status") != POSTABLE:
        return {"ok": False, "id": rid, "title": r.get("title"), "status": r.get("status"),
                "reason": f"지금 상태가 {r.get('status')} — 승인(approved) 줄만 올린다"}
    if rid not in schedule_requests(sb):
        return {"ok": False, "id": rid, "title": r.get("title"), "reason": "운영자가 «예약 등록하기»를 누르지 않은 카드 — 예약하지 않는다(승인 뒤 시각을 고치는 중일 수 있음)"}
    at = planned_at(r)
    if not at or at < datetime.now(KST) + timedelta(minutes=SCHEDULE_LEAD_MIN):
        return {"ok": False, "id": rid, "title": r.get("title"), "reason": "예약할 시각을 잡지 못함(행사 전 남은 자리가 없음) — 바로 올리지 않는다. 보고에 적고 넘어간다"}
    download_cards([r])
    if len(r["card_files"]) != len(r.get("card_urls") or []) or not r["card_files"]:
        return {"ok": False, "id": rid, "title": r.get("title"), "reason": "카드 그림을 다 받지 못함", "card_files": r["card_files"]}
    return {"ok": True, "id": rid, "title": r.get("title"), "kind": r.get("kind"), "event_id": r.get("event_id"),
            "source_account": r.get("source_account"), "caption": r.get("caption"),
            "card_files": r["card_files"], "cards_changed": r["cards_changed"],
            # 늘 예약이다: Business Suite 에서 schedule_at 으로 예약 게시를 건다
            "mode": "schedule", "schedule_at": at.isoformat()}


KST = timezone(timedelta(hours=9))
SCHEDULE_LEAD_MIN = 20   # Business Suite 예약은 지금부터 이만큼 뒤부터 건다(화면 승인 단추와 같은 값)
DEFAULT_TIME = "11:00"   # 시각을 정하지 않은 카드(운영자 2026-12-09 «시간 설정이 없으면(기본설정 오전11시) 업로드») — 화면과 같은 값


def planned_at(r):
    """planned_date + planned_time(한국 시각, 없으면 기본 11:00) → aware datetime. 날짜가 없으면 None"""
    d, t = r.get("planned_date"), r.get("planned_time") or DEFAULT_TIME
    if not d:
        return None
    return datetime.fromisoformat(f"{str(d)[:10]}T{t}:00").replace(tzinfo=KST)


def split_rows(rows, now):
    """승인 줄을 «예약할 시각이 없는 것»과 «Business Suite 예약으로 걸 것»으로 나눈다(운영자 2026-12-09 «업로드 시간도 설정할수 있도록»).
    rows: 승인(approved) 줄. now: aware datetime. 시각이 없으면 기본 11:00 으로 본다.
    - 그 시각이 지금+SCHEDULE_LEAD_MIN 분 뒤면 schedule(날짜가 내일 이후여도 미리 건다 — 다음 회차가 그 시각 전에 돈다는 보장이 없다)
    - 이미 지났거나 너무 가까운 오늘 줄은 앞의 묶음(late=True). respace 가 새 시각을 못 잡은 것 — 올리지 않고 보고만 한다(2026-12-21)"""
    today = now.astimezone(KST).date().isoformat()
    lead = now + timedelta(minutes=SCHEDULE_LEAD_MIN)
    now_rows, sched = [], []
    for r in rows:
        at = planned_at(r)
        if at and at >= lead:
            sched.append(r)
        elif str(r.get("planned_date") or "")[:10] == today:
            if at:
                r["late"] = True
            now_rows.append(r)
    sched.sort(key=lambda r: planned_at(r))
    return now_rows, sched


# 피드 간격(운영자 2026-12-12 «2시간 간격», 2026-12-21 «시간차를 두고 올려야지. 2시간 정도 기준»).
# 12/13·12/17·12/21 에 11:00 이 지난 승인 줄을 «지금 바로»로 넘겨 4~6건이 5분 간격으로 연달아 올라갔다.
# 운영자 2026-12-21 «내가 올리라고 얘기한적도 없잖아 원래 프로세스는 예약을 등록하는 거잖아» → 바로 올리는 길을 없앴다. 대기열 카드는 예약으로만 올라간다.
FEED_GAP_MIN = 110        # «2시간 정도» — 13:05 에 올렸으면 15:00 은 된다
KEEP_GAP_MIN = 60         # 운영자가 따로 정한 시각은 한 시간 이상만 떨어져 있으면 그대로 둔다
FEED_HOURS = (10, 21)     # 올리는 시각(10시 이전 금지 2026-12-15)
RESLOT_LEAD_MIN = 30      # 새로 잡는 시각은 지금부터 이만큼 뒤(예약 거는 시간 여유)


def schedule_requests(sb, running=True):
    """운영자가 «예약 등록하기»·«예약 한꺼번에 등록»을 누른 대기열 줄 id. 예약은 이 줄만 건다.
    운영자 2026-12-21 «승인하고 넘기구 시간을 수정하려고 했지 … 시간 수정, 예약 등록 후에 올리는 거잖아»
    — 12/21 6건은 이 요청 없이 승인만 된 카드를 회차가 올린 것이다.
    줄마다 마지막 요청만 본다: pending(기다림), running(PC 가 처리 중 — running=False 면 뺀다),
    failed 가운데 PC 로그인이 풀려 시작도 못 해 회차가 대신 하기로 한 것(now_requests.py «대신 처리»). 끝난 요청(done)과 그 밖의 실패는 다시 눌러야 한다."""
    last = {}
    for q in (sb.table("insta_now_requests").select("queue_id,status,result,requested_at").eq("kind", "schedule")
              .order("requested_at", desc=True).limit(500).execute().data or []):
        last.setdefault(q.get("queue_id"), q)
    return {i for i, q in last.items() if i and (q.get("status") == "pending" or (running and q.get("status") == "running")
                                                 or (q.get("status") == "failed" and "대신 처리" in (q.get("result") or "")))}


def space_feed(rows, now, ends, kind="feed", only=None):
    """승인한 카드를 예약할 시각으로 띄운다. rows: 대기열 전체 줄. 돌려주는 값: [(id, {planned_date, planned_time[, slot]})]
    only: 이 id 들만 옮긴다(예약 등록을 누른 줄). 나머지 승인 줄은 운영자가 시각을 고치는 중이라 건드리지 않고 비켜 가지도 않는다. None 이면 승인 줄 모두
    - 아직 남은 시각이고 다른 카드와 한 시간 이상 떨어져 있으면 그대로 둔다
    - 시각이 지났거나(날이 지난 것 포함) 겹치면 급한 순으로 2시간 간격의 새 시각
    - 그날 자리가 없으면 다음 날로(행사 끝나는 날까지, 하루 상한·같은 출처 7일 1건 지킴). 그래도 없으면 한 시간 간격, 그것도 없으면 그대로(올리지 않음)
    피드와 스토리는 따로 센다."""
    now = now.astimezone(KST)
    today = now.date()
    feed = [r for r in rows if (r.get("kind") or "feed") == kind]
    day = {}        # id → 날(하루 건수·같은 출처를 센다)
    taken = []      # 이미 올렸거나 예약한 시각 + 이번에 정한 시각
    for r in feed:
        if r.get("status") == "posted" and r.get("posted_at"):
            at = datetime.fromisoformat(str(r["posted_at"]).replace("Z", "+00:00")).astimezone(KST)
            taken.append(at)
            day[r["id"]] = at.date()
        elif r.get("status") == POSTABLE and r.get("planned_date"):   # 승인 전 줄의 임시 날은 자리를 차지하지 않는다(날짜는 «올라갈 것»에서 정함, 운영자 2026-12-21)
            day[r["id"]] = _d(r["planned_date"])
    src = {r["id"]: norm(r.get("source_account")) for r in feed}

    def urgency(r):
        s, e = ends.get(r.get("event_id"), (None, None))
        s, e = _d(s) or _d(r.get("event_start")), _d(e) or _d(r.get("event_end"))
        near = s if s and s > today else (e or s)
        return ((near - today).days if near else 9999, r.get("slot") or 99, str(r.get("created_at") or ""))

    def free(at, gap):
        return all(abs((at - t).total_seconds()) >= gap * 60 for t in taken)

    def day_ok(r, d):
        others = [i for i, x in day.items() if i != r["id"]]
        if sum(1 for i in others if day[i] == d) >= CAP[kind]:
            return False
        a = src.get(r["id"]) if kind == "feed" else ""
        return not a or not any(src.get(i) == a and abs((day[i] - d).days) < SOURCE_GAP_DAYS for i in others)

    targets = [r for r in feed if r.get("status") == POSTABLE and planned_at(r) and (only is None or r["id"] in only)]
    move, out = [], []
    for r in sorted(targets, key=lambda r: (planned_at(r), urgency(r))):
        at = planned_at(r)
        if at >= now + timedelta(minutes=SCHEDULE_LEAD_MIN) and free(at, KEEP_GAP_MIN):
            taken.append(at)
        else:
            move.append(r)
    for r in sorted(move, key=lambda r: (max(planned_at(r).date(), today), urgency(r))):
        was = planned_at(r).date()
        d0 = max(was, today)
        e = _d(ends.get(r.get("event_id"), (None, None))[1]) or _d(r.get("event_end")) or _d(ends.get(r.get("event_id"), (None, None))[0]) or _d(r.get("event_start"))
        last = min(e or date.max, max(d0, today + timedelta(days=HORIZON_DAYS)))
        got = None
        for gap in (FEED_GAP_MIN, KEEP_GAP_MIN):
            d = d0
            while d <= last and not got:
                if d == was or day_ok(r, d):
                    for h in range(FEED_HOURS[0], FEED_HOURS[1] + 1):
                        at = datetime(d.year, d.month, d.day, h, tzinfo=KST)
                        if at >= now + timedelta(minutes=RESLOT_LEAD_MIN) and free(at, gap):
                            got = at
                            break
                d += timedelta(days=1)
            if got:
                break
        if not got:
            continue
        taken.append(got)
        upd = {"planned_date": got.date().isoformat(), "planned_time": got.strftime("%H:%M")}
        if got.date() != was:
            upd["slot"] = max([x.get("slot") or 0 for x in feed if day.get(x["id"]) == got.date()], default=0) + 1
            r["slot"] = upd["slot"]
        day[r["id"]] = got.date()
        out.append((r["id"], upd))
    return out


def respace(sb, now=None):
    """예약 등록을 누른 승인 줄에 space_feed 를 해 DB 에 적는다(누르지 않은 줄의 시각은 바꾸지 않는다). 바꾼 줄을 [{id, title, from, to}] 로 돌려준다"""
    now = now or datetime.now(KST)
    rows = _rows(sb)
    by = {r["id"]: r for r in rows}
    asked = schedule_requests(sb)
    ok = [r for r in rows if r.get("status") == POSTABLE and r["id"] in asked]
    if not ok:
        return []
    out = []
    ends = _ends(sb, [r.get("event_id") for r in ok])
    for rid, upd in space_feed(rows, now, ends, only=asked) + space_feed(rows, now, ends, "story", only=asked):
        r = by[rid]
        done = (sb.table(TABLE).update({**upd, "updated_at": datetime.now().astimezone().isoformat(timespec="seconds"), "updated_by": "간격 배정"})
                .eq("id", rid).eq("status", POSTABLE).execute().data)
        if done:
            out.append({"id": rid, "title": r.get("title"), "from": f"{r.get('planned_date')} {r.get('planned_time') or DEFAULT_TIME}",
                        "to": f"{upd['planned_date']} {upd['planned_time']}"})
    return out


def today_rows(sb, day=None, download=False, now=None):
    now = now or datetime.now(KST)
    # 오늘 게시분을 줄 때는 먼저 시각을 띄운다(한꺼번에 올라가지 않게). 다른 날을 들여다볼 때는 건드리지 않는다
    respaced = respace(sb, now) if not day or day == now.date() else []
    day = (day or now.date()).isoformat()
    every = (sb.table(TABLE).select("*").eq("planned_date", day).in_("status", list(LIVE)).order("slot").execute().data or [])
    # 앞날 승인 줄도 예약으로 미리 건다(시각이 없으면 기본 11시)
    ahead = (sb.table(TABLE).select("*").gt("planned_date", day).eq("status", POSTABLE)
             .order("planned_date").execute().data or [])
    approved = [r for r in every if r.get("status") == POSTABLE] + ahead
    asked = schedule_requests(sb)
    ready = schedule_requests(sb, running=False)   # PC «지금 요청»이 처리 중인 줄은 회차가 겹쳐 하지 않는다
    not_requested = [{"id": r["id"], "kind": r.get("kind"), "title": r.get("title"), "planned": f"{r.get('planned_date')} {r.get('planned_time') or DEFAULT_TIME}"}
                     for r in approved if r["id"] not in asked]
    no_slot, sched = split_rows([r for r in approved if r["id"] in ready], now)
    if download:
        download_cards(sched)
    # 바로 올리는 묶음은 늘 비어 있다(2026-12-21) — 게시 회차는 schedule 만 예약으로 건다
    feed, story = [], []
    schedule = [dict(r, schedule_at=planned_at(r).isoformat()) for r in sched]
    unapproved = [{"id": r["id"], "kind": r.get("kind"), "title": r.get("title")} for r in every if r.get("status") != POSTABLE]
    # 예약해 둔 게시물 중 시각이 지났는데 주소가 없는 것 — 게시물 주소를 찾아 mark --posted 로 채우고 posted.json 에 적는다
    due = (sb.table(TABLE).select("id,kind,title,event_id,posted_at,scheduled_at").eq("status", "posted").is_("posted_url", "null")
           .not_.is_("scheduled_at", "null").lte("posted_at", now.isoformat()).execute().data or [])
    return {"date": day, "feed": feed, "story": story, "schedule": schedule, "unapproved": unapproved, "scheduled_due": due, "respaced": respaced, "not_requested": not_requested,
            "no_slot": [{"id": r["id"], "kind": r.get("kind"), "title": r.get("title")} for r in no_slot]}


def mark(sb, rid, posted=None, skipped=None, scheduled=False):
    now = datetime.now().astimezone().isoformat(timespec="seconds")
    upd = {"updated_at": now, "updated_by": "게시"}
    if scheduled:
        # Business Suite 예약을 걸었다 → 게시함(posted)으로 두되 posted_at 은 예약 시각, 주소는 올라간 뒤 --posted 로 채운다
        r = (sb.table(TABLE).select("planned_date,planned_time,status").eq("id", rid).execute().data or [{}])[0]
        at = planned_at(r)
        if not at:
            return {"ok": False, "id": rid, "reason": "올릴 시각(planned_time)이 없는 줄 — 예약으로 적을 수 없음"}
        upd.update({"status": "posted", "posted_at": at.isoformat(), "scheduled_at": now})
    elif posted:
        r = (sb.table(TABLE).select("scheduled_at,posted_at").eq("id", rid).execute().data or [{}])[0]
        # 예약해 둔 줄은 예약 시각을 그대로 두고 주소만 채운다
        upd.update({"status": "posted", "posted_url": posted, "posted_at": r.get("posted_at") if r.get("scheduled_at") else now})
    else:
        upd.update({"status": "skipped", "skipped_reason": skipped or "건너뜀"})
    sb.table(TABLE).update(upd).eq("id", rid).execute()
    return upd


def reschedule_check(r, target, now):
    """예약 완료 줄의 예약 시각을 target 으로 바꿀 수 있는가 — 안 되면 이유 글, 되면 None. 순수 함수(테스트한다).
    r: 대기열 줄, target·now: aware datetime. 운영자 2026-12-23 «올라갈것 에서 예약 수정버튼도 만들어»."""
    if r.get("status") != "posted" or not r.get("scheduled_at") or r.get("posted_url"):
        return "예약 완료(아직 안 올라간 예약) 줄이 아님"
    old = r.get("posted_at")
    old = datetime.fromisoformat(str(old).replace("Z", "+00:00")) if old else None
    lead = now + timedelta(minutes=SCHEDULE_LEAD_MIN)
    if not old or old < lead:
        return "지금 예약 시각이 20분 안이거나 지나 바꿀 수 없음"
    if target < lead:
        return "바꿀 시각이 20분 안이거나 지남"
    t = target.astimezone(KST)
    if not (10 <= t.hour <= 21):
        return "바꿀 시각은 10~21시만(운영자 12/15 «10시 이후», 피드 10~21시)"
    if abs((target - old).total_seconds()) < 60:
        return "지금 예약 시각과 같음"
    return None


def reschedule_info(sb, rid, target_iso):
    """«예약 수정» 처리 직전 한 줄: 지금 예약 시각·제목·캡션 첫 줄·첫 장 — Business Suite «예약됨»에서 그 게시물을 찾는 데 쓴다."""
    rows = sb.table(TABLE).select("*").eq("id", rid).execute().data or []
    if not rows:
        return {"ok": False, "id": rid, "reason": "대기열에 없는 줄"}
    r = rows[0]
    target = datetime.fromisoformat(target_iso.replace("Z", "+00:00"))
    why = reschedule_check(r, target, datetime.now(KST))
    if why:
        return {"ok": False, "id": rid, "title": r.get("title"), "reason": why}
    old = datetime.fromisoformat(str(r["posted_at"]).replace("Z", "+00:00")).astimezone(KST)
    return {"ok": True, "id": rid, "title": r.get("title"), "kind": r.get("kind"),
            "old_at": old.isoformat(), "new_at": target.astimezone(KST).isoformat(),
            "caption_head": (r.get("caption") or "").strip().splitlines()[:2],
            "first_card": (r.get("card_urls") or [None])[0]}


def rescheduled(sb, rid, target_iso):
    """Business Suite 에서 예약 시각을 바꾼 뒤 적는다 — 올릴 날·시각과 예약 시각(posted_at)을 새 시각으로."""
    rows = sb.table(TABLE).select("*").eq("id", rid).execute().data or []
    if not rows:
        return {"ok": False, "id": rid, "reason": "대기열에 없는 줄"}
    target = datetime.fromisoformat(target_iso.replace("Z", "+00:00"))
    # 바꾼 뒤에 적으므로 20분 여유는 보지 않고 줄 상태만 본다
    r = rows[0]
    if r.get("status") != "posted" or not r.get("scheduled_at") or r.get("posted_url"):
        return {"ok": False, "id": rid, "reason": "예약 완료(아직 안 올라간 예약) 줄이 아님"}
    t = target.astimezone(KST)
    now = datetime.now().astimezone().isoformat(timespec="seconds")
    upd = {"planned_date": t.date().isoformat(), "planned_time": t.strftime("%H:%M"), "posted_at": t.isoformat(),
           "scheduled_at": now, "updated_at": now, "updated_by": "게시(예약 수정)"}
    sb.table(TABLE).update(upd).eq("id", rid).execute()
    return dict(upd, ok=True, id=rid, old_at=r.get("posted_at"))


NOTE_PREFIX = "✉️ 피카가 본 이유:"  # make_insta_cards.py 캡션 줄 머리와 같아야 한다
NOTE_MAX = 120                       # events.pica_note 칸 길이(specs/009)


def note_from_caption(caption: str) -> str:
    """캡션에서 «✉️ 피카가 본 이유: …» 줄의 글을 꺼낸다. 없으면 빈 글."""
    for line in (caption or "").splitlines():
        s = line.strip()
        if s.startswith(NOTE_PREFIX):
            return s[len(NOTE_PREFIX):].strip()[:NOTE_MAX]
    return ""


def save_pica_note(sb, rid):
    """게시(또는 예약)한 줄의 «피카가 본 이유»를 사이트 칸(events.pica_note)으로 옮긴다 — 칸이 비어 있을 때만.
    운영자가 대기열에서 승인한 캡션이 기준이다(승인 때 고친 글이 그대로 간다). 운영자가 관리자 화면에서 직접 쓴 값은 덮어쓰지 않는다.
    (2026-12-17 콘텐츠 질 개선안 1순위 «피카가 본 이유 한 줄», BRAND_GUIDE 7절)"""
    try:
        r = (sb.table(TABLE).select("event_id,caption,kind").eq("id", rid).limit(1).execute().data or [{}])[0]
        note = note_from_caption(r.get("caption") or "")
        if not note or not r.get("event_id"):
            return None
        ev = (sb.table("events").select("pica_note").eq("id", r["event_id"]).limit(1).execute().data or [{}])[0]
        if (ev.get("pica_note") or "").strip():
            return {"saved": False, "why": "사이트 칸에 이미 값이 있음"}
        sb.table("events").update({"pica_note": note}).eq("id", r["event_id"]).execute()
        return {"saved": True, "note": note}
    except Exception as e:  # 게시 기록은 이미 끝났다 — 칸 옮기기 실패로 게시를 실패로 만들지 않는다
        return {"saved": False, "why": f"오류: {e}"}


def unread_notes(sb):
    rows = (sb.table(TABLE).select("id,status,kind,title,note,updated_at,planned_date").neq("note", "")
            .order("updated_at", desc=True).limit(200).execute().data or [])
    return {"ok": True, "rows": [r for r in rows if r.get("note") and "처리됨" not in r["note"]]}


def note_done(sb, rid, text):
    rows = sb.table(TABLE).select("id,note").eq("id", rid).limit(1).execute().data or []
    if not rows:
        return {"ok": False, "error": "없는 줄"}
    kst = datetime.now(timezone(timedelta(hours=9)))
    note = (rows[0].get("note") or "").rstrip() + f" → [처리됨 {kst.month}/{kst.day}] {text}"
    sb.table(TABLE).update({"note": note}).eq("id", rid).execute()
    return {"ok": True, "id": rid, "note": note}


def main(argv):
    if not argv:
        print(__doc__)
        return
    cmd, rest = argv[0], argv[1:]
    sb = _sb()
    if cmd == "push":
        slugs = rest[rest.index("--slug") + 1].split(",") if "--slug" in rest else None
        out = push(sb, rest[0], slugs)
    elif cmd == "backfill":
        out = backfill(sb)
    elif cmd == "arrange":
        out = run_arrange(sb, after_run="--after-run" in rest)
    elif cmd == "today":
        d = _d(rest[rest.index("--date") + 1]) if "--date" in rest else None
        out = today_rows(sb, d, download="--download" in rest)
    elif cmd == "prepare":
        out = prepare(sb, rest[0])
    elif cmd == "mark":
        rid = rest[0]
        out = mark(sb, rid, posted=rest[rest.index("--posted") + 1] if "--posted" in rest else None,
                   skipped=rest[rest.index("--skipped") + 1] if "--skipped" in rest else None,
                   scheduled="--scheduled" in rest)
    elif cmd == "reschedule-info":
        out = reschedule_info(sb, rest[0], rest[1])
    elif cmd == "rescheduled":
        out = rescheduled(sb, rest[0], rest[1])
    elif cmd == "notes":
        out = unread_notes(sb)
    elif cmd == "note-done":
        out = note_done(sb, rest[0], " ".join(rest[1:]))
    else:
        print(__doc__)
        sys.exit(1)
    print(json.dumps(out, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main(sys.argv[1:])
