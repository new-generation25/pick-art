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
