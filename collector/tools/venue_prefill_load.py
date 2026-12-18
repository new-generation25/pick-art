"""공간 설문 사전조사 값을 초대 줄(venue_survey_invites.prefill)에 넣는다.

설계: docs/partner/venue_survey_confirm_design_2026-12-18.md 6절. 입력: docs/partner/venue_prefill/merged_<날짜>.json.
prefill 칸(jsonb)은 앱 세션이 만든다. 칸이 없으면 이 도구는 아무것도 쓰지 않고 멈춘다.

사용 (저장소 루트, PYTHONIOENCODING=utf-8):
  python collector/tools/venue_prefill_load.py 2026-12-18            미리보기(쓰지 않음)
  python collector/tools/venue_prefill_load.py 2026-12-18 --apply    prefill 이 비어 있는 초대 줄에만 넣기
  python collector/tools/venue_prefill_load.py 2026-12-18 --apply --overwrite   이미 있는 값도 바꾸기
"""
import argparse, json, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "collector"))
from dotenv import load_dotenv  # noqa: E402

load_dotenv(os.path.join(ROOT, "collector", ".env.local"))
from database import Database  # noqa: E402

KEEP = ("value", "source_url", "kind", "quote", "source_date", "old", "note", "partial")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("day")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--overwrite", action="store_true")
    a = ap.parse_args()
    merged = json.load(open(os.path.join(ROOT, "docs/partner/venue_prefill", f"merged_{a.day}.json"), encoding="utf-8"))["venues"]
    sb = Database().supabase
    try:
        cur = {r["token"]: r.get("prefill") for r in sb.table("venue_survey_invites").select("token,prefill").execute().data}
    except Exception as e:
        print(f"prefill 칸이 아직 없음 — 앱 세션이 칸을 만든 뒤 다시 실행: {e}")
        sys.exit(1)
    n_write = n_skip = 0
    for v in merged:
        if v["token"] not in cur:
            continue
        pre = {k: {x: f[x] for x in KEEP if x in f} for k, f in (v.get("fields") or {}).items()}
        if v.get("pica_counts"):
            pre["pica_counts"] = v["pica_counts"]
        if not pre or (cur[v["token"]] and not a.overwrite):
            n_skip += 1
            continue
        n_write += 1
        if a.apply:
            sb.table("venue_survey_invites").update({"prefill": pre}).eq("token", v["token"]).execute()
    print(f"{'넣음' if a.apply else '넣을 것(미리보기)'} {n_write}곳 · 건너뜀 {n_skip}곳")


if __name__ == "__main__":
    main()
