"""공간 안내 설문 사전조사 — 공개 자료로 미리 채울 수 있는 답을 찾아 «확인형» 설문의 재료로 만든다.

운영자 2026-12-18 «콘텐츠 관련한 사전조사가 필요한 부분은 지금 미리 하고, 그 내용의 확인이나 빈부분을 묻는 질문으로 구성해».
설문은 «피카가 찾은 답 — 맞나요?»(확인)와 «못 찾은 것»(빈칸 질문)으로 나뉜다. 이 도구는 앞쪽 재료를 만든다.

출처(공식·공개 자료만, 값마다 출처를 붙인다)
  - KOPIS 공연시설(prfplc, 공식 API): 객석 수, 개관 연도, 주차장, 장애인 주차·화장실·경사로·엘리베이터, 카페
    · KOPIS 의 «N» 은 «등록 정보에 없음»일 수 있어 «없음»으로 단정하지 않고 확인 질문으로 돌린다.
  - 피카 DB events(공식 출처로 확인해 실은 행사): 지난 1년 행사 수(공연·전시), 행사 날짜 범위, 러닝타임·관람연령·관람료 문구
  - 설문 대상 파일(venue_survey_targets.json): 주소, 인스타 계정, 객석(이미 조사한 값)
네이버 지도·플레이스는 쓰지 않는다(2026-12-18 자동 모드가 스크립트 접근을 막음). 인스타 프로필 글은 따로(브라우저) 본다.

사용 (collector 폴더, PYTHONIOENCODING=utf-8):
  python tools/venue_prefill.py                 → docs/partner/venue_prefill/prefill_<날짜>.json + .md
  python tools/venue_prefill.py --limit 10      시범
  python tools/venue_prefill.py --token <토큰>   한 곳만
"""
import argparse, json, os, re, sys, time
from datetime import date, timedelta
import xml.etree.ElementTree as ET

import requests

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from dotenv import load_dotenv  # noqa: E402

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env.local"))
from database import Database  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_DIR = os.path.join(ROOT, "docs", "partner", "venue_prefill")
KOPIS = "http://www.kopis.or.kr/openApi/restful"
KOPIS_H = {"User-Agent": "pick-art-collector/1.0"}
KOPIS_KEY = os.getenv("KOPIS_API_KEY")
TODAY = date.today()
YEAR_AGO = (TODAY - timedelta(days=365)).isoformat()


def norm(s):
    return re.sub(r"[\s()\[\]·.,\-_/]|소극장|극장|갤러리|홀|부산|창원|김해|진주", "", (s or "").lower())


# ---------- KOPIS ----------
def kopis_find(name, region):
    if not KOPIS_KEY:
        return []
    q = re.sub(r"\(.*?\)", "", name).strip()
    try:
        r = requests.get(f"{KOPIS}/prfplc", params={"service": KOPIS_KEY, "cpage": 1, "rows": 10, "shprfnmfct": q},
                         headers=KOPIS_H, timeout=20)
        root = ET.fromstring(r.text)
    except Exception:
        return []
    out = []
    for db in root.findall("db"):
        sido = db.findtext("sidonm") or ""
        if region in ("부산",) and sido != "부산":
            continue
        if region not in ("부산",) and sido not in ("경남", "경상남도"):
            continue
        out.append({"id": db.findtext("mt10id"), "name": db.findtext("fcltynm"), "gugun": db.findtext("gugunnm")})
    return out


def kopis_detail(mt10id):
    r = requests.get(f"{KOPIS}/prfplc/{mt10id}", params={"service": KOPIS_KEY}, headers=KOPIS_H, timeout=20)
    db = ET.fromstring(r.text).find("db")
    if db is None:
        return None
    g = lambda k: (db.findtext(k) or "").strip()
    halls = [{"name": (h.findtext("prfplcnm") or "").strip(), "seats": (h.findtext("seatscale") or "").strip(),
              "disabled_seats": (h.findtext("disabledseatscale") or "").strip()} for h in db.iter("mt13")]
    return {"id": mt10id, "name": g("fcltynm"), "open_year": g("opende"), "seats": g("seatscale"), "tel": g("telno"),
            "url": g("relateurl"), "address": g("adres"), "parking": g("parkinglot"), "cafe": g("cafe"),
            "park_barrier": g("parkbarrier"), "rest_barrier": g("restbarrier"), "ramp": g("runwbarrier"),
            "elevator": g("elevbarrier"), "halls": halls}


