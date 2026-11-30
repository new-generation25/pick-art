"""KOPIS 목록을 못 받으면 «0건 완료»가 아니라 실패로 적는다 (2026-11-30 부산 0건 사고)"""
import asyncio
import xml.etree.ElementTree as ET

import kopis_scraper as ks


class FakeDB:
    def check_duplicate_source(self, *_):
        return True  # 상세는 받지 않게(중복으로 센다)


def _run(monkeypatch, fail_sido):
    async def fake_xml(self, session, path, **params):
        if path == "pblprfr" and params.get("signgucode") == fail_sido:
            return None
        return ET.fromstring("<dbs><db><mt20id>PF1</mt20id><prfnm>t</prfnm></db></dbs>")
    monkeypatch.setattr(ks.KopisScraper, "_xml", fake_xml)
    monkeypatch.setattr(ks, "API_KEY", "x")
    sc = ks.KopisScraper.__new__(ks.KopisScraper)
    sc.db = FakeDB()
    return asyncio.run(sc.scrape("20261130", "20261201"))


def test_list_failure_is_reported(monkeypatch):
    r = _run(monkeypatch, "26")
    assert r["status"] == "FAIL"
    assert "목록 못 받음: 부산 1쪽" in r["summary"]
    assert any("부산 공연 목록" in f for f in r["failures"])


def test_all_lists_ok(monkeypatch):
    r = _run(monkeypatch, "none")
    assert r["status"] == "SUCCESS" and "목록 못 받음" not in r["summary"]


def test_xml_retries_once(monkeypatch):
    calls = []

    class Resp:
        def __init__(self, status): self.status = status
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def text(self): return "<dbs/>"

    class Session:
        def get(self, *a, **k):
            calls.append(1)
            return Resp(400 if len(calls) == 1 else 200)

    async def no_sleep(_): return None
    monkeypatch.setattr(ks.asyncio, "sleep", no_sleep)
    sc = ks.KopisScraper.__new__(ks.KopisScraper)
    root = asyncio.run(sc._xml(Session(), "pblprfr", signgucode="26"))
    assert root is not None and len(calls) == 2
