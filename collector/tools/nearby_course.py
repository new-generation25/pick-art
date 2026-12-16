"""동네 반나절 코스 후보 — 한 지점 둘레에서 그날(또는 기간) 열린 행사를 거리순으로 뽑는다(읽기만 한다).

콘텐츠 질 개선안 2순위 «동네 반나절 코스»(docs/plan/content_quality_execution_2026-12-17.md «F»).
거리는 공간 좌표(venues.lat/lng) 사이의 직선 거리다. 걷는 시간은 직선 거리 × 1.3 ÷ 분당 67m 로 어림한 «추정»이라,
코스로 내기 전에 지도에서 실제 길을 확인하고 그 값을 쓴다. 좌표가 없는 공간의 행사는 «좌표 없음»으로 따로 준다.

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8)
  python tools/nearby_course.py --venue 회현동소극장 --from 2026-12-19 --to 2026-12-20 [--km 1.5]
  python tools/nearby_course.py --lat 35.23 --lng 128.88 --from 2027-02-07 [--to 2027-02-08]
출력: 한 줄 JSON(가까운 순 행사 목록, 거리 m·걷기 추정 분, 공간·기간·분야·무료·허락 여부는 넣지 않음)
"""
import argparse
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from database import Database  # noqa: E402


def meters(a_lat, a_lng, b_lat, b_lng) -> float:
    r = 6371000
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp, dl = p2 - p1, math.radians(b_lng - a_lng)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--venue", help="가운데로 삼을 공간 이름(일부)")
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lng", type=float)
    ap.add_argument("--from", dest="d1", required=True)
    ap.add_argument("--to", dest="d2")
    ap.add_argument("--km", type=float, default=1.5)
    a = ap.parse_args()
    d2 = a.d2 or a.d1
    sb = Database().supabase
    if a.venue:
        vs = sb.table("venues").select("id,name,lat,lng,address").ilike("name", f"%{a.venue}%").execute().data or []
        vs = [v for v in vs if v.get("lat") and v.get("lng")]
        if not vs:
            print(json.dumps({"ok": False, "error": f"좌표 있는 공간을 못 찾음: {a.venue}"}, ensure_ascii=False))
            sys.exit(1)
        center = {"name": vs[0]["name"], "lat": vs[0]["lat"], "lng": vs[0]["lng"], "address": vs[0].get("address")}
    elif a.lat is not None and a.lng is not None:
        center = {"name": "지정 좌표", "lat": a.lat, "lng": a.lng}
    else:
        ap.error("--venue 또는 --lat/--lng 가 필요합니다")
    evs = sb.table("events").select("id,title,category,venue,venue_id,event_date_start,event_date_end,is_free") \
        .eq("status", "PUBLISHED").lte("event_date_start", d2).limit(5000).execute().data or []
    evs = [e for e in evs if (e.get("event_date_end") or e["event_date_start"]) >= a.d1]
    vids = list({e["venue_id"] for e in evs if e.get("venue_id")})
    vmap = {}
    for i in range(0, len(vids), 200):
        for v in sb.table("venues").select("id,name,lat,lng").in_("id", vids[i:i + 200]).execute().data or []:
            vmap[v["id"]] = v
    near, nocoord = [], []
    for e in evs:
        v = vmap.get(e.get("venue_id"))
        if not v or v.get("lat") is None:
            continue
        m = meters(center["lat"], center["lng"], v["lat"], v["lng"])
        if m <= a.km * 1000:
            near.append({"event_id": e["id"], "title": e["title"], "category": e.get("category"), "venue": v["name"],
                         "dates": [e["event_date_start"], e.get("event_date_end")], "free": e.get("is_free"),
                         "m": round(m), "walk_min_est": round(m * 1.3 / 67)})
    near.sort(key=lambda x: x["m"])
    print(json.dumps({"ok": True, "center": center, "range": [a.d1, d2], "km": a.km, "n": len(near), "events": near,
                      "note": "거리는 직선, 걷기 분은 추정(×1.3, 분당 67m). 코스에 쓰기 전 지도에서 실제 길 확인"},
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
