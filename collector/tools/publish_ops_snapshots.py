"""인스타 운영 리포트 숫자를 Supabase ops_snapshots 에 올린다. 앱 관리자 대시보드(/admin)가 이것을 읽는다.

순서
  1. tools/insta_report.py 를 실행해 docs/insta/report/*.json 을 새로 만든다(--no-build 면 건너뛴다)
  2. metrics · daily · runs · stats 네 파일을 ops_snapshots(name='insta_<파일이름>') 에 덮어쓴다
  3. (2026-11-29 운영자 «활동리포트도 피카앱으로») activity.json 은 최근 30일만, 글은 160자까지 줄여 insta_activity 로,
     app.json(피카 앱 날짜별 숫자: 제보·리플렛·협약·카카오 친구 등)은 app_daily 로 올린다.
     관리자 «현황 › 인스타그램» 「그날 활동」 탭과 «현황»의 앱 숫자가 읽는다

쓰기는 collector/.env.local 의 service 키로 한다(RLS 우회). 표는 관리자만 읽을 수 있다.
사용: python tools/publish_ops_snapshots.py [--no-build]   (collector 폴더에서. 마지막 줄이 한 줄 요약)
"""
import json
import os
import subprocess
import sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from database import Database  # noqa: E402

REPORT = os.path.normpath(os.path.join(HERE, "..", "docs", "insta", "report"))
NAMES = ("metrics", "daily", "runs", "stats")
# (파일, 스냅숏 이름) — 위 넷 + 활동 목록·앱 숫자
FILES = [(n, f"insta_{n}") for n in NAMES] + [("activity", "insta_activity"), ("app", "app_daily")]
ACTIVITY_DAYS = 30


def _slim_activity(data):
    """활동 목록은 최근 30일만, 글은 160자까지(관리자 화면에서 날짜를 골라 그날 한 일을 본다)"""
    from datetime import timedelta as _td
    cut = (datetime.now(timezone(_td(hours=9))).date() - _td(days=ACTIVITY_DAYS)).isoformat()
    rows = [r for r in data.get("rows", []) if isinstance(r, dict) and (r.get("date") or "") >= cut]
    for r in rows:
        if isinstance(r.get("detail"), str):
            r["detail"] = r["detail"][:160]
    return {**{k: v for k, v in data.items() if k != "rows"}, "rows": rows, "days": ACTIVITY_DAYS}


def main():
    if "--no-build" not in sys.argv:
        r = subprocess.run([sys.executable, "-u", os.path.join(HERE, "tools", "insta_report.py")],
                           cwd=HERE, capture_output=True, text=True, encoding="utf-8",
                           env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        if r.returncode != 0:
            last = (r.stdout + r.stderr).strip().splitlines()[-1:] or [""]
            print(f"❌ 인스타 리포트 만들기 실패: {last[0][:200]}")
            return 1

    db = Database()
    now = datetime.now(timezone.utc).isoformat()
    sent = []
    names = []
    for name, snap in FILES:
        path = os.path.join(REPORT, f"{name}.json")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        if name == "activity":
            data = _slim_activity(data)
        db.supabase.table("ops_snapshots").upsert(
            {"name": snap, "data": data, "updated_at": now}, on_conflict="name").execute()
        sent.append(f"{name} {len(data.get('rows', []))}줄")
        names.append(snap)

    # 계정별 DM 기록(관리자 «동의 필요»). 공간 설문처럼 insta_state.py 를 거치지 않고 적는 기록도 여기서 하루 두 번 맞춘다(2026-12-23)
    from tools import insta_state
    c = insta_state.publish_contacts()
    if c and "error" in c:
        print(f"⚠️ {c['error']}")

    # 올라갔는지 읽어서 확인한다(쓴 것만 센다)
    got = db.supabase.table("ops_snapshots").select("name,updated_at").in_(
        "name", names).execute().data or []
    fresh = [g["name"] for g in got if g["updated_at"][:19] == now[:19]]
    if len(fresh) != len(sent):
        print(f"❌ 운영 스냅숏 확인 실패: 올린 {len(sent)}개 중 읽힌 {len(fresh)}개")
        return 1
    print(f"✅ 운영 스냅숏 {len(sent)}개 올림 ({', '.join(sent)})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
