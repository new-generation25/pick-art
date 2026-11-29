"""출처마다 수집 주기를 매겨 whitelist.schedule 에 적는다 (2026-11-29 운영자 «적용해», 흐름도 7절 «수집 주기»).

매월 첫 수요일 인스타 1회차의 「출처」 에이전트가 --apply 로 다시 돌려 주기를 고쳐 매긴다.
값의 뜻과 읽는 쪽은 collector/schedule_due.py.

기준
  인스타 계정 (최근 30일)
    매일     협약(consent=standing) · 공개 2건 이상 · 기관(official)이면서 행사 후보 8건 이상
    주 2회   공개 1건 · 후보 3건 이상 · 게시 8개 이상            → mon,thu / tue,fri / wed,sat 중 하나(계정마다 고정)
    주 1회   후보 1~2건 · 게시 1~7개 · 아직 못 읽은 계정       → 요일 하나(계정마다 고정)
    월 1회   30일 동안 게시 0                                   → monthly
    게시 수는 정기 수집이 본 게시물 코드(.cache/insta_seen.json)에서 게시 시각을 풀어 센다.
  누리집·블로그 (지난 28일, 첫 적재일 뺌) — 기관은 몇 주 전에 미리 올라오므로 매일은 없다
    주 2회   새 일정이 들어온 날 3일 이상                        → mon,thu
    주 1회   1~2일 · 붙인 지 21일이 안 된 출처 · 블로그          → 요일 하나
    월 1회   0일(21일 넘게 지켜봄)                               → monthly
    읽지 않음  행사 게시판이 없는 첫 화면 주소(OFF_HOSTS)         → off
  KOPIS·다봄·자동 발견은 화이트리스트 밖이라 schedule_due.py 의 상수로 둔다.

사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/assign_schedule.py [--apply]
  --apply 없으면 바뀔 값만 보여 준다.
"""
import json
import os
import sys
import zlib
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from schedule_due import DAYS, KST, is_due  # noqa: E402

PAIRS = ["mon,thu", "tue,fri", "wed,sat"]
OFF_HOSTS = ["sciport.or.kr", "uiryeong.go.kr/tour"]   # 11/27 «첫 화면 주소라 행사 게시판 없음» — 소식은 공식 인스타로
A64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"


def post_time(code):
    n = 0
    for ch in code[:11]:
        n = n * 64 + A64.index(ch)
    return datetime.fromtimestamp(((n >> 23) + 1314220021721) / 1000, KST)


def pick(key, choices):
    return choices[zlib.crc32(key.encode("utf-8")) % len(choices)]


def all_rows(q, size=1000):
    out, start = [], 0
    while True:
        rows = q.range(start, start + size - 1).execute().data or []
        out += rows
        if len(rows) < size:
            return out
        start += size


def insta_schedule(w, seen, cand, pub, now):
    h = w["value"].rstrip("/").split("/")[-1].lower()
    codes = seen.get(h) or seen.get(w["value"].rstrip("/").split("/")[-1])
    p30 = None
    if codes:
        p30 = 0
        for c in codes:
            try:
                if (now - post_time(c)).days < 30:
                    p30 += 1
            except ValueError:
                pass
    c, p = cand.get(h, 0), pub.get(h, 0)
    if w.get("consent") == "standing" or p >= 2 or (c >= 8 and w.get("role") == "official"):
        return "daily", f"후보 {c}·공개 {p}"
    if p == 1 or c >= 3 or (p30 or 0) >= 8:
        return pick(h, PAIRS), f"후보 {c}·공개 {p}·게시 {p30}"
    if c >= 1 or (p30 or 0) >= 1 or p30 is None:
        return pick(h, DAYS), f"후보 {c}·게시 {p30 if p30 is not None else '못 읽음'}"
    return "monthly", "30일 게시 0"


