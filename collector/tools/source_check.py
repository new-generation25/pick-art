"""출처(whitelist) 점검표 — 주간·월간 출처 확인용 (2026-11-29 운영자 «일주일 단위나 한 달 단위로 출처 확인»).

인스타 오전 회차가 매일 출처를 다시 열지 않도록, 정기 수집이 이미 남긴 기록만 읽어 «손볼 출처»를 뽑는다.
브라우저를 쓰지 않고, DB·출처 설정을 바꾸지 않는다(읽기만).

읽는 곳:
  - DB whitelist(type instagram·webpage·naver_blog, consent, paused_reason, field, region, created_at)
  - .cache/insta_visits.json   정기 인스타 수집이 계정을 마지막으로 읽은 시각
  - DB raw_posts(source 인스타그램) content.ai_suggestion.account · created_at  계정별 마지막 행사 후보

사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/source_check.py [--weekly | --monthly]
  --weekly  (기본) 7일 넘게 못 읽은 계정 · 새로 넣은 계정 · 분야·지역별 수
  --monthly 위 + 30일 넘게 행사 후보가 없는 계정(정리 후보) · 협약(상시 동의) 계정 상태
출력은 사람이 읽는 몇 줄 + 마지막 줄 JSON 요약.
"""
import json
import os
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")

KST = timezone(timedelta(hours=9))


def handle_of(url):
    return (url or "").rstrip("/").split("/")[-1].lower()


def all_rows(q, size=1000):
    out, start = [], 0
    while True:
        rows = q.range(start, start + size - 1).execute().data or []
        out += rows
        if len(rows) < size:
            return out
        start += size


def main(argv):
    monthly = "--monthly" in argv
    from database import Database
    sb = Database().supabase
    now = datetime.now(KST)
    wl = all_rows(sb.table("whitelist").select("type,value,name,consent,paused_reason,field,region,created_at").order("id"))
    insta = [w for w in wl if w["type"] == "instagram" and not w.get("paused_reason") and w.get("consent") != "withdrawn"]
    visits = json.load(open(".cache/insta_visits.json", encoding="utf-8")) if os.path.exists(".cache/insta_visits.json") else {}
    last_cand = {}
    for r in all_rows(sb.table("raw_posts").select("collected_at,content->ai_suggestion->>account").eq("source", "인스타그램").order("id")):
        acc = (r.get("account") or "").lstrip("@").lower()
        if acc and (r.get("collected_at") or "") > last_cand.get(acc, ""):
            last_cand[acc] = r["collected_at"]

    def age_days(iso):
        if not iso:
            return None
        t = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        if t.tzinfo is None:
            t = t.replace(tzinfo=KST)
        return (now - t).days

    stale = sorted(((handle_of(w["value"]), age_days(visits.get(handle_of(w["value"])))) for w in insta),
                   key=lambda x: -(x[1] if x[1] is not None else 9999))
    stale = [(h, d) for h, d in stale if d is None or d > 7]
    fresh = [handle_of(w["value"]) for w in insta if (age_days(w.get("created_at")) or 999) <= 7]
    field = Counter(w.get("field") or "분야 없음" for w in insta)
    region = Counter(w.get("region") or "지역 모름" for w in insta)
    paused = [w for w in wl if w.get("paused_reason")]

    print(f"📋 출처 점검 ({now:%Y-%m-%d %H:%M} 한국 시간) — 인스타 출처 {len(insta)}곳 · 멈춘 출처 {len(paused)}곳")
    print(f"• 7일 넘게 정기 수집이 못 읽은 인스타 계정 {len(stale)}곳" + (": " + ", ".join(f"@{h}({'없음' if d is None else str(d) + '일'})" for h, d in stale[:10]) if stale else ""))
    print(f"• 지난 7일 새로 넣은 계정 {len(fresh)}곳" + (": " + ", ".join("@" + h for h in fresh[:10]) if fresh else ""))
    print("• 분야: " + " · ".join(f"{k} {v}" for k, v in field.most_common()))
    print("• 지역: " + " · ".join(f"{k} {v}" for k, v in region.most_common(12)))
    summary = {"insta": len(insta), "paused": len(paused), "stale_7d": len(stale), "new_7d": len(fresh),
               "field": dict(field), "region": dict(region)}
    if monthly:
        quiet = [handle_of(w["value"]) for w in insta
                 if (age_days(w.get("created_at")) or 0) > 30
                 and (age_days(last_cand.get(handle_of(w["value"]))) or 9999) > 30]
        standing = [w for w in insta if w.get("consent") == "standing"]
        print(f"• 30일 넘게 행사 후보가 없는 계정 {len(quiet)}곳 (정리 후보 — 바꾸지 않고 운영자에게 제안)" + (": " + ", ".join("@" + h for h in quiet[:20]) if quiet else ""))
        for w in standing:
            h = handle_of(w["value"])
            print(f"• 협약 @{h}: 마지막으로 읽음 {age_days(visits.get(h))}일 전 · 마지막 행사 후보 {age_days(last_cand.get(h))}일 전")
        summary.update({"quiet_30d": len(quiet), "quiet_list": quiet,
                        "standing": {handle_of(w["value"]): {"read_days": age_days(visits.get(handle_of(w["value"]))),
                                                               "cand_days": age_days(last_cand.get(handle_of(w["value"])))}
                                     for w in standing}})
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv[1:])
