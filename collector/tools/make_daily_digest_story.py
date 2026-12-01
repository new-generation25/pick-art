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
- 첫 장: docs/insta/<날짜>/facts/*.json 중 event_id 가 같은 facts 의 slug 로 jpeg_for_api/<slug>_01.jpg 를 찾는다(모든 날짜 폴더).
- 출력: 한 줄 JSON {"ok", "date", "files": [...절대 경로], "items": [...], "missing": [...]}.
  그날 피드가 없거나 파일을 하나도 못 찾으면 {"ok": false, ...}(종료 코드 0 — 2회차는 이 단계만 건너뛴다).
"""
import argparse
import glob
import json
import os
from datetime import datetime, timedelta, timezone

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
INSTA = os.path.join(ROOT, "docs", "insta")
KST = timezone(timedelta(hours=9))


def feed_rows(day: str) -> list:
    rows = json.load(open(os.path.join(INSTA, "posted.json"), encoding="utf-8"))
    out = [r for r in rows if r.get("format") != "story" and str(r.get("posted_at", "")).startswith(day)]
    return sorted(out, key=lambda r: r["posted_at"])


def facts_index() -> dict:
    idx = {}
    for f in glob.glob(os.path.join(INSTA, "*", "facts", "*.json")):
        try:
            j = json.load(open(f, encoding="utf-8"))
        except Exception:
            continue
        if isinstance(j, dict) and j.get("event_id"):
            idx.setdefault(j["event_id"], []).append((f, j))
    return idx


def first_slide(facts_path: str, slug: str) -> str:
    day_dir = os.path.dirname(os.path.dirname(facts_path))
    hits = glob.glob(os.path.join(day_dir, "**", "jpeg_for_api", f"{slug}_01.jpg"), recursive=True)
    return os.path.abspath(hits[0]) if hits else ""


def pick(day: str) -> dict:
    rows = feed_rows(day)
    if not rows:
        return {"ok": False, "date": day, "error": "그날 피드 게시 없음"}
    idx = facts_index()
    items, missing = [], []
    for r in rows:
        found = ""
        # 같은 행사 카드가 여러 날짜 폴더에 있으면 올린 날 이전 중 가장 최근 폴더(실제로 올린 카드)를 쓴다
        cands = sorted(idx.get(r["event_id"], []), key=lambda x: os.path.basename(os.path.dirname(os.path.dirname(x[0]))), reverse=True)
        cands = [c for c in cands if os.path.basename(os.path.dirname(os.path.dirname(c[0]))) <= day] or cands
        for fpath, j in cands:
            found = first_slide(fpath, j.get("slug") or os.path.splitext(os.path.basename(fpath))[0])
            if found:
                break
        if found:
            items.append({"file": found, "title": r.get("title"), "post_url": r.get("post_url"), "event_id": r["event_id"]})
        else:
            missing.append(r.get("title"))
    if not items:
        return {"ok": False, "date": day, "error": "첫 장 파일을 못 찾음", "missing": missing}
    return {"ok": True, "date": day, "files": [it["file"] for it in items], "items": items, "missing": missing}


def record(day: str):
    """올린 뒤 docs/insta/digest_stories.json 에 한 줄. posted.json 스토리 줄은 행사 하나(UUID)만 받고
    같은 날 피드와 겹치면 막히므로, 첫 장 모음 스토리는 이 파일에 따로 둔다(그날 이미 있으면 안 쓴다)."""
    path = os.path.join(INSTA, "digest_stories.json")
    rows = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else []
    if any(r.get("date") == day and r.get("frames") for r in rows):
        print(json.dumps({"ok": False, "date": day, "error": "그날 모음 스토리 기록이 이미 있음"}, ensure_ascii=False))
        return
    p = pick(day)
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
    a = ap.parse_args()
    if a.record:
        return record(a.date)
    print(json.dumps(pick(a.date), ensure_ascii=False))


if __name__ == "__main__":
    main()
