"""요일·주·월 단위 일 — 오늘 할 것과 «지난 차례를 놓쳐 오늘 메울 것»을 알려 준다.

운영자 2026-12-12 «협약이나 다른 요일이나 주단위로 하는 프로세스들이 지난 회차가 실행되지 않았을때, 다음날 수행하는 스크립트를 만들어».
예전 1회차는 «오늘 요일»만 보고 정했다(수요일이면 출처, 월·목이면 릴스·계정 숫자, 첫 수요일이면 월간·협약 순회).
그 요일 회차가 안 돌거나(12/10 목 1회차 건너뜀) 돌아도 그 일을 빠뜨리면(12/2 첫 수요일 협약 순회 안 함 — 협약 24곳 방문 기록 0)
다음 차례(한 주·한 달 뒤)까지 그대로 빠졌다. 이 도구는 일마다 «마지막으로 한 날»을 적어 두고, 그 뒤에 지나간 차례가 있으면
오늘 요일이 아니어도 due 로 준다(catch_up=true). 한 날을 적는 것은 그 일을 끝낸 에이전트·지휘가 `done` 으로 한다.

일(key)                차례                       하는 곳
  source_weekly        매주 수요일                 1회차 웹 「출처」(주간)
  source_monthly       매월 첫 수요일(1~7일)        1회차 웹 「출처」(월간 — 주간 포함, assign_schedule.py --apply)
  partner_check        매월 첫 수요일(1~7일)        1회차 인스타 「수집」 <월간> — 협약 계정 프로필 순회(standing-due)
  reels                월·목                       1회차 웹 「릴스」
  account_stats        월·목                       1회차 인스타 「반응」 8번(계정 숫자)

기록이 없는 일은 «지난 차례를 놓쳤다»로 본다(처음 한 번 메운다). partner_check 는 기록이 없으면
docs/insta/standing_visits.json 의 가장 늦은 방문일을 마지막으로 한 날로 본다.

사용(collector 폴더, PYTHONIOENCODING=utf-8)
  python tools/periodic_due.py [--date YYYY-MM-DD]      오늘 할 일(JSON). 1회차 지휘가 맨 앞 «요일 판단»에서 부른다
  python tools/periodic_due.py done <key> [--date D]    그 일을 끝냈다고 적는다(source_monthly 는 source_weekly 도 함께)
기록 파일: collector/logs/periodic_done.json (git 에 올리지 않는 회차 상태)
"""
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE = os.path.join(BASE, "logs", "periodic_done.json")
VISITS = os.path.join(BASE, "..", "docs", "insta", "standing_visits.json")
KST = timezone(timedelta(hours=9))
WD = "월화수목금토일"

# key → (이름, 차례인지 판단하는 함수)
JOBS = {
    "source_weekly": ("출처 확인(주간)", lambda d: d.weekday() == 2),
    "source_monthly": ("출처 확인(월간)", lambda d: d.weekday() == 2 and d.day <= 7),
    "partner_check": ("협약 계정 순회(월간)", lambda d: d.weekday() == 2 and d.day <= 7),
    "reels": ("릴스 후보(월·목)", lambda d: d.weekday() in (0, 3)),
    "account_stats": ("계정 숫자(월·목)", lambda d: d.weekday() in (0, 3)),
}
ALSO = {"source_monthly": ["source_weekly"]}   # 월간 출처 확인은 주간을 포함한다


def today_kst():
    return datetime.now(KST).date()


def load_state(path=STATE):
    try:
        return json.load(open(path, encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_state(st, path=STATE):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def last_slot(key, d, back=40):
    """d 를 포함해 그 앞으로 가장 가까운 차례 날(40일 안에 없으면 None)"""
    is_slot = JOBS[key][1]
    for i in range(back + 1):
        x = d - timedelta(days=i)
        if is_slot(x):
            return x
    return None


def visits_last(path=VISITS):
    try:
        v = json.load(open(path, encoding="utf-8"))
        return max((r.get("at") or "" for r in v.values()), default="") or None
    except (OSError, ValueError, AttributeError):
        return None


def due(d, st, visits_at=None):
    out = []
    for key, (label, _) in JOBS.items():
        slot = last_slot(key, d)
        done = st.get(key)
        if done is None and key == "partner_check":
            done = visits_at
        is_due = bool(slot) and (done is None or done < slot.isoformat())
        out.append({"key": key, "label": label, "due": is_due, "catch_up": is_due and slot != d,
                    "slot": slot.isoformat() if slot else None, "last_done": done})
    return out


def summary(d, jobs):
    j = {x["key"]: x for x in jobs}
    source = "monthly" if j["source_monthly"]["due"] else ("weekly" if j["source_weekly"]["due"] else "none")
    late = [f"{x['label']}(놓친 차례 {x['slot']})" for x in jobs if x["catch_up"]]
    return {"date": d.isoformat(), "weekday": WD[d.weekday()],
            "source": source,                                   # 「출처」를 띄울지: none | weekly | monthly
            "monthly": "예" if j["partner_check"]["due"] else "아니오",   # 「수집」 <월간>(협약 계정 순회)
            "reels": j["reels"]["due"],                          # 「릴스」를 띄울지
            "account_stats": j["account_stats"]["due"],          # 「반응」 8번(계정 숫자)을 할지
            "catch_up": late, "jobs": jobs}


def main(argv):
    d = today_kst()
    if "--date" in argv:
        d = date.fromisoformat(argv[argv.index("--date") + 1])
    if argv and argv[0] == "done":
        if len(argv) < 2 or argv[1] not in JOBS:
            print(json.dumps({"ok": False, "reason": f"일 이름은 {', '.join(JOBS)} 중 하나"}, ensure_ascii=False))
            return 1
        st = load_state()
        for k in [argv[1]] + ALSO.get(argv[1], []):
            st[k] = max(st.get(k) or "", d.isoformat())
        save_state(st)
        print(json.dumps({"ok": True, "done": [argv[1]] + ALSO.get(argv[1], []), "date": d.isoformat()}, ensure_ascii=False))
        return 0
    print(json.dumps(summary(d, due(d, load_state(), visits_last())), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
