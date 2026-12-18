"""그날 피드에 올린 게시물들의 첫 장 파일을 골라 준다(스토리로 한 장씩 넘겨 보게 올릴 것).

2026-12-01 운영자 지시 «오늘 올린 게시물들 첫장 모아서 스토리 게시해. 이것 2회차때 매일 하도록 등록해»,
«스토리는 한장씩 넘길수 있게 해야지», «새로 만들 필요가 없고. 골라서 올리기만 하면 되잖아».
그래서 새 이미지를 만들지 않는다. 피드에 올린 첫 장(jpeg_for_api/<slug>_01.jpg)을 그대로 Meta Business Suite
스토리 만들기에 한 번에 넣어(최대 10개) 한 장씩 넘겨 보는 스토리로 올린다. 2회차(16시 pick-art-insta-check)가 한다.

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8):
  python tools/make_daily_digest_story.py                 오늘(한국 시간) 피드의 첫 장 파일 목록
  python tools/make_daily_digest_story.py --date 2026-12-01
  python tools/make_daily_digest_story.py --record         올린 뒤 docs/insta/digest_stories.json 에 기록

- 대상: docs/insta/posted.json 에서 posted_at 이 그날이고 format 이 story 가 아닌 줄(피드), 올린 순서대로.
  DB 업로드 대기열(insta_queue)의 그날 게시함 피드 줄도 합친다(Business Suite 예약 게시는 posted.json 에 없다).
  예약 시각이 아직 안 된 피드는 고르지 않고 "later" 에 제목만 준다.
- 전날 16시 이후에 올라간 피드(그날 2회차보다 늦은 예약 게시)도 앞에 붙여 고른다(items 의 "carried_from" 에 전날 날짜).
  전날·오늘 digest_stories.json 에 이미 있는 행사는 뺀다.
- 첫 장: docs/insta/<날짜>/facts/*.json 중 event_id 가 같은 facts 의 slug 로 jpeg_for_api/<slug>_01.jpg 를 찾는다(모든 날짜 폴더).
- 같은 날 이미 스토리로 올린 행사(digest_stories.json 그날 frames 줄의 event_ids)는 뺀다. 그래서 같은 날 두 번 돌려도
  새로 올린 피드만 나온다(2026-12-02 운영자가 낮에 추가 발행분을 먼저 스토리로 올리게 함 → 16시는 남은 것만).
  --only <event_id,...> 를 주면 그 행사만 고른다. 한 번에 최대 10장(스토리 만들기 한도).
- 출력: 한 줄 JSON {"ok", "date", "files": [...절대 경로], "items": [...], "missing": [...]}.
  그날 피드가 없거나 파일을 하나도 못 찾으면 {"ok": false, ...}(종료 코드 0 — 2회차는 이 단계만 건너뛴다).
"""
import argparse
import glob
import json
import os
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
INSTA = os.path.join(ROOT, "docs", "insta")
KST = timezone(timedelta(hours=9))


def queue_feed_rows(day: str, now: datetime) -> tuple:
    """DB 업로드 대기열(insta_queue)에서 그날 게시함(posted) 피드 줄. (지금까지 올라간 줄, 아직 예약 시각이 안 된 제목).
    Business Suite 예약으로 올린 피드는 posted.json 에 적히지 않아 12/14~16 앞장 스토리가 «피드 0건»으로 빠졌다
    (2026-12-18 운영자 «네, 고쳐»). 예약 줄의 posted_at 은 예약 시각이라, 아직 안 된 것은 스토리로 먼저 올리지 않는다.
    DB 를 못 읽으면 ([], []) — posted.json 만으로 고른다."""
    try:
        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        sys.path.insert(0, here)
        from dotenv import load_dotenv
        load_dotenv(os.path.join(here, ".env.local"))
        from database import Database
        start = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=KST)
        rows = (Database().supabase.table("insta_queue").select("event_id,title,posted_at,posted_url")
                .eq("kind", "feed").eq("status", "posted")
                .gte("posted_at", start.isoformat()).lt("posted_at", (start + timedelta(days=1)).isoformat())
                .execute().data or [])
    except Exception:
        return [], []
    live, later = [], []
    for r in rows:
        if not r.get("event_id"):
            continue
        at = datetime.fromisoformat(str(r["posted_at"]).replace("Z", "+00:00")).astimezone(KST)
        row = {"event_id": r["event_id"], "title": r.get("title"), "post_url": r.get("posted_url"),
               "posted_at": at.isoformat(timespec="seconds")}
        (live if at <= now else later).append(row)
    return live, [r["title"] for r in later]