# ---------- 피카 DB ----------
RX = {
    "runtime": re.compile(r"(?:러닝타임|공연시간|관람시간)\s*[:：]?\s*([^\n/|]{2,20})"),
    "age": re.compile(r"관람\s*연령\s*[:：]?\s*([^\n/|]{2,20})"),
    "price": re.compile(r"(?:관람료|입장료|티켓|가격)\s*[:：]?\s*([^\n|]{2,40})"),
    "seat": re.compile(r"(비지정석|지정석|자유석|선착순\s*입장|스탠딩)"),
    "drink": re.compile(r"(1\s*드링크|원\s*드링크|음료\s*포함|1D)"),
    "late": re.compile(r"((?:지연|늦은)\s*입장[^\n]{0,30})"),
    "ticket": re.compile(r"((?:티켓|현장)\s*(?:배부|수령|발권)[^\n]{0,40})"),
}


def venue_events(sb, venue_ids):
    if not venue_ids:
        return []
    rows = (sb.table("events").select("id,title,category,event_date_start,event_date_end,description,price_info,is_free,original_url")
            .in_("venue_id", venue_ids).in_("status", ["PUBLISHED", "HIDDEN"]).gte("event_date_start", YEAR_AGO)
            .limit(500).execute().data or [])
    return rows


def days_of(e):
    try:
        s = date.fromisoformat(e["event_date_start"][:10])
        t = date.fromisoformat((e.get("event_date_end") or e["event_date_start"])[:10])
        return max(1, min((t - s).days + 1, 120))
    except Exception:
        return 1


def summarize_events(evs):
    perf = [e for e in evs if e.get("category") in ("공연",)]
    exh = [e for e in evs if e.get("category") in ("전시",)]
    found = {k: [] for k in RX}
    for e in evs:
        text = "\n".join([e.get("description") or "", e.get("price_info") or ""])
        for k, rx in RX.items():
            for m in rx.findall(text):
                v = re.sub(r"\s+", " ", m).strip(" :")
                if v and v not in [x["value"] for x in found[k]] and len(found[k]) < 4:
                    found[k].append({"value": v, "event": e["title"], "url": e.get("original_url")})
    return {
        "performances": len(perf), "performance_days": sum(days_of(e) for e in perf),
        "exhibitions": len(exh), "exhibition_days": sum(days_of(e) for e in exh),
        "free_share": round(sum(1 for e in evs if e.get("is_free")) / len(evs), 2) if evs else None,
        "found": {k: v for k, v in found.items() if v},
        "sample": [e["title"] for e in evs[:5]],
    }


def match_venue_ids(venues, name, address):
    n = norm(name)
    ids = [v["id"] for v in venues if n and (norm(v["name"]) == n or (len(n) >= 3 and n in norm(v["name"])))]
    if not ids and address:
        a = re.sub(r"\s+", "", address)[:18]
        ids = [v["id"] for v in venues if a and re.sub(r"\s+", "", v.get("address") or "").startswith(a)]
    return ids[:5]


