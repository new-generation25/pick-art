"""월간 «숫자로 본 이번 달 무대» — 피카 DB에 실린 행사로 한 달을 숫자로 정리한다(읽기만 한다).

콘텐츠 질 개선안 2순위(docs/plan/content_quality_execution_2026-12-17.md «G»). 피카만 가진 데이터로 만드는 콘텐츠다.
숫자는 «피카에 실린 행사» 기준이다 — 부산·경남에서 열린 행사 전부가 아니다. 결과물 머리에 이 한계를 꼭 적는다.

센 것 (그 달에 하루라도 열린 공개(PUBLISHED) 행사 기준)
  - 행사 수: 전체 · 부산/경남 · 분야(공연·전시·축제·행사·체험) · 세부 분야 상위
  - 무료 행사 수와 비율
  - 그 달에 시작한 행사 수, 그 달에 끝난 행사 수
  - 지역: 경남 시군 · 부산 구·군(공간 표 district) 상위
  - 작은 단체(orgs.small) 행사 수 — 단체가 이어진 행사만 셀 수 있다(event_orgs)
  - 그 달에 피카에 새로 실린 행사 수(published_at), 새로 생긴 단체 수(orgs.created_at)
  - 협약 단체 누적(partner_agreements confirmed, 그 달 말까지 처리)

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8)
  python tools/monthly_numbers.py 2026-12 [--until 2026-12-17] [--out ../docs/content/monthly]
  --until: 달이 끝나기 전에 미리 볼 때(그날까지 연 행사만 «시작/끝» 셈, 행사 수는 달 전체 기준 그대로)
출력: <out>/<YYYY-MM>.json 과 .md (한 줄 요약은 표준 출력 JSON)
"""
import argparse
import calendar
import collections
import json
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from database import Database  # noqa: E402

CATS = ["공연", "전시", "축제", "행사", "체험"]
LIMIT_NOTE = "피카에 실린 행사 기준이에요. 부산·경남에서 열린 행사 전부가 아니라, 피카가 공식 출처에서 확인해 실은 것만 셌어요."


def fetch_all(q, page=1000):
    rows, start = [], 0
    while True:
        part = q.range(start, start + page - 1).execute().data or []
        rows += part
        if len(part) < page:
            return rows
        start += page


def month_bounds(ym: str):
    y, m = map(int, ym.split("-"))
    return date(y, m, 1).isoformat(), date(y, m, calendar.monthrange(y, m)[1]).isoformat()


