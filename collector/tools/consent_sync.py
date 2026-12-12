"""허락 기록(docs/insta/dm.json 의 status yes·posted)을 출처(DB whitelist)의 동의 단계에 맞춘다.

운영자 2026-12-06 «협약신청 / 댓글로 받은 허락이 26개 밖에 안돼?» → «채워».
관리자 «협약 신청 › 댓글로 받은 허락»은 whitelist.consent 를 세는데, 「반응」이 허락 답을 받으면 dm.json·대기함에만 적고
출처의 동의 단계는 바꾸지 않아 81곳 가운데 26곳만 보였다(27곳은 출처에 있는데 «없음», 16곳은 출처에 없음).

규칙(2026-11-28 운영자 «확정은 협약을 맺은 곳만 상시동의고, 댓글은 모두 임시동의»):
- 출처에 있고 동의 단계가 none 이면 temporary 로(consent_at = 처음 허락한 날, 근거 = 허락한 행사·경로).
- 출처에 없으면 인스타 출처로 새로 넣고 temporary 로. 지역은 근거 글의 시·군 이름으로 tools/fill_source_region.py 가 채운다.
- 이미 temporary·standing·withdrawn 이면 건드리지 않는다(상시는 협약에서만, 철회는 운영자 몫). 철회한 계정(dm.json withdrawn)은 넣지 않는다.
- 협약(앱 /partners 확정, partner_agreements.status=confirmed)의 인스타 계정은 상시(standing)로 맞춘다 — 출처에 없으면 넣고,
  none·temporary 면 standing 으로(withdrawn 은 운영자 몫이라 그대로). 2026-12-12 운영자 «협약이 왜 24개 밖에 없어 30개 넘을텐데»:
  협약 확인 때 그 계정이 출처에 아직 없으면 관리자 화면이 동의 단계를 못 바꿨고(«출처에 추가한 뒤 골라 주세요» 안내만),
  뒤에 이 도구가 DM 허락으로 temporary 로 넣어 확정 36곳 중 11곳이 상시 목록(standing-due·자동 공개)에서 빠졌다.
- 아직 안 올린 허락(status yes)의 대기함 글(raw_posts)에 consent_ask=yes 를 적는다 — 관리자 «인스타 업로드 대기열 › ② 허락 받음·카드 아직»이
  이 칸을 읽는다(raw_plan).

사용(collector 폴더, PYTHONIOENCODING=utf-8)
  python tools/consent_sync.py                 무엇을 바꿀지 보기만
  python tools/consent_sync.py --apply         DB 에 쓴다
  python tools/consent_sync.py --apply --account @계정   그 계정만(insta_state.py 가 허락을 적을 때 부른다)
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import insta_state as st  # noqa: E402

YES = ("yes", "posted")
CLOSED = ("REJECTED", "DUPLICATE", "EXPIRED")


def handle(v):
    s = str(v or "").strip().lower().rstrip("/")
    return s.split("instagram.com/")[-1].lstrip("@").split("?")[0]


def permitted(dm, only=None):
    """허락한 계정 → {date(처음 허락한 날), events, channels, name}. 철회한 계정은 뺀다"""
    gone = {handle(a) for a in st._withdrawn_accounts(dm)}
    out = {}
    for r in dm:
        h = handle(r.get("account"))
        if not h or h in gone or r.get("status") not in YES or (only and h != only):
            continue
        o = out.setdefault(h, {"date": r.get("date") or "", "events": [], "channels": set(), "name": r.get("name")})
        if r.get("date") and (not o["date"] or r["date"] < o["date"]):
            o["date"] = r["date"]
        if r.get("event") and r["event"] not in o["events"]:
            o["events"].append(r["event"])
        o["channels"].add("댓글" if r.get("channel") == "comment" else "DM")
        o["name"] = o["name"] or r.get("name")
    return out


def evidence(p):
    ev = " · ".join(p["events"][:3]) + (f" 외 {len(p['events']) - 3}건" if len(p["events"]) > 3 else "")
    return f"그 행사만: {ev} — 피카 {'·'.join(sorted(p['channels']))}({p['date'][5:].replace('-', '/')})에 허락 답장(docs/insta/dm.json status=yes)"


def plan(sb, perm):
    rows = []
    start = 0
    while True:
        part = sb.table("whitelist").select("id,value,consent").eq("type", "instagram").range(start, start + 999).execute().data or []
        rows += part
        if len(part) < 1000:
            break
        start += 1000
    wl = {}
    for r in rows:
        wl.setdefault(handle(r["value"]), r)
    upd, ins, keep = [], [], []
    for h, p in sorted(perm.items()):
        r = wl.get(h)
        if r is None:
            ins.append({"type": "instagram", "value": f"https://www.instagram.com/{h}/", "name": p["name"] or h,
                        "auto_publish": False, "schedule": "daily", "score_detail": "허락 받은 계정: " + " · ".join(p["events"][:3]),
                        "consent": "temporary", "consent_at": p["date"] or None, "consent_evidence": evidence(p)})
        elif r["consent"] == "none":
            upd.append((r["id"], h, {"consent": "temporary", "consent_at": p["date"] or None, "consent_evidence": evidence(p)}))
        else:
            keep.append((h, r["consent"]))
    return upd, ins, keep, wl


def agreement_handles(a):
    """협약 신청 한 줄의 인스타 계정들 — insta_handle 과 official_url 의 instagram.com/계정 둘 다(다르면 둘 다). 화면 agreementHandle 과 같은 규칙"""
    import re
    out = []
    d = (a.get("insta_handle") or "").strip().lstrip("@").lower()
    if d:
        out.append(handle(d))
    m = re.search(r"instagram\.com/@?([A-Za-z0-9._]+)", a.get("official_url") or "", re.I)
    if m and m.group(1).lower() not in ("p", "reel", "reels", "explore", "stories"):
        out.append(m.group(1).lower())
    return [h for i, h in enumerate(out) if h and h not in out[:i]]


def partner_plan(sb, wl, only=None):
    """확정 협약 계정을 상시로 맞출 목록 → (update [(id, handle, patch)], insert [row], keep [(handle, consent)])"""
    agr = sb.table("partner_agreements").select("id,org_name,insta_handle,official_url,terms_version,handled_at,created_at") \
        .eq("status", "confirmed").execute().data or []
    upd, ins, keep = [], [], []
    for a in agr:
        ev = f"사이트 협약 신청 {a['id'][:8]} 확인({a.get('terms_version') or ''})"   # 관리자 화면 switchConsent 와 같은 근거 문구
        at = str(a.get("handled_at") or a.get("created_at") or "")[:10] or None
        for h in agreement_handles(a):
            if only and h != only:
                continue
            r = wl.get(h)
            if r is None:
                ins.append({"type": "instagram", "value": f"https://www.instagram.com/{h}/", "name": a.get("org_name") or h,
                            "auto_publish": False, "schedule": "daily", "score_detail": f"상시동의: 앱 협약 «{a.get('org_name')}»",
                            "consent": "standing", "consent_at": at, "consent_evidence": ev})
                wl[h] = {"id": None, "value": h, "consent": "standing"}
            elif r.get("consent") in ("none", "temporary", None):
                upd.append((r["id"], h, {"consent": "standing", "consent_at": at, "consent_evidence": ev}))
                r["consent"] = "standing"
            else:
                keep.append((h, r.get("consent")))
    return upd, ins, keep


def raw_plan(sb, dm, only=None):
    """허락(dm.json status=yes, 아직 안 올린 것)을 받은 글의 대기함 줄(raw_posts)에 consent_ask=yes 가 없으면 적을 목록.
    운영자 2026-12-06 «① 허락 받음·카드 아직 칸이 PC 허락 기록까지 보이게» → «고쳐». 관리자 대기열 그 칸(12/9부터 ②)은 raw_posts.content.consent_ask
    만 읽는데, 「반응」이 DM 답을 dm.json 에만 적으면(ask-mark 를 거치지 않으면) 그 칸에 안 보였다(12/6 허락 9건 가운데 1건만 보임).
    찾는 길: 줄의 event_id → events.raw_post_id, 게시물 주소 코드 → raw_posts.source_url. 이미 yes 인 줄·철회 계정은 건드리지 않는다."""
    gone = {handle(a) for a in st._withdrawn_accounts(dm)}
    out, seen = [], set()
    for r in dm:
        h = handle(r.get("account"))
        if r.get("status") != "yes" or r.get("posted_url") or not h or h in gone or (only and h != only):
            continue
        ids = []
        if r.get("event_id"):
            ev = sb.table("events").select("raw_post_id").eq("id", r["event_id"]).execute().data or []
            ids += [e["raw_post_id"] for e in ev if e.get("raw_post_id")]
        code = st._code(r.get("post_url"))
        rows = []
        if ids:
            rows += sb.table("raw_posts").select("id,status,content").in_("id", ids).execute().data or []
        if code:
            rows += sb.table("raw_posts").select("id,status,content").ilike("source_url", f"%{code}%").execute().data or []
        for x in rows:
            if x["id"] in seen or x.get("status") in CLOSED:  # 닫힌 글은 ① 칸이 보지 않는다
                continue
            seen.add(x["id"])
            prev = (x.get("content") or {}).get("consent_ask") or {}
            if prev.get("status") == "yes":
                continue
            out.append((x, {"status": "yes", "channel": "comment" if r.get("channel") == "comment" else "DM", "account": "@" + h,
                            "first_at": prev.get("first_at") or r.get("partners_dm", "")[:10] or r.get("date"),
                            "at": r.get("at") or r.get("date"), "from": "docs/insta/dm.json"}))
    return out


def sync(apply=False, only=None):
    sb = st._sb()
    dm = st.load("dm")
    only = handle(only) if only else None
    upd, ins, keep, wl = plan(sb, permitted(dm, only))
    # 협약 맞추기는 DM 허락 반영 뒤 결과(wl) 위에서 — 같은 회차에 temporary 로 새로 넣을 계정도 standing 으로 덮는다
    for row in ins:
        wl.setdefault(handle(row["value"]), {"id": None, "value": row["value"], "consent": row["consent"], "_new": row})
    p_upd, p_ins, p_keep = partner_plan(sb, wl, only)
    for _, h, patch in p_upd:   # 이번에 넣을 temporary 줄이면 넣을 줄 자체를 standing 으로
        new = wl.get(h, {}).get("_new")
        if new:
            new.update(patch)
    p_upd = [u for u in p_upd if u[0]]
    marks = raw_plan(sb, dm, only)
    if apply:
        for wid, _, patch in upd:
            sb.table("whitelist").update(patch).eq("id", wid).eq("consent", "none").execute()
        for row in ins + p_ins:
            sb.table("whitelist").insert(row).execute()
        for wid, _, patch in p_upd:   # 협약 → 상시(none·temporary 만, 철회는 건드리지 않는다)
            sb.table("whitelist").update(patch).eq("id", wid).in_("consent", ["none", "temporary"]).execute()
        for x, ask in marks:
            c = dict(x.get("content") or {})
            c["consent_ask"] = ask
            sb.table("raw_posts").update({"content": c}).eq("id", x["id"]).execute()
    return {"apply": apply, "updated": [h for _, h, _ in upd], "inserted": [handle(r["value"]) for r in ins],
            "unchanged": len(keep), "unchanged_by_consent": {c: sum(1 for _, x in keep if x == c) for c in {x for _, x in keep}},
            "partners": {"to_standing": [h for _, h, _ in p_upd], "inserted": [handle(r["value"]) for r in p_ins],
                         "unchanged": {c: sum(1 for _, x in p_keep if x == c) for c in {x for _, x in p_keep}}},
            "raw_marked": [{"id": x["id"], "account": a["account"], "title": (x.get("content") or {}).get("title")} for x, a in marks]}


if __name__ == "__main__":
    args = sys.argv[1:]
    acc = args[args.index("--account") + 1] if "--account" in args else None
    print(json.dumps(sync(apply="--apply" in args, only=acc), ensure_ascii=False))
