"""새 행사·고친 행사·끝난 행사의 주소를 IndexNow 로 알린다 (2026-12-23 운영자 «네이버에도 노출되도록»).

IndexNow(https://www.indexnow.org/documentation): POST https://api.indexnow.org/indexnow, JSON {host, key, keyLocation, urlList}.
참여 엔진(빙·얀덱스·네이버 등)은 받은 주소를 서로 나눈다(문서). 키 파일은 사이트 루트 /<키>.txt (frontend/public). 키는 공개되는 값이다.
같은 주소를 되풀이해 보내지 않는다: 지난번 보낸 시각(.cache/indexnow_state.json) 뒤에 공개·고친 행사, 어제 끝난 행사만. 첫 실행은 하루 전부터.

첫 회(--all, 한 번만): 배포 뒤 키 파일이 열리는지 보고, 사이트맵(https://picka.news/sitemap.xml)의 주소 전부를 한 번 보낸다(12/23 네이버 색인 1쪽).
응답 코드·보낸 수는 .cache/indexnow_state.json 의 log 에 남는다.

사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/indexnow_ping.py [--apply] [--all]   — 마지막 줄이 한 줄 요약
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


def save(st, upd, n, code, kind="incremental"):
    log = (st.get("log") or [])[-49:] + [{"at": dt.datetime.now(KST).isoformat(timespec="seconds"), "kind": kind, "urls": n, "code": code}]
    os.makedirs(".cache", exist_ok=True)
    json.dump({**st, **upd, "log": log}, open(STATE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def post(urls):
    r = requests.post(ENDPOINT, json={"host": HOST, "key": KEY, "keyLocation": f"https://{HOST}/{KEY}.txt", "urlList": urls},
                      headers={"Content-Type": "application/json; charset=utf-8"}, timeout=60)
    return r.status_code, r.text[:200]


def send_all(st, apply):
    if st.get("all_sent"):
        print(f"이미 전체를 보냈다({st['all_sent']}). 다시 보내지 않는다")
        return 0
    # 전체를 보내면 그 시각까지의 바뀐 행사도 들어간 것 — 정기분은 이 뒤부터
    st["last"] = dt.datetime.now(dt.timezone.utc).isoformat()
    k = requests.get(f"https://{HOST}/{KEY}.txt", timeout=20)
    if k.status_code != 200 or k.text.strip() != KEY:
        print(f"⚠️ 키 파일이 아직 안 열린다({k.status_code}) — 배포 뒤 다시")
        return 1
    import re
    sm = requests.get(f"https://{HOST}/sitemap.xml", timeout=60).text
    urls = re.findall(r"<loc>\s*([^<\s]+)\s*</loc>", sm)[:10000]
    if not apply:
        print(f"미리보기: 사이트맵 주소 {len(urls)}개를 한 번 보낸다. --apply 로 보낸다")
        return 0
    code, text = post(urls)
    ok = code in (200, 202)
    save(st, {"all_sent": dt.datetime.now(KST).isoformat(timespec="seconds")} if ok else {}, len(urls), code, "all")
    print(("✅" if ok else "⚠️") + f" IndexNow 전체: 주소 {len(urls)}개, 응답 {code}" + ("" if ok else f" {text}"))
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--all", action="store_true", help="사이트맵 주소 전부를 한 번 보낸다(첫 회)")
    a = ap.parse_args()
    st = load_state()
    # 전체를 아직 안 보냈으면 정기 수집의 첫 회차(키 파일이 열린 뒤)가 전체를 한 번 보낸다
    if a.all or (a.apply and not st.get("all_sent")):
        return send_all(st, a.apply)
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
        code, text = post(urls)
        if code not in (200, 202):
            print(f"⚠️ IndexNow 실패 {code}: {text}")
            return 1
    save(st, {"last": now.isoformat(), "ended_day": yesterday}, len(urls), code)
    print(f"✅ IndexNow: 주소 {len(urls)}개 알림" + (f" (응답 {code})" if code else " (바뀐 행사 없음)"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