def feed_rows(day: str, now: datetime = None) -> tuple:
    """(그날 피드 줄, 아직 예약 시각이 안 된 피드 제목). posted.json 과 DB 대기열을 event_id 로 합친다."""
    now = now or datetime.now(KST)
    rows = json.load(open(os.path.join(INSTA, "posted.json"), encoding="utf-8"))
    out = [r for r in rows if r.get("format") != "story" and str(r.get("posted_at", "")).startswith(day)]
    seen = {r.get("event_id") for r in out}
    live, later = queue_feed_rows(day, now)
    out += [r for r in live if r["event_id"] not in seen]
    return sorted(out, key=lambda r: r["posted_at"]), later


def facts_index() -> tuple:
    """(event_id → facts, raw_id → facts). 허락 카드는 events 공개 전에 만들어 event_id 가 비고 raw_id 만 있는 일이 많다
    (2026-12-02 16시 회차가 12건 중 3건만 찾음) → raw_id 로도 찾는다."""
    idx, by_raw = {}, {}
    for f in glob.glob(os.path.join(INSTA, "*", "facts", "*.json")):
        try:
            j = json.load(open(f, encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(j, dict):
            continue
        if j.get("event_id"):
            idx.setdefault(j["event_id"], []).append((f, j))
        if j.get("raw_id"):
            by_raw.setdefault(j["raw_id"], []).append((f, j))
    return idx, by_raw


def raw_ids_of(event_ids: list) -> dict:
    """events.raw_post_id 를 DB 에서 읽는다(event_id → raw_post_id). 못 읽으면 빈 dict."""
    if not event_ids:
        return {}
    try:
        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        sys.path.insert(0, here)
        from dotenv import load_dotenv
        load_dotenv(os.path.join(here, ".env.local"))
        from database import Database
        rows = Database().supabase.table("events").select("id,raw_post_id").in_("id", event_ids).execute().data
        return {r["id"]: r["raw_post_id"] for r in rows if r.get("raw_post_id")}
    except Exception:
        return {}


def first_slide(facts_path: str, slug: str) -> str:
    day_dir = os.path.dirname(os.path.dirname(facts_path))
    hits = glob.glob(os.path.join(day_dir, "**", "jpeg_for_api", f"{slug}_01.jpg"), recursive=True)
    return os.path.abspath(hits[0]) if hits else ""


def storied(day: str) -> set:
    path = os.path.join(INSTA, "digest_stories.json")
    rows = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else []
    return {e for r in rows if r.get("date") == day and r.get("frames") for e in r.get("event_ids", [])}


CARRY_FROM_HOUR = 16  # 2회차(16시) 뒤에 올라간 전날 피드는 다음 날 2회차가 함께 올린다


def carried_rows(day: str) -> list:
    """전날 16시 이후에 올라간(대개 Business Suite 예약) 피드 — 그날 2회차보다 늦어 앞장 스토리에서 빠졌던 것.
    2026-12-18 운영자 «네, 그렇게 해»(16시 이후 예약 피드는 다음 날 2회차가 함께 올린다)."""
    prev = (datetime.strptime(day, "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d")
    rows, _ = feed_rows(prev, datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=KST))
    out = []
    for r in rows:
        at = datetime.fromisoformat(str(r["posted_at"]).replace("Z", "+00:00")).astimezone(KST)
        if at.hour >= CARRY_FROM_HOUR:
            out.append(dict(r, carried_from=prev))
    return out


def pick(day: str, only=None) -> dict:
    prev = (datetime.strptime(day, "%Y-%m-%d") - timedelta(days=1)).strftime("%Y-%m-%d")
    done = storied(day) | storied(prev)  # 전날 몫을 오늘 기록해도, 오늘 두 번 돌려도 같은 행사를 다시 고르지 않는다
    feed, later = feed_rows(day)
    feed = carried_rows(day) + feed
    rows, seen = [], set()
    for r in feed:
        if r["event_id"] in done or r["event_id"] in seen or (only and r["event_id"] not in only):
            continue
        seen.add(r["event_id"])
        rows.append(r)
    if not rows:
        return {"ok": False, "date": day, "error": "그날 스토리로 올릴 피드 없음(피드 없음 또는 모두 이미 스토리로 올림)",
                "later": later}
    idx, by_raw = facts_index()
    raws = raw_ids_of([r["event_id"] for r in rows if r["event_id"] not in idx])
    items, missing = [], []
    for r in rows:
        found = ""
        # 같은 행사 카드가 여러 날짜 폴더에 있으면 올린 날 이전 중 가장 최근 폴더(실제로 올린 카드)를 쓴다
        cands = sorted(idx.get(r["event_id"]) or by_raw.get(raws.get(r["event_id"], ""), []), key=lambda x: os.path.basename(os.path.dirname(os.path.dirname(x[0]))), reverse=True)
        cands = [c for c in cands if os.path.basename(os.path.dirname(os.path.dirname(c[0]))) <= day] or cands
        for fpath, j in cands:
            found = first_slide(fpath, j.get("slug") or os.path.splitext(os.path.basename(fpath))[0])
            if found:
                break
        if found:
            it = {"file": found, "title": r.get("title"), "post_url": r.get("post_url"), "event_id": r["event_id"]}
            if r.get("carried_from"):
                it["carried_from"] = r["carried_from"]
            items.append(it)
        else:
            missing.append(r.get("title"))
    if not items:
        return {"ok": False, "date": day, "error": "첫 장 파일을 못 찾음", "missing": missing, "later": later}
    items = items[:10]
    return {"ok": True, "date": day, "files": [it["file"] for it in items], "items": items, "missing": missing,
            "later": later}


def record(day: str, only=None):
    """올린 뒤 docs/insta/digest_stories.json 에 한 줄. posted.json 스토리 줄은 행사 하나(UUID)만 받고
    같은 날 피드와 겹치면 막히므로, 첫 장 모음 스토리는 이 파일에 따로 둔다(그날 이미 있으면 안 쓴다)."""
    path = os.path.join(INSTA, "digest_stories.json")
    rows = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else []
    p = pick(day, only)
    if not p["ok"]:
        print(json.dumps(p, ensure_ascii=False))
        return
    rows.append({"date": day, "posted_at": datetime.now(KST).isoformat(timespec="seconds"),
                 "frames": len(p["files"]), "event_ids": [it["event_id"] for it in p["items"]],
                 "files": [os.path.relpath(f, ROOT).replace("\\", "/") for f in p["files"]],
                 "post_url": "https://www.instagram.com/stories/picka.news/", "facebook_story": True,
                 "facebook_link": "장마다 https://picka.news/events/<event_id>"})
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(rows, fh, ensure_ascii=False, indent=1)
    print(json.dumps({"ok": True, "recorded": rows[-1]}, ensure_ascii=False))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=datetime.now(KST).strftime("%Y-%m-%d"))
    ap.add_argument("--record", action="store_true", help="스토리를 올린 뒤 digest_stories.json 에 기록만 한다")
    ap.add_argument("--only", default="", help="쉼표로 나눈 event_id — 그 행사만 고른다")
    a = ap.parse_args()
    only = {x.strip() for x in a.only.split(",") if x.strip()} or None
    if a.record:
        return record(a.date, only)
    print(json.dumps(pick(a.date, only), ensure_ascii=False))


if __name__ == "__main__":
    main()
