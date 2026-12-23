"""collector_runs_last 는 마지막 회차 줄만 담는다 (2026-12-23 관리자 메뉴 숫자 전송량)"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import ops_log  # noqa: E402


def test_last_run_rows_keeps_only_latest_run():
    rows = [{"run_at": "2026-12-23T01:00:00+00:00", "source": "a"},
            {"run_at": "2026-12-23T07:00:00+00:00", "source": "a"},
            {"run_at": "2026-12-23T07:00:00+00:00", "source": "b"},
            {"source": "no-time"}]
    got = ops_log.last_run_rows(rows)
    assert [r["source"] for r in got] == ["a", "b"]
    assert ops_log.last_run_rows([]) == []


def test_by_source_rows_last_run_and_zero_streak():
    """관리자 › 출처 화면용 출처별 묶음: 마지막 실행 + «성공인데 0건» 연속 횟수(healthBySource 와 같은 계산)"""
    rows = [
        {"run_at": "2026-12-23T07:00", "source": "a", "status": "SUCCESS", "found": 0},
        {"run_at": "2026-12-23T01:00", "source": "a", "status": "ok", "found": 0},
        {"run_at": "2026-12-22T07:00", "source": "a", "status": "SUCCESS", "found": 3},
        {"run_at": "2026-12-21T07:00", "source": "a", "status": "SUCCESS", "found": 0},
        {"run_at": "2026-12-23T07:00", "source": "b", "status": "FAILED", "found": 0},
        {"run_at": "2026-12-23T07:00", "source": "c", "status": "SUCCESS", "found": 0, "note": "일시 중지"},
        {"run_at": "2026-12-23T07:00"},
    ]
    got = {r["source"]: r for r in ops_log.by_source_rows(rows)}
    assert set(got) == {"a", "b", "c"}
    assert got["a"]["run_at"] == "2026-12-23T07:00" and got["a"]["zero_streak"] == 2
    assert got["b"]["zero_streak"] == 0 and got["b"]["status"] == "FAILED"
    assert got["c"]["zero_streak"] == 0
