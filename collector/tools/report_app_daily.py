"""피카 앱·사이트 날짜별 숫자를 인스타 활동 리포트(대시보드)용 파일로 만든다 (운영자 2026-11-28
「앱통계 수치는 2개 밖에 표현할게 없어?」 「수치가 0이라도 그래프 만들어놔」).

출력: docs/insta/report/app.json  {"rows": [...], "meta": [...]}  한 줄 = 날짜 하나(한국 시각), 기록이 없는 날도 0으로 채운다.
칸:
  events_new        그날 공개한 행사 수(events.published_at, 지금 공개 중인 것)
  views / outbound / shares   행사 화면 조회 · 원문·예매 링크 누름 · 공유 (event_counts_daily, 하루 합)
  members_new / members_total     가입 회원(profiles.created_at)
  favorites_new / favorites_total 관심 행사 저장(favorites.created_at)
  push_total        휴대폰 알림 구독 누적(push_subscriptions.created_at)
  sources_new / sources_total     출처 DB(whitelist.created_at)
  tips_new          행사 제보(reports kind=tip) · leaflets_new 리플렛 접수(leaflet_submissions) · partners_new / partners_total 협약 신청(partner_agreements)
  kakao_friends / kakao_adds  카카오채널 「피카」 친구 수·하루 친구 추가(docs/insta/report/kakao_friends.json — 파트너센터 인사이트 › 친구 상세 통계를 2차 예약 작업이 옮겨 적는다.
                    당일 수는 다음날 나오므로 기록이 없는 날은 빈칸(null)으로 둔다. 운영자 2026-11-28 「수치에 카카오채널 구독 추가」)
개인 정보는 읽지 않는다: 각 표에서 created_at 같은 날짜 칸만 읽어 센다. collector/.env.local 의 service 키로 읽기만 한다.
사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/report_app_daily.py [--from 2026-11-16]
"""
import json
import os
import sys
from collections import Counter
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from database import Database  # noqa: E402

KST = timezone(timedelta(hours=9))
OUT = os.path.join(HERE, "..", "docs", "insta", "report", "app.json")
KAKAO = os.path.join(HERE, "..", "docs", "insta", "report", "kakao_friends.json")
START_DEFAULT = "2026-11-16"  # 인스타 활동 리포트의 첫 날짜


def kst_day(ts):
    if not ts:
        return None
    t = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    if t.tzinfo is None:
        t = t.replace(tzinfo=timezone.utc)
    return t.astimezone(KST).date().isoformat()


def read_all(sb, table, cols, **eq):
    out, off = [], 0
    while True:
        q = sb.table(table).select(cols)
        for k, v in eq.items():
            q = q.eq(k, v)
        d = q.range(off, off + 999).execute().data or []
        out += d
        if len(d) < 1000:
            return out
        off += 1000


def per_day(rows, col="created_at"):
    return Counter(kst_day(r.get(col)) for r in rows if r.get(col))


def main():
    start = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--from=")), START_DEFAULT)
    sb = Database().supabase
    today = datetime.now(KST).date()
    days = []
    d = date.fromisoformat(start)
    while d <= today:
        days.append(d.isoformat())
        d += timedelta(days=1)

    ev_new = per_day(read_all(sb, "events", "published_at", status="PUBLISHED"), "published_at")
    counts = Counter()
    for r in read_all(sb, "event_counts_daily", "day,kind,n"):
        counts[(str(r["day"])[:10], r["kind"])] += int(r.get("n") or 0)
    members = per_day(read_all(sb, "profiles", "created_at"))
    favs = per_day(read_all(sb, "favorites", "created_at"))
    push = per_day(read_all(sb, "push_subscriptions", "created_at"))
    sources = per_day(read_all(sb, "whitelist", "created_at"))
    tips = per_day(read_all(sb, "reports", "created_at", kind="tip"))
    leaflets = per_day(read_all(sb, "leaflet_submissions", "created_at"))
    partners = per_day(read_all(sb, "partner_agreements", "created_at"))
    kakao = {}
    if os.path.exists(KAKAO):
        with open(KAKAO, encoding="utf-8") as f:
            kakao = {r["date"]: r for r in json.load(f).get("rows", [])}

    def before(counter):  # 시작일 전까지 쌓인 수(누적의 출발점)
        return sum(n for k, n in counter.items() if k and k < start)

    tot = {"members": before(members), "favorites": before(favs), "push": before(push),
           "sources": before(sources), "partners": before(partners)}
    rows = []
    for day in days:
        tot["members"] += members.get(day, 0)
        tot["favorites"] += favs.get(day, 0)
        tot["push"] += push.get(day, 0)
        tot["sources"] += sources.get(day, 0)
        tot["partners"] += partners.get(day, 0)
        rows.append({
            "date": day,
            "events_new": ev_new.get(day, 0),
            "views": counts.get((day, "view"), 0), "outbound": counts.get((day, "outbound"), 0), "shares": counts.get((day, "share"), 0),
            "members_new": members.get(day, 0), "members_total": tot["members"],
            "favorites_new": favs.get(day, 0), "favorites_total": tot["favorites"],
            "push_total": tot["push"],
            "sources_new": sources.get(day, 0), "sources_total": tot["sources"],
            "tips_new": tips.get(day, 0), "leaflets_new": leaflets.get(day, 0),
            "partners_new": partners.get(day, 0), "partners_total": tot["partners"],
            "kakao_friends": kakao.get(day, {}).get("friends"), "kakao_adds": kakao.get(day, {}).get("adds"),
        })
    meta = [
        {"label": "만든 도구", "value": "collector/tools/report_app_daily.py"},
        {"label": "기준", "value": "날짜는 한국 시각. 기록이 없는 날은 0. 공개 행사는 지금도 공개 중인 것만 공개한 날로 센다(그 뒤 숨긴 행사는 빠짐). 행사 조회 기록은 2026-11-26부터 있다. 카카오채널 친구 수는 파트너센터 통계를 옮긴 값이라 당일 수는 다음날 채워진다."},
        {"label": "만든 때", "value": datetime.now(KST).isoformat(timespec="minutes")},
    ]
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"rows": rows, "meta": meta}, f, ensure_ascii=False, indent=1)
    last = rows[-1]
    kakao_last = next((r['kakao_friends'] for r in reversed(rows) if r['kakao_friends'] is not None), '—')
    print(f"✅ 앱 날짜별 {len(rows)}일 → {os.path.normpath(OUT)} · 오늘 공개 {last['events_new']} · 조회 {last['views']} · "
          f"회원 {last['members_total']} · 출처 {last['sources_total']} · 협약 신청 {last['partners_total']} · 카카오 친구 {kakao_last}")


if __name__ == "__main__":
    main()
