"""공간 안내 설문 v2 시드 SQL 만들기 (2026-12-19 공개 전환).

문항 원본 docs/partner/venue_survey_items.json(콘텐츠 질 세션) = 화면 복사본 frontend/src/content/venue_survey_items.json
→ venue_survey_items_v2(문항 검사표) · venue_survey_types_v2(유형 id ↔ c_type 보기 글) INSERT.
같은 문항 id 가 여러 유형 묶음에 나오면(m_photo·m_genre 등) 보기(options)·유형(applies)을 합친다 — 서버는 «있는 보기인지»만 본다.

실행(F:\\projects\\pick-art):
    python collector/tools/venue_survey_seed_v2.py > (마이그레이션 끝에 붙일 SQL)
"""
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ITEMS = ROOT / "frontend/src/content/venue_survey_items.json"


def q(s):
    if s is None:
        return "NULL"
    return "'" + str(s).replace("'", "''") + "'"


def arr(xs):
    if xs is None:
        return "NULL"
    return "ARRAY[" + ", ".join(q(x) for x in xs) + "]::text[]"


def num(n):
    return "NULL" if n is None else str(int(n))


def merged(d):
    """문항 id → 합친 정의(첫 정의 + options·applies 합집합)"""
    out = {}
    for s in d["sections"]:
        for it in s["items"]:
            cur = out.get(it["id"])
            if cur is None:
                cur = out[it["id"]] = {
                    "id": it["id"], "section": s["id"], "part": s["part"], "kind": it["kind"],
                    "required": bool(it.get("required")), "options": list(it["options"]) if it.get("options") else None,
                    "max_len": it.get("max_len"), "max_pick": it.get("max_pick"), "max_num": it.get("max_num"),
                    "max_count": it.get("max_count"), "applies": list(s["applies"]), "publish": it.get("publish", "admin"),
                }
                continue
            if cur["kind"] != it["kind"] or cur["part"] != s["part"]:
                raise SystemExit(f"문항 {it['id']}: 묶음마다 종류·부가 다름 — 원본을 확인하세요")
            for o in it.get("options") or []:
                if o not in cur["options"]:
                    cur["options"].append(o)
            for t in s["applies"]:
                if t not in cur["applies"]:
                    cur["applies"].append(t)
    return out


def sql() -> str:
    d = json.load(io.open(ITEMS, encoding="utf-8"))
    lines = [f"-- 시드: frontend/src/content/venue_survey_items.json (판 {d['version']})"]
    lines.append("DELETE FROM public.venue_survey_types_v2;")
    lines.append("INSERT INTO public.venue_survey_types_v2 (id, label) VALUES")
    lines.append(",\n".join(f"({q(t['id'])}, {q(t['label'])})" for t in d["types"]) + ";")
    items = merged(d)
    lines.append("DELETE FROM public.venue_survey_items_v2;")
    lines.append("INSERT INTO public.venue_survey_items_v2 (id, section, part, kind, required, options, max_len, max_pick, max_num, max_count, applies, publish) VALUES")
    lines.append(",\n".join(
        f"({q(i['id'])}, {q(i['section'])}, {i['part']}, {q(i['kind'])}, {'true' if i['required'] else 'false'}, {arr(i['options'])}, "
        f"{num(i['max_len'])}, {num(i['max_pick'])}, {num(i['max_num'])}, {num(i['max_count'])}, {arr(i['applies'])}, {q(i['publish'])})"
        for i in items.values()) + ";")
    lines.append(f"UPDATE public.venue_survey_meta_v2 SET version = {q(d['version'])};")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    print(sql(), end="")
