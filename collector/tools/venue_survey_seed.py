"""공간 안내 설문 시드 SQL 만들기 (specs/033-venue-survey).

- 문항 검사표(venue_survey_items): docs/partner/venue_survey_items.json 94문항 → 마이그레이션 끝에 붙일 INSERT
- 초대 링크(venue_survey_invites): docs/partner/venue_survey_targets.json 중 연락 계정(handle)이 있는 158곳
  토큰은 DB 가 만든다(gen_random_bytes 16바이트 → base64url 22자). 같은 handle 은 다시 넣지 않는다(다시 돌려도 안전).

실행(F:\\projects\\pick-art):
    python collector/tools/venue_survey_seed.py items    > (붙여 넣을 SQL)
    python collector/tools/venue_survey_seed.py invites  > (붙여 넣을 SQL)
"""
import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ITEMS = ROOT / "docs/partner/venue_survey_items.json"
TARGETS = ROOT / "docs/partner/venue_survey_targets.json"
TYPE_ID = {"연극 소극장": "theater", "전시 갤러리": "gallery", "음악 공연장": "music", "특수·복합": "special"}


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


def items_sql() -> str:
    d = json.load(io.open(ITEMS, encoding="utf-8"))
    rows = []
    for sec in d["sections"]:
        for it in sec["items"]:
            rows.append("(" + ", ".join([
                q(it["id"]), q(sec["id"]), str(sec["part"]), q(it["kind"]), "true" if it["required"] else "false",
                arr(it.get("options")), num(it.get("max_len")), num(it.get("max_pick")), arr(sec["applies"]), q(it["publish"]),
            ]) + ")")
    return (
        f"-- 문항 검사표 시드: {ITEMS.relative_to(ROOT).as_posix()} (version {d['version']}, {len(rows)}문항)\n"
        "INSERT INTO public.venue_survey_items (id, section, part, kind, required, options, max_len, max_pick, applies, publish) VALUES\n"
        + ",\n".join(rows)
        + "\nON CONFLICT (id) DO UPDATE SET section = EXCLUDED.section, part = EXCLUDED.part, kind = EXCLUDED.kind, required = EXCLUDED.required,\n"
        "    options = EXCLUDED.options, max_len = EXCLUDED.max_len, max_pick = EXCLUDED.max_pick, applies = EXCLUDED.applies, publish = EXCLUDED.publish;\n"
    )


def invites_sql() -> str:
    t = json.load(io.open(TARGETS, encoding="utf-8"))["targets"]
    rows = []
    for x in t:
        if not x.get("handle"):
            continue
        rows.append("(" + ", ".join([
            q(x["venue"]), q(x["handle"]), q(TYPE_ID[x["type"]]), q(x.get("region")), q(x.get("address") or None), q(x.get("consent")),
        ]) + ")")
    return (
        "-- 공간 안내 설문 초대 링크 (specs/033-venue-survey). collector/tools/venue_survey_seed.py invites 로 만들었다.\n"
        f"-- 대상: {TARGETS.relative_to(ROOT).as_posix()} 중 연락 계정이 있는 {len(rows)}곳. 토큰은 128비트 난수(base64url 22자).\n"
        "-- 공간 표(venues)에 같은 이름(또는 다른 표기)이 있으면 venue_id 를 잇는다. 같은 계정은 다시 넣지 않는다.\n"
        "INSERT INTO public.venue_survey_invites (token, venue_id, target_name, handle, type, region, address, consent_kind, source)\n"
        "SELECT rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '='),\n"
        "       (SELECT v.id FROM public.venues v WHERE v.name = t.name OR t.name = ANY (v.aliases) ORDER BY (v.name = t.name) DESC LIMIT 1),\n"
        "       t.name, t.handle, t.type, t.region, t.address, t.consent_kind, 'target'\n"
        "FROM (VALUES\n"
        + ",\n".join(rows)
        + "\n) AS t(name, handle, type, region, address, consent_kind)\n"
        "WHERE NOT EXISTS (SELECT 1 FROM public.venue_survey_invites i WHERE lower(i.handle) = lower(t.handle) AND i.source = 'target');\n"
    )


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    what = sys.argv[1] if len(sys.argv) > 1 else ""
    if what == "items":
        sys.stdout.write(items_sql())
    elif what == "invites":
        sys.stdout.write(invites_sql())
    else:
        sys.exit("사용법: venue_survey_seed.py items|invites")