def web_schedule(w, days_new, first_seen, today):
    key = w.get("name") or w["value"]
    if any(x in w["value"] for x in OFF_HOSTS):
        return "off", "행사 게시판 없음"
    n = days_new.get(w.get("name"), 0)
    if w.get("name") in first_seen:
        watched = (today - first_seen[w["name"]]).days
    else:  # 한 건도 들어온 적 없는 출처(한 해 한 번 여는 축제 누리집 등)는 붙인 날부터 센다
        watched = (today - datetime.fromisoformat(w["created_at"].replace("Z", "+00:00")).astimezone(KST).date()).days
    if n >= 3:
        return "mon,thu", f"28일 중 새 일정 {n}일"
    if n >= 1 or watched < 21 or w["type"] == "naver_blog":
        return pick(key, DAYS), f"28일 중 새 일정 {n}일 · 지켜본 {watched}일"
    return "monthly", f"28일 새 일정 0 · 지켜본 {watched}일"


def main(argv):
    apply = "--apply" in argv
    from database import Database
    sb = Database().supabase
    now = datetime.now(KST)
    today = now.date()
    wl = all_rows(sb.table("whitelist").select("id,type,value,name,role,consent,schedule,created_at").order("id"))
    seen = json.load(open(".cache/insta_seen.json", encoding="utf-8")) if os.path.exists(".cache/insta_seen.json") else {}
    since = (now - timedelta(days=30)).isoformat()
    cand, pub = Counter(), Counter()
    for r in all_rows(sb.table("raw_posts").select("status,content->ai_suggestion->>account")
                      .eq("source", "인스타그램").gte("collected_at", since).order("id")):
        a = (r.get("account") or "").lstrip("@").lower()
        if a:
            cand[a] += 1
            if r["status"] == "PUBLISHED":
                pub[a] += 1
    # 누리집·블로그: 출처 이름(raw_posts.source)별 첫 적재일과, 지난 28일 중 새 일정이 들어온 날 수
    first_seen, days = {}, defaultdict(set)
    names = {w["name"] for w in wl if w["type"] != "instagram" and w.get("name")}
    for r in all_rows(sb.table("raw_posts").select("source,collected_at").neq("source", "인스타그램").order("id")):
        if r["source"] not in names or not r.get("collected_at"):
            continue
        d = datetime.fromisoformat(r["collected_at"].replace("Z", "+00:00")).astimezone(KST).date()
        first_seen[r["source"]] = min(first_seen.get(r["source"], d), d)
        days[r["source"]].add(d)
    cut = today - timedelta(days=28)
    days_new = {s: len({d for d in ds if d > first_seen[s] and d > cut}) for s, ds in days.items()}

    changes, tally, load = [], Counter(), Counter()
    for w in wl:
        if w["type"] == "instagram":
            sch, why = insta_schedule(w, seen, cand, pub, now)
        else:
            sch, why = web_schedule(w, days_new, first_seen, today)
        kind = "인스타" if w["type"] == "instagram" else "웹"
        label = {"daily": "매일", "monthly": "월 1회", "off": "읽지 않음"}.get(sch, "주 2회" if "," in sch else "주 1회")
        tally[(kind, label)] += 1
        for i, dname in enumerate(DAYS):
            d = today + timedelta(days=(i - today.weekday()) % 7)
            if is_due(sch, datetime.combine(d, datetime.min.time(), KST)):
                load[(kind, dname)] += 1
        if sch != (w.get("schedule") or ""):
            changes.append((w["id"], sch, w.get("name") or w["value"], why))
    if apply:
        for wid, sch, _, _ in changes:
            sb.table("whitelist").update({"schedule": sch}).eq("id", wid).execute()
    for (kind, label), n in sorted(tally.items()):
        print(f"• {kind} {label}: {n}곳")
    print("• 요일별 읽을 수(이번 주): " + " · ".join(
        f"{d} 인스타 {load[('인스타', d)]} 웹 {load[('웹', d)]}" for d in DAYS))
    print(f"{'✅ 주기 매김' if apply else '(미리 보기) 주기 매김'}: {len(wl)}곳 중 바뀜 {len(changes)}")


if __name__ == "__main__":
    main(sys.argv[1:])
