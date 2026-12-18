"""공간 설문 사전조사 결과 합치기 — 웹 조사(시범+4묶음) + KOPIS 공연시설(부산·경남 전체) + 피카 행사 숫자.

운영자 2026-12-18 «콘텐츠 관련한 사전조사가 필요한 부분은 지금 미리 하고, 그 내용의 확인이나 빈부분을 묻는 질문으로 구성해»,
«코피스에 기존 정보가 다 있잖아».

입력(docs/partner/venue_prefill/)
  web_pilot_*.json, web_batch1~4_*.json  공간마다 fields{키: {value, source_url, quote, kind, ...}}, flags
  kopis_facilities_busan_gyeongnam_*.json  KOPIS 공연시설 상세 411곳
  prefill_<날짜>.json                     venue_prefill.py 결과(피카 행사 숫자 등)
출력
  merged_<날짜>.json  공간마다 fields(출처 붙은 값) · kopis(맞춘 시설) · flags · 묻지 않을 칸/확인할 칸/빈칸
  merged_<날짜>.md    채움 통계, 대상에서 뺄 곳, 유형을 다시 볼 곳

사용 (저장소 루트에서, PYTHONIOENCODING=utf-8): python collector/tools/venue_prefill_merge.py 2026-12-18
"""
import glob, json, os, re, sys
from collections import Counter, defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
D = os.path.join(ROOT, "docs", "partner", "venue_prefill")
DAY = sys.argv[1] if len(sys.argv) > 1 else "2026-12-18"


def load(p):
    return json.load(open(p, encoding="utf-8"))


def addr_key(a):
    """도로명 + 건물번호까지만 비교한다(시·구, 괄호, 층·호 뺌)."""
    a = re.sub(r"\(.*?\)", "", a or "")
    a = re.sub(r"(부산광역시|부산시|경상남도|경남)", "", a)
    m = re.search(r"([가-힣0-9]+(?:로|길)(?:\s*\d+(?:번길|번안길|길))?)\s*(\d+(?:-\d+)?)", a)
    return (re.sub(r"\s+", "", m.group(1)) + m.group(2)) if m else ""


def name_key(n):
    return re.sub(r"[\s()\[\]·.,\-_/]|부산|창원|김해|진주|\d관", "", (n or "").lower())


# ---------- 읽기 ----------
web = {}
for p in sorted(glob.glob(os.path.join(D, f"web_*_{DAY}.json"))):
    for v in load(p)["venues"]:
        web[v["token"]] = v
pre = {v["token"]: v for v in load(os.path.join(D, f"prefill_{DAY}.json"))["venues"]}
kop = load(os.path.join(D, f"kopis_facilities_busan_gyeongnam_{DAY}.json"))
kop_by_addr = defaultdict(list)
for k in kop:
    if addr_key(k.get("address")):
        kop_by_addr[addr_key(k["address"])].append(k)

# KOPIS 칸 → 웹 조사 키
KOPIS_FIELDS = {
    "seats_or_capacity": lambda k: f"{k['seats']}석" + (f" (관 {len(k['halls'])}개)" if len(k.get("halls") or []) > 1 else "") if str(k.get("seats") or "").strip() not in ("", "0") else None,  # KOPIS 0 = 미등록
    "open_year": lambda k: k.get("open_year") or None,
    "parking": lambda k: "주차장 등록됨" if k.get("parking") == "Y" else None,
    "elevator": lambda k: "엘리베이터 등록됨" if k.get("elevator") == "Y" else None,
    "wheelchair": lambda k: ", ".join(x for x, y in (("경사로", k.get("ramp")), ("장애인 화장실", k.get("rest_barrier")),
                                                     ("장애인 주차", k.get("park_barrier"))) if y == "Y") or None,
}


def match_kopis(name, address):
    hits = kop_by_addr.get(addr_key(address), []) if address else []
    if not hits:
        n = name_key(name)
        hits = [k for k in kop if n and len(n) >= 3 and (n in name_key(k["name"]) or name_key(k["name"]) in n)]
    return hits


