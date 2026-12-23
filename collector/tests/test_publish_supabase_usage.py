"""관리자 «현황 › 전송량» 자료: 날짜별 마지막 값, 주기 누계, 배포 표시"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import publish_supabase_usage as pu  # noqa: E402


def test_latest_value_per_day_and_cycle(tmp_path):
    p = tmp_path / "u.jsonl"
    rows = [
        {"checked_at": "2026-12-23T09:59:59+09:00", "day_utc": "2026-12-22", "egress_mb": 207.61, "postgrest_mb": 169.1, "storage_mb": 38.3, "cycle_start": "2026-12-20", "cycle_egress_gb": 0.658},
        {"checked_at": "2026-12-23T09:59:59+09:00", "day_utc": "2026-12-21", "egress_mb": 260.09, "cycle_start": "2026-12-20", "cycle_egress_gb": 0.658},
        {"checked_at": "2026-12-24T22:00:00+09:00", "day_utc": "2026-12-22", "egress_mb": 208.0, "cycle_start": "2026-12-20", "cycle_egress_gb": 1.1},
    ]
    p.write_text("\n".join(json.dumps(r) for r in rows) + "\n잘못된 줄\n", encoding="utf-8")
    days, latest = pu.read_usage(p)
    assert [d["day"] for d in days] == ["2026-12-21", "2026-12-22"]
    assert days[1]["egress_mb"] == 208.0
    assert latest["cycle_egress_gb"] == 1.1
    assert pu.read_usage(tmp_path / "없음.jsonl") == ([], None)


def test_deploy_marks():
    fixes = [{"where": "수집기", "commit": "a"}, {"where": "사이트", "commit": "b", "main": "m1"},
             {"where": "사이트", "commit": "c"}, {"where": "관리자", "commit": "d"}]
    subj = {"c": "perf: 목록 하나로", "d": "perf: 관리자 기억"}
    got = pu.mark_deploy(fixes, on_main={"perf: 목록 하나로": "zz9"}, subject_of=lambda h: subj.get(h, ""))
    assert [f["deploy"] for f in got] == ["PC 바로 동작", "배포됨 m1", "배포됨 zz9", "배포 대기"]
