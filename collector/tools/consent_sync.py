"""허락 기록(docs/insta/dm.json 의 status yes·posted)을 출처(DB whitelist)의 동의 단계에 맞춘다.

운영자 2026-12-06 «협약신청 / 댓글로 받은 허락이 26개 밖에 안돼?» → «채워».
관리자 «협약 신청 › 댓글로 받은 허락»은 whitelist.consent 를 세는데, 「반응」이 허락 답을 받으면 dm.json·대기함에만 적고
출처의 동의 단계는 바꾸지 않아 81곳 가운데 26곳만 보였다(27곳은 출처에 있는데 «없음», 16곳은 출처에 없음).

규칙(2026-11-28 운영자 «확정은 협약을 맺은 곳만 상시동의고, 댓글은 모두 임시동의»):
- 출처에 있고 동의 단계가 none 이면 temporary 로(consent_at = 처음 허락한 날, 근거 = 허락한 행사·경로).
- 출처에 없으면 인스타 출처로 새로 넣고 temporary 로. 지역은 근거 글의 시·군 이름으로 tools/fill_source_region.py 가 채운다.
- 이미 temporary·standing·withdrawn 이면 건드리지 않는다(상시는 협약에서만, 철회는 운영자 몫). 철회한 계정(dm.json withdrawn)은 넣지 않는다.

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
    return upd, ins, keep


def sync(apply=False, only=None):
    sb = st._sb()
    upd, ins, keep = plan(sb, permitted(st.load("dm"), handle(only) if only else None))
    if apply:
        for wid, _, patch in upd:
            sb.table("whitelist").update(patch).eq("id", wid).eq("consent", "none").execute()
        for row in ins:
            sb.table("whitelist").insert(row).execute()
    return {"apply": apply, "updated": [h for _, h, _ in upd], "inserted": [handle(r["value"]) for r in ins],
            "unchanged": len(keep), "unchanged_by_consent": {c: sum(1 for _, x in keep if x == c) for c in {x for _, x in keep}}}


if __name__ == "__main__":
    args = sys.argv[1:]
    acc = args[args.index("--account") + 1] if "--account" in args else None
    print(json.dumps(sync(apply="--apply" in args, only=acc), ensure_ascii=False))