def build(sb, ym: str, until: str = None) -> dict:
    first, last = month_bounds(ym)
    cut = min(last, until) if until else last
    cols = "id,title,category,subcategory,region,venue_id,is_free,event_date_start,event_date_end,published_at"
    evs = fetch_all(sb.table("events").select(cols).eq("status", "PUBLISHED")
                    .lte("event_date_start", last).order("id"))
    # 그 달에 하루라도 열린 행사(끝 날짜가 없으면 시작 날짜로 본다)
    evs = [e for e in evs if e.get("event_date_start") and (e.get("event_date_end") or e["event_date_start"]) >= first]
    ids = {e["id"] for e in evs}

    venue_ids = list({e["venue_id"] for e in evs if e.get("venue_id")})
    district = {}
    for i in range(0, len(venue_ids), 200):
        for v in sb.table("venues").select("id,district").in_("id", venue_ids[i:i + 200]).execute().data or []:
            district[v["id"]] = v.get("district")

    small = set()
    id_list = list(ids)
    for i in range(0, len(id_list), 200):
        links = sb.table("event_orgs").select("event_id,org_id").in_("event_id", id_list[i:i + 200]).execute().data or []
        org_ids = list({x["org_id"] for x in links})
        small_orgs = set()
        for j in range(0, len(org_ids), 200):
            small_orgs |= {o["id"] for o in (sb.table("orgs").select("id,small").in_("id", org_ids[j:j + 200])
                                             .eq("small", True).execute().data or [])}
        small |= {x["event_id"] for x in links if x["org_id"] in small_orgs}

    busan = [e for e in evs if e.get("region") == "부산"]
    gn = [e for e in evs if e.get("region") and e["region"] != "부산"]
    cat = collections.Counter(e.get("category") or "기타" for e in evs)
    sub = collections.Counter(e.get("subcategory") for e in evs if e.get("subcategory"))
    gn_city = collections.Counter(e["region"] for e in gn)
    bs_gu = collections.Counter(district.get(e.get("venue_id")) or "구·군 모름" for e in busan)
    free = sum(1 for e in evs if e.get("is_free"))
    started = sum(1 for e in evs if first <= e["event_date_start"] <= cut)
    ended = sum(1 for e in evs if first <= (e.get("event_date_end") or e["event_date_start"]) <= cut)
    new_listed = sum(1 for e in evs if (e.get("published_at") or "")[:10] >= first and (e.get("published_at") or "")[:10] <= cut)

    new_orgs = sb.table("orgs").select("id", count="exact").gte("created_at", first).lte("created_at", cut + "T23:59:59+09:00").limit(1).execute().count
    partners = sb.table("partner_agreements").select("id", count="exact").eq("status", "confirmed") \
        .lte("handled_at", cut + "T23:59:59+09:00").limit(1).execute().count

    total = len(evs)
    return {
        "month": ym, "range": [first, last], "counted_until": cut, "made_on": date.today().isoformat(),
        "limit_note": LIMIT_NOTE,
        "events": total, "busan": len(busan), "gyeongnam": len(gn),
        "by_category": {c: cat.get(c, 0) for c in CATS if cat.get(c)},
        "top_subcategory": sub.most_common(5),
        "free": free, "free_pct": round(free * 100 / total, 1) if total else 0,
        "started_in_month": started, "ended_in_month": ended,
        "gyeongnam_by_city": gn_city.most_common(), "busan_by_gu": bs_gu.most_common(),
        "small_group_events": len(small), "small_group_note": "단체가 이어진 행사만 셀 수 있어요(event_orgs). 실제보다 적게 잡힐 수 있어요.",
        "newly_listed": new_listed, "new_orgs": new_orgs, "partners_total": partners,
    }


def to_md(d: dict) -> str:
    y, m = d["month"].split("-")
    L = [f"# 숫자로 본 {int(m)}월 무대 ({y})", "", f"> {d['limit_note']}",
         f"> 센 날: {d['made_on']} · 시작·끝·새로 실린 행사는 {d['counted_until']}까지", "",
         f"- 이달 열린 행사 **{d['events']:,}건** (부산 {d['busan']:,} · 경남 {d['gyeongnam']:,})",
         "- 분야: " + " · ".join(f"{k} {v:,}" for k, v in d["by_category"].items()),
         f"- 무료 **{d['free']:,}건** ({d['free_pct']}%)",
         f"- 이달 시작 {d['started_in_month']:,}건 · 이달 끝 {d['ended_in_month']:,}건",
         f"- 작은 단체 행사 {d['small_group_events']:,}건 ({d['small_group_note']})",
         f"- 피카에 새로 실린 행사 {d['newly_listed']:,}건 · 새로 알게 된 단체 {d['new_orgs']:,}곳 · 협약 단체 누적 {d['partners_total']:,}곳",
         "", "## 세부 분야 상위", ""]
    L += [f"{i}. {k} {v:,}" for i, (k, v) in enumerate(d["top_subcategory"], 1)]
    L += ["", "## 경남 시군", ""] + [f"- {k} {v:,}" for k, v in d["gyeongnam_by_city"]]
    L += ["", "## 부산 구·군 (공간 주소 기준)", ""] + [f"- {k} {v:,}" for k, v in d["busan_by_gu"]]
    return "\n".join(L) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("month", help="YYYY-MM")
    ap.add_argument("--until")
    ap.add_argument("--out", default=os.path.join("..", "docs", "content", "monthly"))
    a = ap.parse_args()
    d = build(Database().supabase, a.month, a.until)
    os.makedirs(a.out, exist_ok=True)
    base = os.path.join(a.out, a.month)
    with open(base + ".json", "w", encoding="utf-8") as fh:
        json.dump(d, fh, ensure_ascii=False, indent=1)
    with open(base + ".md", "w", encoding="utf-8") as fh:
        fh.write(to_md(d))
    print(json.dumps({"ok": True, "month": a.month, "events": d["events"], "free_pct": d["free_pct"],
                      "files": [base + ".json", base + ".md"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