merged, stats_type, stats_field = [], defaultdict(list), Counter()
excluded, retype, closed = [], [], []
for tok, p in pre.items():
    w = web.get(tok, {})
    fields = dict(w.get("fields") or {})
    addr = (fields.get("address") or {}).get("value") or (p["items"].get("c_address") or {}).get("value") or ""
    ks = match_kopis(p["name"], addr) if p["type"] in ("theater", "music", "special") else []
    if ks:
        k = ks[0]
        src = f"https://www.kopis.or.kr/por/db/pblprfrFclty/pblprfrFcltyView.do?mt10Id={k['id']}"
        for key, fn in KOPIS_FIELDS.items():
            val = fn(k)
            if val and key not in fields:
                fields[key] = {"value": val, "source_url": src, "kind": "KOPIS", "quote": f"KOPIS 공연시설 {k['name']}"}
        if not fields.get("address") and k.get("address"):
            fields["address"] = {"value": k["address"], "source_url": src, "kind": "KOPIS", "quote": k["name"]}
    # 피카 행사 숫자(작품 수·기간 합)는 숫자 문항의 «피카가 센 값»으로 따로 둔다
    counts = {}
    ev = p.get("events") or {}
    if ev and (ev.get("performances") or ev.get("exhibitions")):
        counts = {"performances": ev["performances"], "performance_days": ev["performance_days"],
                  "exhibitions": ev["exhibitions"], "exhibition_days": ev["exhibition_days"],
                  "source": "피카에 실린 행사(지난 1년) — 피카가 못 실은 행사는 빠져 있음"}
    flags = w.get("flags") or {}
    row = {"token": tok, "name": p["name"], "type": p["type"], "region": p.get("region"), "handle": p.get("handle"),
           "fields": fields, "kopis": [{"id": k["id"], "name": k["name"]} for k in ks[:3]], "pica_counts": counts,
           "flags": flags, "notes": w.get("notes")}
    merged.append(row)
    stats_type[p["type"]].append(len(fields))
    stats_field.update(fields.keys())
    fl = json.dumps(flags, ensure_ascii=False)
    if flags.get("region_mismatch") or re.search(r"극단|작가|개인 계정|단체|페스티벌|프로그램", fl) and "type_mismatch" in flags and not fields:
        excluded.append(row)
    if flags.get("closed"):
        closed.append(row)
    if flags.get("type_mismatch"):
        retype.append(row)

out = {"made": DAY, "rule": "값마다 출처(source_url·kind). KOPIS «N»은 «없음»으로 쓰지 않는다. 작품 단위 값은 note 에 «작품 ○○ 기준». 숫자는 피카에 실린 행사 기준.",
       "venues": merged}
json.dump(out, open(os.path.join(D, f"merged_{DAY}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)

n = len(merged)
tot = sum(len(r["fields"]) for r in merged)
lines = [f"# 공간 설문 사전조사 합친 결과 ({DAY})", "",
         f"- 공간 {n}곳, 출처 붙은 칸 {tot}개, 곳당 평균 {tot / n:.1f}칸. KOPIS 시설과 맞춘 곳 {sum(1 for r in merged if r['kopis'])}곳, 피카 행사 숫자가 있는 곳 {sum(1 for r in merged if r['pica_counts'])}곳.",
         "- 유형별 평균 칸: " + ", ".join(f"{t} {len(x)}곳 {sum(x) / len(x):.1f}" for t, x in sorted(stats_type.items())),
         "", "## 칸별로 채운 곳 수", ""]
lines += [f"- {k}: {c}" for k, c in stats_field.most_common()]
lines += ["", "## 대상에서 빼거나 다시 확인할 곳(지역·정체 문제)", ""]
lines += [f"- {r['name']} ({r['handle']}): {json.dumps(r['flags'], ensure_ascii=False)[:200]}" for r in excluded]
lines += ["", "## 문을 닫았거나 쉬는 흔적", ""]
lines += [f"- {r['name']}: {str(r['flags'].get('closed'))[:160]}" for r in closed]
lines += ["", "## 유형을 다시 볼 곳", ""]
lines += [f"- {r['name']} [{r['type']}]: {str(r['flags'].get('type_mismatch'))[:160]}" for r in retype]
open(os.path.join(D, f"merged_{DAY}.md"), "w", encoding="utf-8").write("\n".join(lines) + "\n")
print("\n".join(lines[:6]))
print(f"뺄 곳 {len(excluded)} · 닫힘 {len(closed)} · 유형 재검토 {len(retype)}")
