"""새 행사·고친 행사·끝난 행사의 주소를 IndexNow 로 알린다 (2026-12-23 운영자 «네이버에도 노출되도록»).

IndexNow(https://www.indexnow.org/documentation): POST https://api.indexnow.org/indexnow, JSON {host, key, keyLocation, urlList}.
참여 엔진(빙·얀덱스·네이버 등)은 받은 주소를 서로 나눈다(문서). 키 파일은 사이트 루트 /<키>.txt (frontend/public). 키는 공개되는 값이다.
같은 주소를 되풀이해 보내지 않는다: 지난번 보낸 시각(.cache/indexnow_state.json) 뒤에 공개·고친 행사, 어제 끝난 행사만. 첫 실행은 하루 전부터.

사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/indexnow_ping.py [--apply]   — 마지막 줄이 한 줄 요약
"""
import argparse
import datetime as dt
import json
import os
import sys

import requests

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from database import Database  # noqa: E402

KEY = "fc131814be4407e53d913699ef339ad8"
HOST = "picka.news"
ENDPOINT = "https://api.indexnow.org/indexnow"
STATE = os.path.join(".cache", "indexnow_state.json")
KST = dt.timezone(dt.timedelta(hours=9))


def load_state():
    try:
        return json.load(open(STATE, encoding="utf-8"))
    except Exception:
        return {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    st = load_state()
    now = dt.datetime.now(dt.timezone.utc)
    since = st.get("last") or (now - dt.timedelta(days=1)).isoformat()
    yesterday = (dt.datetime.now(KST).date() - dt.timedelta(days=1)).isoformat()
    sb = Database().supabase
    ids = set()
    for col in ("published_at", "edited_at"):
        rows = sb.table("events").select("id").gt(col, since).limit(5000).execute().data or []
        ids |= {r["id"] for r in rows}
    ended = []
    if st.get("ended_day") != yesterday:
        ended = sb.table("events").select("id").eq("status", "PUBLISHED").eq("event_date_end", yesterday).limit(5000).execute().data or []
        ids |= {r["id"] for r in ended}
    urls = [f"https://{HOST}/events/{i}" for i in sorted(ids)][:10000]
    if not a.apply:
        print(f"미리보기: 알릴 주소 {len(urls)}개(어제 끝난 행사 {len(ended)}개 포함, {since[:16]} 뒤 바뀐 것). --apply 로 보낸다")
        return 0
    code = None
    if urls:
        r = requests.post(ENDPOINT, json={"host": HOST, "key": KEY, "keyLocation": f"https://{HOST}/{KEY}.txt", "urlList": urls},
                          headers={"Content-Type": "application/json; charset=utf-8"}, timeout=30)
        code = r.status_code
        if code not in (200, 202):
            print(f"⚠️ IndexNow 실패 {code}: {r.text[:200]}")
            return 1
    os.makedirs(".cache", exist_ok=True)
    json.dump({"last": now.isoformat(), "ended_day": yesterday}, open(STATE, "w", encoding="utf-8"))
    print(f"✅ IndexNow: 주소 {len(urls)}개 알림" + (f" (응답 {code})" if code else " (바뀐 행사 없음)"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
