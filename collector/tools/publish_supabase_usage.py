"""Supabase 전송량(Egress) 현황을 ops_snapshots 의 supabase_usage 한 줄로 올린다. 관리자 «현황 › 전송량»이 읽는다.

읽는 것
  collector/logs/supabase_usage.jsonl   날짜별 대시보드 숫자(예약 작업 pick-art-supabase-usage 가 매일 덧붙임, git 제외)
  docs/plan/supabase_egress.json         한도·유예 기한·고친 것(커밋)·원인·남은 후보
쓰는 것  ops_snapshots.supabase_usage (덮어씀, 관리자만 읽는 표)
고친 것마다 main 에 들어갔는지(배포)는 main·origin/main 의 커밋 제목으로 맞춰 본다(main 은 cherry-pick 이라 해시가 다르다).

사용: python collector/tools/publish_supabase_usage.py [--dry]   (--dry 는 DB 에 쓰지 않고 내용만 보인다)
"""
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COLLECTOR = ROOT / "collector"
USAGE = COLLECTOR / "logs" / "supabase_usage.jsonl"
PLAN = ROOT / "docs" / "plan" / "supabase_egress.json"


def read_usage(path=USAGE):
    """jsonl → (날짜별 마지막 값 목록, 가장 늦게 읽은 주기 누계 줄)"""
    days, latest = {}, None
    if not path.exists():
        return [], None
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            r = json.loads(line)
        except ValueError:
            continue
        d = r.get("day_utc")
        if d and (d not in days or (r.get("checked_at") or "") >= (days[d].get("checked_at") or "")):
            days[d] = r
        if r.get("cycle_egress_gb") is not None and (latest is None or (r.get("checked_at") or "") >= (latest.get("checked_at") or "")):
            latest = r
    out = [{"day": d, "egress_mb": r.get("egress_mb"), "postgrest_mb": r.get("postgrest_mb"), "storage_mb": r.get("storage_mb"),
            "checked_at": r.get("checked_at")} for d, r in sorted(days.items())]
    return out, latest


def git(*args):
    try:
        return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True, encoding="utf-8", timeout=30).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


def subject(commit):
    return git("log", "-1", "--format=%s", commit).strip()


def main_subjects():
    """main·origin/main 의 최근 커밋 제목 → 해시"""
    out = {}
    for ref in ("origin/main", "main"):
        for line in git("log", ref, "-n", "400", "--format=%h%x09%s").splitlines():
            h, _, s = line.partition("\t")
            if s:
                out.setdefault(s.strip(), h)
    return out


def mark_deploy(fixes, on_main=None, subject_of=subject):
    """fix 마다 deploy: «바로 동작»(수집기, PC) · «배포됨 <main 해시>» · «배포 대기»"""
    on_main = main_subjects() if on_main is None else on_main
    out = []
    for f in fixes:
        f = dict(f)
        if f.get("where") == "수집기":
            f["deploy"] = "PC 바로 동작"
        elif f.get("main"):
            f["deploy"] = f"배포됨 {f['main']}"
        else:
            hit = on_main.get(subject_of(f["commit"])) if f.get("commit") else None
            f["deploy"] = f"배포됨 {hit}" if hit else "배포 대기"
        out.append(f)
    return out


def build(usage_path=USAGE, plan_path=PLAN, on_main=None, subject_of=subject):
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    days, latest = read_usage(usage_path)
    cycle = None
    if latest:
        cycle = {"start": latest.get("cycle_start"), "egress_gb": latest.get("cycle_egress_gb"),
                 "cached_egress_gb": latest.get("cached_egress_gb"), "checked_at": latest.get("checked_at")}
    return {"meta": plan["meta"], "days": days, "cycle": cycle,
            "fixes": mark_deploy(plan.get("fixes", []), on_main, subject_of),
            "causes": plan.get("causes", []), "remaining": plan.get("remaining", [])}


def main() -> int:
    data = build()
    waiting = sum(1 for f in data["fixes"] if f["deploy"] == "배포 대기")
    line = f"하루 숫자 {len(data['days'])}일, 고친 것 {len(data['fixes'])}건(배포 대기 {waiting})"
    if "--dry" in sys.argv:
        print(json.dumps(data, ensure_ascii=False, indent=1))
        print(f"(DB 에 쓰지 않음) {line}")
        return 0
    sys.path.insert(0, str(COLLECTOR))
    os.chdir(COLLECTOR)
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    from database import Database
    table = Database().supabase.table("ops_snapshots")
    now = datetime.now(timezone.utc).isoformat()
    table.upsert({"name": "supabase_usage", "data": data, "updated_at": now}, on_conflict="name").execute()
    got = (table.select("data").eq("name", "supabase_usage").execute().data or [{}])[0].get("data")
    if got != data:
        print("❌ 전송량 자료 확인 실패: 올린 내용과 DB 내용이 다르다")
        return 1
    print(f"✅ 전송량 자료 올림 ({line})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
