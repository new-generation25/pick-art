"""discover_instagram.try_score: 프로필 화면을 못 열어도 그 계정만 건너뛴다 (2026-11-26·27 오후 회차 실패)."""
import asyncio
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import discover_instagram as d  # noqa: E402


def run(coro):
    return asyncio.run(coro)


def test_returns_score_when_page_opens():
    async def score(page, handle):
        return {"score": 7}
    skipped = []
    assert run(d.try_score(None, "ok_account", skipped, score=score, wait=0)) == {"score": 7}
    assert skipped == []


def test_none_means_no_such_account_not_skip():
    async def score(page, handle):
        return None
    skipped = []
    assert run(d.try_score(None, "gone", skipped, score=score, wait=0)) is None
    assert skipped == []


def test_retries_once_then_succeeds():
    calls = []

    async def score(page, handle):
        calls.append(handle)
        if len(calls) == 1:
            raise TimeoutError("Page.goto: Timeout 30000ms exceeded.")
        return {"score": 3}
    skipped = []
    assert run(d.try_score(None, "slow", skipped, score=score, wait=0)) == {"score": 3}
    assert len(calls) == 2 and skipped == []


def test_two_failures_skip_this_account_only():
    async def score(page, handle):
        raise TimeoutError("Page.goto: Timeout 30000ms exceeded.")
    skipped = []
    assert run(d.try_score(None, "korea_of_art", skipped, score=score, wait=0)) is d.SKIP
    assert skipped == ["korea_of_art: TimeoutError"]
