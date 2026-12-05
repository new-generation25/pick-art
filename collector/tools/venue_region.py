"""장소 이름을 실제로 검색해서 부산·경남 안인지 판정한다(2026-11-29 운영자: 책갈피 글의 «갤러리 ○○»가 부산인지 서울인지
캡션만으로는 알 수 없다 → 장소를 실제로 검색해서 확인하게).

순서
  1. 피카 장소 표(venues, 좌표 확인된 것)에 같은 이름이 있으면 그 지역.
  2. 네이버 지역 검색(geocode_venues.py 와 같은 NAVER API HUB 키, collector/.env.local)에 「이름」「이름 부산」「이름 경남」으로 묻고,
     이름이 맞는 후보의 주소(시·도, 시군)로 판정한다.
  3. 후보가 부산·경남 안팎에 모두 있으면 캡션·계정 지역(whitelist.region)에 나온 지명으로 고른다. 그래도 못 고르면 «여러 곳».

판정(verdict)
  in         부산·경남 안. region = 「부산」 또는 경남 시군 이름(창원·김해…, events.region 과 같은 표기)
  out        검색된 같은 이름 장소가 모두 부산·경남 밖. sido 에 시·도
  ambiguous  같은 이름이 안팎(또는 부산·경남 안 여러 시군)에 있고 캡션으로도 못 고름
  not_found  검색 결과에 이름이 맞는 장소가 없음(캡션 지명은 hint 에만 적고 판정에 쓰지 않는다)
  이름 비교는 앞의 종류 말(복합문화공간·문화공간·대안공간…)을 떼고도 한다 — «복합문화공간 메자닌» ↔ «메자닌 북가좌»(2026-12-01 운영자
  «서울이 확실한 것은 올라오면 안되지»: 서울 지점만 검색됐는데 이름 비교가 빗나가 not_found → 사람 판단으로 왔다).
  no_venue   장소 이름이 비었음

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8):
  python tools/venue_region.py "갤러리 이배" [--text "<캡션>"] [--account @계정]
  python tools/venue_region.py --batch <목록.json>      # [{"key","venue","text","account"}] → 줄마다 판정(JSON 배열)
  python tools/venue_region.py hold <게시물 주소> --account @계정 --title "행사명" --venue "장소" [--start --end --text --category]
        → 판정이 ambiguous·not_found 인 글을 대기함 «사람 판단»(review_reason=venue_unclear)에 넣는다. 이미 있으면 넣지 않는다.
          판정이 out(부산·경남 밖이 확실)이면 넣지 않는다.

DB 는 읽기만 한다(hold 만 raw_posts 에 한 줄 넣음). 키 값은 출력하지 않는다.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime

import requests

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402

load_dotenv(".env.local")
load_dotenv(".env")
from venue_norm import name_matches, naver_to_wgs84, normalize_venue, strip_html, _squash  # noqa: E402

NAVER_URL = "https://naverapihub.apigw.ntruss.com/search/v1/local"
GN = ["창원", "진주", "통영", "사천", "김해", "밀양", "거제", "양산", "의령", "함안", "창녕", "고성", "남해", "하동",
      "산청", "함양", "거창", "합천"]
# 캡션 지명 → 지역. 다른 도시에도 있는 구 이름(중구·서구·동구·남구·북구·강서구)은 쓰지 않는다.
BUSAN_HINTS = ["부산", "해운대", "부산진", "서면", "전포", "동래", "영도", "사하", "금정", "연제", "수영구", "광안", "사상",
               "기장", "남포동", "광복동", "센텀", "기장군", "해운대구", "동래구", "사하구", "금정구", "연제구", "사상구"]
OUT_HINTS = ["서울", "경기", "인천", "대구", "대전", "광주광역", "울산", "세종", "제주", "강원", "충북", "충남", "충청",
             "전북", "전남", "전라", "경북", "경상북도", "성수동", "홍대", "강남", "종로", "을지로", "한남동", "연남동", "부천", "수원", "성남"]
# 장소 이름 앞의 종류 말. 이름 비교 때 떼어 본다(뗀 뒤 3자 이상일 때만)
_KIND_HEAD = re.compile(r"^(?:복합문화예술공간|복합문화공간|문화예술공간|복합예술공간|복합공간|문화공간|대안공간|전시공간|예술공간)\s*")
SIDO_SHORT = {"서울특별시": "서울", "부산광역시": "부산", "대구광역시": "대구", "인천광역시": "인천", "광주광역시": "광주",
              "대전광역시": "대전", "울산광역시": "울산", "세종특별자치시": "세종", "경기도": "경기", "강원특별자치도": "강원",
              "강원도": "강원", "충청북도": "충북", "충청남도": "충남", "전북특별자치도": "전북", "전라북도": "전북",
              "전라남도": "전남", "경상북도": "경북", "경상남도": "경남", "제주특별자치도": "제주"}


def out(x):
    print(json.dumps(x, ensure_ascii=False, indent=1))


def region_of_address(addr: str):
    """주소 → (시도 짧은 이름, 피카 지역 표기 또는 None). 부산 → '부산', 경남 → 시군 이름."""
    parts = (addr or "").split()
    if not parts:
        return None, None
    sido = SIDO_SHORT.get(parts[0], parts[0][:2])
    if sido == "부산":
        return "부산", "부산"
    if sido == "경남" and len(parts) > 1:
        sg = re.sub(r"(시|군)$", "", parts[1])
        return "경남", sg if sg in GN else None
    return sido, None


def core_name(name: str) -> str:
    """«복합문화공간 메자닌» → «메자닌». 떼고 남는 것이 3자 미만이면 그대로."""
    s = re.sub(r"\s+", " ", normalize_venue(name) or name or "").strip()
    c = _KIND_HEAD.sub("", s).strip()
    return c if c != s and len(_squash(c)) >= 3 else s


def same_place(base: str, found: str) -> bool:
    return name_matches(base, found) or name_matches(core_name(base), core_name(found))


def hints_in(text: str) -> dict:
    t = text or ""
    found = {"부산": any(h in t for h in BUSAN_HINTS)}
    for g in GN:
        if g == "고성":  # 강원 고성과 겹친다 — 「경남 고성」「고성군」만
            found[g] = "경남 고성" in t or "고성군" in t
        else:
            found[g] = g in t
    found["경남"] = "경남" in t or "경상남도" in t
    outs = [h for h in OUT_HINTS if h in t]
    return {"in": [k for k, v in found.items() if v and k != "경남"], "gn_word": found["경남"], "out": outs}


_venues = None


def known_venue(name: str):
    """피카 장소 표에서 좌표 확인된 같은 이름. 못 닿으면 None."""
    global _venues
    if _venues is None:
        try:
            from database import Database
            sb = Database().supabase
            _venues = sb.table("venues").select("name,aliases,region,address,geo_status").eq("geo_status", "confirmed").execute().data or []
        except Exception:
            _venues = []
    key = _squash(normalize_venue(name))
    if len(key) < 3:
        return None
    for v in _venues:
        names = [v.get("name") or ""] + list(v.get("aliases") or [])
        if any(_squash(normalize_venue(n)) == key for n in names if n):
            return v
    return None


def account_region(account: str):
    if not account:
        return None
    acc = account.strip().lstrip("@").lower()
    try:
        from database import Database
        sb = Database().supabase
        rows = sb.table("whitelist").select("value,region").eq("type", "instagram").ilike("value", f"%{acc}%").execute().data or []
    except Exception:
        return None
    for r in rows:
        v = (r.get("value") or "").lower().rstrip("/")
        if v.endswith(acc) and r.get("region"):
            return r["region"]
    return None


def naver(query: str) -> list:
    cid, sec = os.getenv("NAVER_SEARCH_CLIENT_ID"), os.getenv("NAVER_SEARCH_CLIENT_SECRET")
    if not (cid and sec):
        raise RuntimeError("네이버 검색 키 없음(collector/.env.local NAVER_SEARCH_CLIENT_ID·SECRET)")
    r = requests.get(NAVER_URL, params={"query": query, "display": 5, "format": "json"},
                     headers={"X-NCP-APIGW-API-KEY-ID": cid, "X-NCP-APIGW-API-KEY": sec}, timeout=15)
    r.raise_for_status()
    res = []
    for it in r.json().get("items", []):
        ll = naver_to_wgs84(it.get("mapx"), it.get("mapy"))
        res.append({"name": strip_html(it.get("title", "")), "address": it.get("roadAddress") or it.get("address") or "",
                    "category": it.get("category", ""), "lat": ll[0] if ll else None, "lng": ll[1] if ll else None})
    return res


# 글에 적힌 도로명·지번 주소: «부산 연제구 중앙대로 1079», «경남 진주시 촉석로190번길 3», «서울 마포구 와우산로 12»
ADDR = re.compile(r"(서울특별시|서울|부산광역시|부산|대구광역시|대구|인천광역시|인천|광주광역시|대전광역시|대전|울산광역시|울산|세종특별자치시|"
                  r"경기도|경기|강원특별자치도|강원도|강원|충청북도|충북|충청남도|충남|전북특별자치도|전라북도|전북|전라남도|전남|"
                  r"경상북도|경북|경상남도|경남|제주특별자치도|제주)\s+([가-힣]{1,6}(?:시|군|구))(?:\s+[가-힣]{1,6}구)?\s+"
                  r"[가-힣0-9]{1,12}(?:로|길|동|읍|면|리)(?:\s*\d+(?:번길|길)?)?\s*\d")
SIDO_ALIAS = {"서울": "서울특별시", "부산": "부산광역시", "대구": "대구광역시", "인천": "인천광역시", "대전": "대전광역시", "울산": "울산광역시",
              "경기": "경기도", "강원": "강원도", "충북": "충청북도", "충남": "충청남도", "전북": "전라북도", "전남": "전라남도",
              "경북": "경상북도", "경남": "경상남도", "제주": "제주특별자치도"}


def address_in(text: str):
    """글·장소 칸에 적힌 주소 → (주소 글, 시도, 피카 지역 또는 None). 없으면 None.
    운영자 2026-12-01 «장소가 스페이스 장천인데. 왜 다른 이름으로 검색해?» — 캡션에 «주소 : 부산 연제구 중앙대로 1079» 가
    있었는데 이름 검색이 다른 이름으로 빗나갔다. 글에 주소가 있으면 검색보다 먼저 그 주소로 정한다."""
    found = []
    for m in ADDR.finditer(text or ""):
        full = SIDO_ALIAS.get(m.group(1), m.group(1))
        sido, reg = region_of_address(f"{full} {m.group(2)}")
        found.append((m.group(0), sido, reg))
    if not found:
        return None
    # 순회 공연처럼 주소가 여럿이면 부산·경남 주소를 먼저 쓴다(다른 도시 주소 하나로 빼지 않는다)
    return next((f for f in found if f[2]), found[0])


def check(venue: str, text: str = "", account: str = "") -> dict:
    venue = (venue or "").strip()
    if not venue:
        return {"venue": venue, "verdict": "no_venue"}
    got = address_in(f"{venue} {text}")
    if got:
        addr, sido, reg = got
        if reg:
            return {"venue": venue, "verdict": "in", "region": reg, "by": "글에 적힌 주소", "evidence": [{"address": addr}]}
        if sido not in ("부산", "경남"):
            return {"venue": venue, "verdict": "out", "sido": [sido], "by": "글에 적힌 주소", "evidence": [{"address": addr}]}
    kv = known_venue(venue)
    if kv and kv.get("region"):
        return {"venue": venue, "verdict": "in", "region": kv["region"], "by": "피카 장소 표",
                "evidence": [{"name": kv.get("name"), "address": kv.get("address")}]}
    base = re.sub(r"\s+", " ", normalize_venue(venue) or venue).strip()
    queries = list(dict.fromkeys([base, core_name(base), f"{base} 부산", f"{base} 경남"]))
    cands, errors = {}, []
    for q in queries:
        try:
            for c in naver(q):
                cands.setdefault((c["name"], c["address"]), c)
        except Exception as e:  # 네트워크·키 문제는 판정에 쓰지 않는다
            errors.append(f"{q}: {type(e).__name__}")
        time.sleep(0.15)
    named = [c for c in cands.values() if same_place(base, c["name"])]
    h = hints_in(f"{venue} {text}")
    acc_reg = account_region(account)
    res = {"venue": venue, "query": queries, "hint": {**h, "account_region": acc_reg}}
    if errors and not cands:
        return {**res, "verdict": "not_found", "error": errors, "note": "검색 실패 — 판정 못 함"}
    if not named:
        return {**res, "verdict": "not_found", "evidence": [{"name": c["name"], "address": c["address"]} for c in list(cands.values())[:5]],
                "note": "이름이 맞는 장소가 검색되지 않음"}
    rows = []
    for c in named:
        sido, reg = region_of_address(c["address"])
        rows.append({**c, "sido": sido, "region": reg})
    ev = [{"name": r["name"], "address": r["address"], "region": r["region"] or r["sido"]} for r in rows]
    inside = [r for r in rows if r["region"]]
    outside = [r for r in rows if not r["region"]]
    regs = sorted({r["region"] for r in inside})
    if inside and not outside and len(regs) == 1:
        return {**res, "verdict": "in", "region": regs[0], "by": "네이버 지역 검색", "evidence": ev}
    if outside and not inside:
        local = h["in"] or h["gn_word"] or (acc_reg in GN + ["부산", "경남"])
        if local:  # 검색은 밖인데 캡션·계정은 부산·경남 → 같은 이름의 부산·경남 장소가 검색에 안 나왔을 수 있다. 빼지 않는다
            return {**res, "verdict": "ambiguous", "evidence": ev,
                    "note": "검색된 같은 이름 장소는 부산·경남 밖이지만 캡션·계정 지명은 부산·경남 — 확인 필요"}
        return {**res, "verdict": "out", "sido": sorted({r["sido"] for r in outside}), "by": "네이버 지역 검색", "evidence": ev}
    # 안팎 또는 안의 여러 시군 → 캡션·계정 지명으로 고른다
    pick = [r for r in regs if r in h["in"] or r == acc_reg]
    if len(pick) == 1 and not h["out"]:
        return {**res, "verdict": "in", "region": pick[0], "by": "네이버 지역 검색 + 캡션·계정 지명", "evidence": ev}
    if outside and not pick and h["out"] and not h["in"]:
        return {**res, "verdict": "out", "sido": sorted({r["sido"] for r in outside}), "by": "네이버 지역 검색 + 캡션 지명", "evidence": ev}
    return {**res, "verdict": "ambiguous", "evidence": ev, "note": "같은 이름 장소가 여러 곳 — 캡션으로도 못 고름"}


def cmd_hold(a):
    """판정이 ambiguous·not_found 인 글을 대기함 «판별 대기»에 넣는다(판별 뒤에 사람 판단·동의 필요로 간다). insta_state.py add-consent 와 같은 모양의 줄."""
    from database import Database
    m = re.search(r"/(?:p|reel)/([A-Za-z0-9_-]+)", a.post_url)
    if not m:
        print(json.dumps({"ok": False, "error": "인스타 게시물 주소가 아니다"}, ensure_ascii=False)); sys.exit(1)
    code = m.group(1)
    sb = Database().supabase
    have = sb.table("raw_posts").select("id,status,content").ilike("source_url", f"%{code}%").execute().data or []
    if have:
        r = have[0]
        out({"ok": True, "raw_id": r["id"], "exists": True, "status": r["status"],
             "bucket": (r.get("content") or {}).get("review_bucket"), "note": "이미 대기함·DB에 있음 — 바꾸지 않음"})
        return
    # 넣기 전에 중복부터(2026-12-05 운영자 «먼저 중복 확인하고 승인하도록»): 공개 행사·공개 전 수집분·승인한 글과 같으면 넣지 않는다
    cwd = os.getcwd()
    sys.path.insert(0, os.path.join(HERE, "tools"))
    try:
        import triage_review
    finally:
        os.chdir(cwd)
    d = triage_review.dup_check(sb, {"source_url": f"https://www.instagram.com/p/{code}/",
                                     "content": {"title": a.title, "description": a.text or "",
                                                 "ai_suggestion": {"venue": a.venue or "", "date_start": a.start or None,
                                                                   "date_end": a.end or a.start or None}}})
    if d.get("dup_of"):
        out({"ok": True, "added": False, "duplicate_of": d["dup_of"], "against": d["against"], "note": "이미 있는 행사 — 넣지 않음"})
        return
    v = check(a.venue, a.text, a.account)
    if v["verdict"] == "out":  # 부산·경남 밖이 확실 → 사람 판단에 올리지 않는다(운영자 2026-12-01)
        out({"ok": True, "added": False, "verdict": "out", "sido": v.get("sido"), "note": "부산·경남 밖 장소 — 넣지 않음"})
        return
    now = datetime.now().astimezone().isoformat()
    ev = "; ".join(f"{e.get('name')}({e.get('address')})" for e in (v.get("evidence") or [])[:4]) or "검색 결과 없음"
    note = (f"장소 확인 필요: «{a.venue}» 검색 결과 {ev}" if v["verdict"] != "no_venue" else "장소 확인 필요: 캡션에서 장소를 못 읽음")
    row = {
        "source": "인스타그램", "source_id": f"ig_{code}_0", "source_url": f"https://www.instagram.com/p/{code}/",
        "image_urls": [], "status": "REVIEW",
        "content": {
            "title": a.title, "description": a.text or "",
            "ai_suggestion": {"role": a.role, "account": a.account.lstrip("@"), "author": a.account.lstrip("@"),
                              "category": a.category, "venue": a.venue or "", "region": "",
                              "date_start": a.start or None, "date_end": a.end or a.start or None, "date_parsed": bool(a.start),
                              "image_only": False, "poster_url": f"https://www.instagram.com/p/{code}/media/?size=l",
                              "extracted_by": "insta_bookmark"},
            "venue_check": v,
            # 사람 판단에 바로 넣지 않고 «판별 대기»에 둔다(2026-12-05: 12/5 오전 이 길로 사람 판단에 들어간 7건을 판별이 다시 보니
            # 반려 4·중복 1·동의 필요 2였다). 판별(Claude)이 본문·포스터로 행사·중복·지역을 정한 뒤에만 사람 판단으로 간다
            "review_bucket": "screen", "review_reason": "needs_screen", "review_bucket_at": now, "review_note": note},
    }
    res = sb.table("raw_posts").insert(row).execute()
    rid = res.data[0]["id"]
    p = subprocess.run([sys.executable, os.path.join(HERE, "tools", "store_review_posters.py"), "--apply", "--ids", rid],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    out({"ok": True, "raw_id": rid, "added": True, "verdict": v["verdict"], "poster_stored": p.returncode == 0})


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "hold":
        p = argparse.ArgumentParser(prog="venue_region.py hold")
        p.add_argument("post_url"); p.add_argument("--account", required=True); p.add_argument("--title", required=True)
        p.add_argument("--venue", default=""); p.add_argument("--start", default=""); p.add_argument("--end", default="")
        p.add_argument("--text", default=""); p.add_argument("--category", default="행사")
        p.add_argument("--role", default="group", choices=["group", "artist", "official", "informant"])
        cmd_hold(p.parse_args(sys.argv[2:]))
        return
    p = argparse.ArgumentParser()
    p.add_argument("venue", nargs="?", default="")
    p.add_argument("--text", default="")
    p.add_argument("--account", default="")
    p.add_argument("--batch", help='[{"key","venue","text","account"}] JSON 파일')
    a = p.parse_args()
    if a.batch:
        items = json.load(open(a.batch, encoding="utf-8"))
        out([{"key": it.get("key"), **check(it.get("venue", ""), it.get("text", ""), it.get("account", ""))} for it in items])
    else:
        out(check(a.venue, a.text, a.account))


if __name__ == "__main__":
    main()