# ---------- 문항으로 옮기기 ----------
def to_items(t, kop, ev):
    """설문 문항 id → {value, source, note}. «확인» 칸에 보일 값."""
    it = {}
    src_k = f"KOPIS 공연시설 {kop['id']}" if kop else None
    if kop:
        if kop["seats"]:
            it["t_seats"] = {"value": int(kop["seats"]), "source": src_k}
        if kop["open_year"]:
            it["n_open_year"] = {"value": int(kop["open_year"][:4]), "source": src_k}
        if kop["parking"] == "Y":
            it["c_parking"] = {"value": "주차장 있음(유무료 확인 필요)", "source": src_k}
        if kop["elevator"] == "Y":
            it["c_elevator"] = {"value": "있음", "source": src_k}
        if kop["ramp"] == "Y" or kop["rest_barrier"] == "Y":
            it["c_wheelchair"] = {"value": "경사로·장애인 화장실 등록됨(" + ",".join(
                x for x, y in (("경사로", kop["ramp"]), ("장애인 화장실", kop["rest_barrier"]), ("장애인 주차", kop["park_barrier"])) if y == "Y") + ")",
                "source": src_k}
        if kop["cafe"] == "Y":
            it["c_food"] = {"value": "카페 있음", "source": src_k}
        if kop["url"]:
            it["c_booking_url"] = {"value": kop["url"], "source": src_k}
    elif t.get("capacity"):
        it["t_seats"] = {"value": t["capacity"], "source": "설문 대상 조사(venue_survey_targets.json)"}
    if ev:
        if ev["performances"]:
            it["n_perf_works"] = {"value": ev["performances"], "source": "피카에 실린 행사(지난 1년)", "note": "피카가 못 실은 공연은 빠져 있음"}
            it["n_perf_days"] = {"value": ev["performance_days"], "source": "피카에 실린 행사 기간 합(지난 1년)", "note": "기간 합이라 쉬는 날이 들어 있을 수 있음"}
        if ev["exhibitions"]:
            it["n_exh_count"] = {"value": ev["exhibitions"], "source": "피카에 실린 행사(지난 1년)", "note": "피카가 못 실은 전시는 빠져 있음"}
            it["n_exh_days"] = {"value": ev["exhibition_days"], "source": "피카에 실린 행사 기간 합(지난 1년)"}
        f = ev["found"]
        names = {"runtime": "t_running", "age": "c_kids", "price": "m_price", "seat": "e_entry_order",
                 "drink": "l_drink", "late": "t_late", "ticket": "e_ticket"}
        for k, qid in names.items():
            if k in f:
                it[qid] = {"value": " / ".join(x["value"] for x in f[k][:3]), "source": "행사 공식 안내문",
                           "events": [{"title": x["event"], "url": x["url"]} for x in f[k][:3]]}
    if t.get("address"):
        it["c_address"] = {"value": t["address"], "source": "설문 대상 조사"}
    return it


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int)
    ap.add_argument("--token")
    a = ap.parse_args()
    sb = Database().supabase
    inv = sb.table("venue_survey_invites").select("token,venue_id,target_name,handle,type,region,address,source,revoked").execute().data
    inv = [r for r in inv if not r.get("revoked") and (r.get("source") or "target") == "target"]
    if a.token:
        inv = [r for r in inv if r["token"] == a.token]
    inv.sort(key=lambda r: (r["type"] or "", r["target_name"] or ""))
    if a.limit:
        # 유형마다 고르게
        by = {}
        for r in inv:
            by.setdefault(r["type"], []).append(r)
        inv = [x for i in range(a.limit) for rows in by.values() for x in rows[i:i + 1]][:a.limit]
    targets = {re.sub(r"\s+", "", t["venue"]): t for t in json.load(open(os.path.join(ROOT, "docs/partner/venue_survey_targets.json"), encoding="utf-8"))["targets"]}
    venues = sb.table("venues").select("id,name,address").limit(5000).execute().data or []
    out = []
    for r in inv:
        t = dict(targets.get(re.sub(r"\s+", "", r["target_name"] or ""), {}))
        t["address"] = r.get("address") or t.get("address") or ""
        vids = [r["venue_id"]] if r.get("venue_id") else match_venue_ids(venues, r["target_name"], t["address"])
        ev = summarize_events(venue_events(sb, vids)) if vids else None
        kop = None
        cands = kopis_find(r["target_name"], r.get("region") or "부산") if r["type"] in ("theater", "music", "special") else []
        n = norm(r["target_name"])
        cands = [c for c in cands if norm(c["name"]).startswith(n[:4]) or n.startswith(norm(c["name"])[:4])]
        if cands:
            kop = kopis_detail(cands[0]["id"])
            if kop and len(cands) > 1:
                kop["other_halls"] = [c["name"] for c in cands[1:]]
            time.sleep(0.3)
        items = to_items(t, kop, ev)
        out.append({"token": r["token"], "name": r["target_name"], "type": r["type"], "region": r.get("region"),
                    "handle": r.get("handle"), "venue_ids": vids, "kopis": kop, "events": ev, "items": items})
        print(f"{r['type']:8} {r['target_name'][:20]:20} KOPIS={'O' if kop else '-'} 행사={ev['performances'] + ev['exhibitions'] if ev else 0:3} 채운칸={len(items)}", flush=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    stem = f"prefill_{TODAY.isoformat()}" + ("_pilot" if a.limit else "")
    json.dump({"made": TODAY.isoformat(), "rule": "값마다 출처. KOPIS «N»은 단정하지 않음. 행사 숫자는 피카에 실린 것 기준.", "venues": out},
              open(os.path.join(OUT_DIR, stem + ".json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    n = len(out)
    fill = sum(len(v["items"]) for v in out)
    print(f"\n{n}곳, 채운 칸 합 {fill}, 곳당 평균 {fill / max(n, 1):.1f} · KOPIS 맞춤 {sum(1 for v in out if v['kopis'])}곳 · 행사 있음 {sum(1 for v in out if v['events'] and (v['events']['performances'] + v['events']['exhibitions']))}곳")
    print("→", os.path.join(OUT_DIR, stem + ".json"))


if __name__ == "__main__":
    main()
