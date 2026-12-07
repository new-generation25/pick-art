"""tools/publish_verified.py 의 승인 후보(REVIEW + publish_approved_at) 공개 검사(가짜 DB·가짜 링크 확인).
실행: python -m pytest collector/tests -q"""
import asyncio
import json
import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import publish_verified as pv  # noqa: E402

TODAY = datetime.now(timezone(timedelta(hours=9))).date()
D1 = (TODAY + timedelta(days=10)).isoformat()
D2 = (TODAY + timedelta(days=12)).isoformat()
FAR = (TODAY + timedelta(days=200)).isoformat()
RANGE = (TODAY.isoformat(), (TODAY + timedelta(days=60)).isoformat())


class Res:
    def __init__(self, data, count=None):
        self.data, self.count = data, count


class Query:
    """supabase-py 질의 사슬 중 publish_verified 가 쓰는 것만"""

    def __init__(self, db, name):
        self.db, self.name, self.filters, self.op, self.payload, self.rng = db, name, [], "select", None, None

    def select(self, *_a, **_k):
        self.op = "select"; return self

    def update(self, payload):
        self.op, self.payload = "update", payload; return self

    def insert(self, payload):
        self.op, self.payload = "insert", payload; return self

    def eq(self, col, val):
        self.filters.append(lambda r: r.get(col) == val); return self

    def in_(self, col, vals):
        vals = set(vals)
        self.filters.append(lambda r: r.get(col) in vals); return self

    def order(self, *_a, **_k):
        return self

    def range(self, a, b):
        self.rng = (a, b); return self

    def execute(self):
        rows = self.db.tables.setdefault(self.name, [])
        if self.op == "insert":
            row = dict(self.payload, id=f"ev{len(rows) + 1}")
            rows.append(row)
            return Res([dict(row)])
        hit = [r for r in rows if all(f(r) for f in self.filters)]
        if self.op == "update":
            for r in hit:
                r.update(json.loads(json.dumps(self.payload)))
            return Res([dict(r) for r in hit])
        if self.rng:
            hit = hit[self.rng[0]:self.rng[1] + 1]
        elif len(hit) > 1000:  # PostgREST 기본 상한
            hit = hit[:1000]
        return Res(json.loads(json.dumps(hit)))


class FakeDB:
    def __init__(self, raw, events):
        self.tables = {"raw_posts": raw, "events": events}
        self.supabase = self

    def table(self, name):
        return Query(self, name)


def raw(rid, title, status="REVIEW", start=D1, end=D2, approved=True, url=None, **extra):
    c = {"title": title, "description": "캡션", "review_bucket": "candidate", "review_reason": "official_complete",
         "ai_suggestion": {"date_start": start, "date_end": end, "region": "김해", "venue": "문화회관",
                           "category": "공연", "poster_url": f"https://www.instagram.com/p/{rid}/media/?size=l"}}
    if approved:
        c["publish_approved_at"] = "2026-11-26T10:00:00+09:00"
    c.update(extra)
    return {"id": rid, "source": "인스타그램", "source_url": url or f"https://www.instagram.com/p/{rid}/",
            "status": status, "image_urls": [], "content": c}


def run(monkeypatch, tmp_path, rows, events=(), ids=None, bad_links=(), no_poster_ids=(), held=()):
    db = FakeDB(rows, list(events))
    db.tables["placeholder_images"] = []
    uploads = []

    async def fake_no_poster(_session, row, _shas, _skip=frozenset()):  # 포스터를 실제로 받지 않는다: no_poster_ids 에 든 수집분만 «포스터 없음»
        if row["id"] in no_poster_ids:
            row["_poster_hold"] = ("no_poster", "시험")
        return row["id"] in no_poster_ids

    async def fake_link(_session, url):
        return (url not in bad_links), (404 if url in bad_links else 200), url

    async def fake_upload(_sb, url, key):
        uploads.append(url)
        return None, f"https://x.supabase.co/storage/{key}.webp", None

    monkeypatch.setattr(pv, "Database", lambda: db)
    monkeypatch.setattr(pv, "check_link", fake_link)
    monkeypatch.setattr(pv, "process_and_upload_image", fake_upload)
    monkeypatch.setattr(pv, "no_poster", fake_no_poster)
    monkeypatch.setattr(pv, "held_hosts", lambda: set(held))
    monkeypatch.setattr(pv, "FUTURE_GAP", 0)  # 시험이 이 PC의 .cache/blocked_sites.json 을 읽지 않게
    monkeypatch.setattr(pv, "OUT_DIR", str(tmp_path))
    summary = asyncio.run(pv.main(RANGE[0], RANGE[1], False, ids=ids))
    return db, summary, uploads


def test_no_poster_is_not_published_and_stays_collected(monkeypatch, tmp_path):
    """포스터 없는 행사는 공개하지 않는다(운영자 2026-11-27). 수집분은 그대로 두어 다음 실행에서 다시 본다"""
    db, summary, _ = run(monkeypatch, tmp_path, [raw("np", "포스터 없는 대관 공연", status="COLLECTED", approved=False)],
                         ids=["np"], no_poster_ids={"np"})
    assert db.tables["events"] == [] and by_id(db, "np")["status"] == "COLLECTED"
    assert "포스터없음': 1" in summary


def test_no_poster_falls_back_to_other_source_with_poster(monkeypatch, tmp_path):
    """같은 행사(제목·시작일)의 다른 출처에 포스터가 있으면 그쪽을 공개하고, 포스터 없는 쪽은 중복으로 닫는다"""
    rows = [raw("p1", "같은 공연", status="COLLECTED", approved=False, url="https://a.example/1"),
            raw("p2", "같은 공연", status="COLLECTED", approved=False, url="https://b.example/2")]
    db, _, _ = run(monkeypatch, tmp_path, rows, ids=["p1", "p2"], no_poster_ids={"p1"})
    ev = db.tables["events"]
    assert len(ev) == 1 and ev[0]["raw_post_id"] == "p2"
    assert by_id(db, "p1")["status"] == "DUPLICATE"


def _png(seed: str, size=(300, 420)) -> bytes:
    """시험용 진짜 그림(주소마다 색이 달라 지문도 다르다)"""
    import hashlib
    import io
    from PIL import Image
    c = hashlib.md5(seed.encode()).digest()[:3]
    buf = io.BytesIO()
    Image.new("RGB", size, tuple(c)).save(buf, "PNG")
    return buf.getvalue()


def test_no_poster_detects_placeholder_by_fingerprint():
    """안내 그림(지문이 placeholder_images 에 있음)은 포스터 없음, 다른 그림은 포스터 있음, 주소 없음은 포스터 없음"""
    import hashlib

    class Resp:
        def __init__(self, body): self.body, self.status = body, 200
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def read(self): return self.body

    class Sess:
        def get(self, url, timeout=None, headers=None): return Resp(_png(url))

    ph = {hashlib.sha256(_png("https://x/placeholder.jpg")).hexdigest()}
    row = lambda u: {"image_urls": [u] if u else [], "content": {"ai_suggestion": {}}}  # noqa: E731
    assert asyncio.run(pv.no_poster(Sess(), row("https://x/placeholder.jpg"), ph)) is True
    assert asyncio.run(pv.no_poster(Sess(), row("https://x/real.jpg"), ph)) is False
    assert asyncio.run(pv.no_poster(Sess(), row(None), ph)) is True


def by_id(db, rid):
    return next(r for r in db.tables["raw_posts"] if r["id"] == rid)


def test_approved_candidate_is_published_with_uploaded_poster(monkeypatch, tmp_path):
    db, summary, uploads = run(monkeypatch, tmp_path, [raw("a", "기관 공연")], ids=["a"])
    ev = db.tables["events"]
    assert len(ev) == 1 and ev[0]["title"] == "기관 공연" and ev[0]["raw_post_id"] == "a"
    # 인스타 주소를 그대로 걸지 않고 저장소에 올린 포스터를 쓴다
    assert ev[0]["poster_image_url"].startswith("https://x.supabase.co/") and uploads
    r = by_id(db, "a")
    assert r["status"] == "PUBLISHED" and r["image_urls"] == [ev[0]["poster_image_url"]]
    assert "발행 1" in summary
    assert (tmp_path / f"publish_{RANGE[0]}_{RANGE[1]}_approved.json").exists()


def test_approved_human_bucket_is_published_like_candidate(monkeypatch, tmp_path):
    """사람 판단에서 바로 승인한 글(운영자 2026-11-28): 무더기와 상관없이 같은 검증을 거쳐 공개한다.
    장소가 없던 글, 날짜를 운영자가 넣은 글 모두"""
    nv = raw("h1", "장소 없는 제보 공연", review_bucket="human", review_reason="no_venue")
    nv["content"]["ai_suggestion"]["venue"] = ""
    nd = raw("h2", "날짜 넣은 제보 공연", review_bucket="human", review_reason="no_date",
             dates_set_by_admin={"at": "2026-11-28T10:00:00+09:00", "start": D1, "end": D2})
    db, _, _ = run(monkeypatch, tmp_path, [nv, nd], ids=["h1", "h2"])
    assert sorted(e["raw_post_id"] for e in db.tables["events"]) == ["h1", "h2"]
    assert by_id(db, "h1")["status"] == "PUBLISHED" and by_id(db, "h2")["status"] == "PUBLISHED"


def test_unapproved_review_is_skipped_even_with_ids(monkeypatch, tmp_path):
    db, summary, _ = run(monkeypatch, tmp_path, [raw("b", "승인 안 한 것", approved=False)], ids=["b"])
    assert db.tables["events"] == [] and by_id(db, "b")["status"] == "REVIEW"
    assert "publish_failed_at" not in by_id(db, "b")["content"]


def test_default_run_does_not_touch_review(monkeypatch, tmp_path):
    rows = [raw("c", "승인한 인스타"), raw("k", "기관 게시판 공연", status="COLLECTED", approved=False,
                                        url="https://org.example/1")]
    db, _, _ = run(monkeypatch, tmp_path, rows)  # ids 없음 = 예전 그대로(COLLECTED·PENDING 만)
    assert [e["raw_post_id"] for e in db.tables["events"]] == ["k"]
    assert by_id(db, "c")["status"] == "REVIEW"


def test_link_failure_keeps_review_and_writes_reason(monkeypatch, tmp_path):
    row = raw("d", "링크 죽은 공연")
    db, summary, _ = run(monkeypatch, tmp_path, [row], ids=["d"], bad_links={row["source_url"]})
    r = by_id(db, "d")
    assert r["status"] == "REVIEW" and db.tables["events"] == []
    c = r["content"]
    assert c["review_reason"].startswith("publish_failed: 원본 링크") and c["publish_failed_at"]
    # 다른 키(승인·무더기·추출값)는 그대로
    assert c["publish_approved_at"] and c["review_bucket"] == "candidate" and c["ai_suggestion"]["venue"] == "문화회관"
    assert "승인 후보 검증 실패 1" in summary


def test_missing_end_date_and_out_of_range_keep_review(monkeypatch, tmp_path):
    rows = [raw("e", "끝나는 날 없음", end=""), raw("f", "먼 공연", start=FAR, end=FAR)]
    db, _, _ = run(monkeypatch, tmp_path, rows, ids=["e", "f"])
    assert by_id(db, "e")["status"] == "REVIEW" and "날짜" in by_id(db, "e")["content"]["review_reason"]
    assert by_id(db, "f")["status"] == "REVIEW" and "공개 범위" in by_id(db, "f")["content"]["review_reason"]
    assert db.tables["events"] == []


def test_duplicate_beyond_first_1000_events(monkeypatch, tmp_path):
    events = [{"id": f"x{i:05d}", "title": f"다른 행사 {i}", "event_date_start": "2026-01-01", "region": "김해"}
              for i in range(1000)]
    events.append({"id": "z99999", "title": "기관 공연", "event_date_start": D1, "region": "김해"})
    db, _, _ = run(monkeypatch, tmp_path, [raw("g", "기관 공연")], events=events, ids=["g"])
    assert by_id(db, "g")["status"] == "DUPLICATE"
    assert len(db.tables["events"]) == 1001  # 새로 넣지 않았다


def test_approved_review_ids(monkeypatch):
    db = FakeDB([raw("h", "승인"), raw("i", "미승인", approved=False), raw("j", "공개됨", status="PUBLISHED")], [])
    assert pv.approved_review_ids(db) == ["h"]


def test_find_poster_tries_next_image_then_page_og_image():
    """공개 전 포스터 찾기(2026-11-29): 첫 그림이 400 이면 다음 그림, 그림이 다 안 되면 원문 페이지의 og:image"""
    class Resp:
        def __init__(self, status, body): self.status, self.body = status, body
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def read(self): return self.body
        async def text(self, errors=None): return self.body.decode()

    pages = {"https://x/bad.jpg": (400, b""), "https://x/ok.jpg": (200, _png("ok")),
             "https://x/tiny.jpg": (200, _png("tiny", (16, 16))),
             "https://site/ev": (200, b'<html><meta property="og:image" content="https://site/poster.jpg"></html>'),
             "https://site/poster.jpg": (200, _png("poster")),
             "https://bscc/ev": (200, b'<meta property="og:image" content="https://bscc/img/favicon/favicon-310.png">'),
             "https://bscc/img/favicon/favicon-310.png": (200, _png("fav", (310, 310)))}

    class Sess:
        def get(self, url, timeout=None, headers=None): return Resp(*pages.get(url, (404, b"")))

    r1 = {"image_urls": ["https://x/bad.jpg", "https://x/ok.jpg"], "content": {"ai_suggestion": {}}}
    assert asyncio.run(pv.no_poster(Sess(), r1, set())) is False and r1["_poster"] == "https://x/ok.jpg"
    r2 = {"image_urls": ["https://x/bad.jpg"], "source_url": "https://site/ev", "source": "기관", "content": {"ai_suggestion": {}}}
    assert asyncio.run(pv.no_poster(Sess(), r2, set())) is False and r2["_poster"] == "https://site/poster.jpg"
    r3 = dict(r2, source="부산문화포털 다봄")  # 다봄은 상세 페이지를 다시 열지 않는다
    r3.pop("_poster", None)
    assert asyncio.run(pv.no_poster(Sess(), r3, set())) is True
    # 사이트 아이콘(og:image 가 favicon)·16px 깨진 그림은 포스터가 아니다(2026-11-29 부산문화회관·진주 여중유진)
    r4 = {"image_urls": ["https://x/tiny.jpg"], "source_url": "https://bscc/ev", "source": "기관", "content": {"ai_suggestion": {}}}
    assert asyncio.run(pv.no_poster(Sess(), r4, set())) is True


def test_find_poster_hold_reasons_and_skip_blocked_hosts():
    """포스터를 못 찾은 이유(content.publish_hold, 2026-11-29): 주소 없음·받지 못함·안내 그림뿐을 가르고,
    막힌 누리집(다봄 등)의 그림은 요청하지 않는다"""
    import hashlib
    asked = []

    class Resp:
        def __init__(self, status, body): self.status, self.body = status, body
        async def __aenter__(self): return self
        async def __aexit__(self, *a): return False
        async def read(self): return self.body

    class Sess:
        def get(self, url, timeout=None, headers=None):
            asked.append(url)
            return Resp(*{"https://x/ph.jpg": (200, _png("ph")), "https://x/dead.jpg": (404, b"")}.get(url, (404, b"")))

    ph = {hashlib.sha256(_png("ph")).hexdigest()}
    row = lambda *u: {"image_urls": list(u), "source": "부산문화포털 다봄", "content": {"ai_suggestion": {}}}  # noqa: E731
    r = row()
    assert asyncio.run(pv.no_poster(Sess(), r, ph)) and r["_poster_hold"][0] == "no_poster"
    r = row("https://x/dead.jpg")
    assert asyncio.run(pv.no_poster(Sess(), r, ph)) and r["_poster_hold"][0] == "poster_unreachable"
    r = row("https://x/ph.jpg")
    assert asyncio.run(pv.no_poster(Sess(), r, ph)) and r["_poster_hold"][0] == "placeholder_only"
    asked.clear()
    r = row("https://busandabom.net/images/contents/play_img_1.jpg")
    assert asyncio.run(pv.no_poster(Sess(), r, ph, {"busandabom.net"}))
    assert r["_poster_hold"][0] == "poster_unreachable" and "요청하지 않음" in r["_poster_hold"][1] and asked == []


def test_publish_hold_written_for_collected_and_cleared_when_published(monkeypatch, tmp_path):
    """COLLECTED 도 공개하지 않은 이유를 content.publish_hold 에 남기고, 공개되면 지운다(다른 content 키는 그대로)"""
    np_row = raw("np", "포스터 없는 공연", status="COLLECTED", approved=False, url="https://a.example/np")
    ok_row = raw("ok", "포스터 있는 공연", status="COLLECTED", approved=False, url="https://a.example/ok",
                 publish_hold={"reason": "no_poster", "detail": "예전 회차", "at": "2026-11-28T00:00:00+00:00"})
    db, summary, _ = run(monkeypatch, tmp_path, [np_row, ok_row], ids=["np", "ok"], no_poster_ids={"np"})
    h = by_id(db, "np")["content"]["publish_hold"]
    assert h["reason"] == "no_poster" and h["at"] and by_id(db, "np")["content"]["ai_suggestion"]["venue"] == "문화회관"
    assert by_id(db, "ok")["status"] == "PUBLISHED" and "publish_hold" not in by_id(db, "ok")["content"]
    # 같은 이유로 다시 돌면 처음 시각을 지킨다
    at = h["at"]
    db2, _, _ = run(monkeypatch, tmp_path, db.tables["raw_posts"], ids=["np"], no_poster_ids={"np"})
    assert by_id(db2, "np")["content"]["publish_hold"]["at"] == at


def test_link_failed_collected_gets_hold(monkeypatch, tmp_path):
    row = raw("lf", "링크 죽은 기관 공연", status="COLLECTED", approved=False, url="https://a.example/dead")
    db, _, _ = run(monkeypatch, tmp_path, [row], ids=["lf"], bad_links={"https://a.example/dead"})
    h = by_id(db, "lf")["content"]["publish_hold"]
    assert h["reason"] == "link_failed" and "404" in h["detail"] and by_id(db, "lf")["status"] == "COLLECTED"


def test_future_rows_are_prechecked_not_published(monkeypatch, tmp_path):
    """60일 밖 글도 링크·중복·포스터를 미리 검사하고 공개는 하지 않는다(운영자 2026-11-29 «자동 공개 대기 = 준비가 다 됐다»)"""
    far2 = (TODAY + timedelta(days=202)).isoformat()
    ok = raw("fo", "먼 기획 공연", status="COLLECTED", approved=False, start=FAR, end=far2, url="https://a.example/fo")
    np_ = raw("fn", "먼 포스터 없는 공연", status="COLLECTED", approved=False, start=FAR, end=far2, url="https://a.example/fn")
    bad = raw("fb", "먼 링크 죽은 공연", status="COLLECTED", approved=False, start=FAR, end=far2, url="https://a.example/fb")
    db, summary, _ = run(monkeypatch, tmp_path, [ok, np_, bad], ids=["fo", "fn", "fb"],
                         no_poster_ids={"fn"}, bad_links={"https://a.example/fb"})
    assert db.tables["events"] == []
    h = {rid: by_id(db, rid)["content"]["publish_hold"] for rid in ("fo", "fn", "fb")}
    assert h["fo"]["reason"] == "ready_waiting_date" and FAR in h["fo"]["detail"] and h["fo"]["checked_at"]
    assert h["fn"]["reason"] == "no_poster" and h["fn"]["checked_at"]
    assert h["fb"]["reason"] == "link_failed" and h["fb"]["checked_at"]
    assert all(by_id(db, rid)["status"] == "COLLECTED" for rid in ("fo", "fn", "fb"))


def test_future_row_checked_recently_is_not_requested_again(monkeypatch, tmp_path):
    far2 = (TODAY + timedelta(days=202)).isoformat()
    recent = datetime.now(timezone.utc).isoformat()
    row = raw("fr", "사흘 안에 검사한 먼 공연", status="COLLECTED", approved=False, start=FAR, end=far2,
              url="https://a.example/fr", publish_hold={"reason": "ready_waiting_date", "detail": "d", "at": recent,
                                                         "checked_at": recent})
    db, _, _ = run(monkeypatch, tmp_path, [row], ids=["fr"], bad_links={"https://a.example/fr"})
    assert by_id(db, "fr")["content"]["publish_hold"]["reason"] == "ready_waiting_date"  # 링크를 다시 보지 않았다


def test_no_date_gets_hold(monkeypatch, tmp_path):
    db, _, _ = run(monkeypatch, tmp_path, [raw("nd", "날짜 없는 글", status="COLLECTED", approved=False, end="")], ids=["nd"])
    assert by_id(db, "nd")["content"]["publish_hold"]["reason"] == "no_date"


def test_no_page_row_is_held_not_link_failed(monkeypatch, tmp_path):
    """원문 주소가 없는 공공데이터 행(경남 문화행사 API)은 열지 않고 no_original_link 로 사람 판단에 남긴다"""
    row = raw("gn", "합천 정기연주회", status="COLLECTED", approved=False, url="https://www.data.go.kr/data/15062536/openapi.do#entid=1")
    row["content"]["ai_suggestion"]["no_page"] = True
    db, summary, _ = run(monkeypatch, tmp_path, [row], ids=["gn"])
    assert by_id(db, "gn")["content"]["publish_hold"]["reason"] == "no_original_link"
    assert db.tables["events"] == [] and "링크실패 0" in summary


def test_word_order_duplicate_of_published_is_caught(monkeypatch, tmp_path):
    """낱말 순서만 다른 제목도 이미 공개된 행사와 같은 것으로 본다(2026-11-29 부산시립합창단 송년음악회)"""
    ev = [{"id": "k1", "title": "부산시립합창단 송년음악회: A Child of Our Time 우리 시대의 아이", "event_date_start": D1, "region": "김해"}]
    row = raw("cw", "2026 송년음악회 부산시립합창단 : A Child of Our Time 우리 시대의 아이", status="COLLECTED", approved=False,
              url="https://a.example/cw")
    db, _, _ = run(monkeypatch, tmp_path, [row], events=ev, ids=["cw"])
    assert by_id(db, "cw")["status"] == "DUPLICATE" and len(db.tables["events"]) == 1


# ---- 지역이 빈 수집분을 «경남»으로 넣던 문제 (2026-11-30) ----
def test_region_of_busan_from_text():
    r = {"content": {"title": "크리스마스 라이즈", "description": "장소ㅣ부산 전포와일드클럽 소극장",
                     "ai_suggestion": {"venue": "전포와일드클럽 소극장"}}}
    assert pv.region_of(r) == "부산"


def test_region_of_keeps_given_and_address():
    assert pv.region_of({"content": {"ai_suggestion": {"region": "진주"}}}) == "진주"
    r = {"content": {"title": "x", "ai_suggestion": {"address": "부산광역시 금정구 개좌로 162"}}}
    assert pv.region_of(r) == "부산"
    r = {"content": {"title": "x", "ai_suggestion": {"address": "경상남도 김해시 가야로 1"}}}
    assert pv.region_of(r) == "김해"


def test_region_of_unknown_is_empty_not_gyeongnam():
    # 2026-12-05: 지역을 못 정하면 «경남»으로 넣지 않는다(부산 행사가 경남으로 공개된 일). 빈 값 → 공개 보류(no_region)
    assert pv.region_of({"content": {"title": "x", "ai_suggestion": {}}}) == ""


def test_held_source_without_poster_far_future_is_not_human_yet(monkeypatch, tmp_path):
    """쉬는 출처 + 포스터 없음: 공개 범위(60일) 안이면 «포스터 없음», 밖이면 «아직 검사 전»(paused_source).
    2026-12-06 운영자 «사람판단에 남은 것도 다시 판별해» — 창원문화재단 2027년 공연 65건이 몇 달 일찍 사람 판단에 있었다"""
    def held_raw(rid, start, end):
        r = raw(rid, rid + " 정기연주회", status="COLLECTED", approved=False, start=start, end=end,
                url=f"https://www.cwcf.or.kr/show/{rid}")
        r["content"]["ai_suggestion"].pop("poster_url", None)
        return r
    rows = [held_raw("near", D1, D2), held_raw("far", FAR, FAR)]
    db, _, _ = run(monkeypatch, tmp_path, rows, ids=["near", "far"], held={"cwcf.or.kr"})
    assert by_id(db, "near")["content"]["publish_hold"]["reason"] == "no_poster"
    assert by_id(db, "far")["content"]["publish_hold"]["reason"] == "paused_source"
    assert db.tables["events"] == []


def test_held_source_duplicate_is_closed_before_hold(monkeypatch, tmp_path):
    """쉬는 출처 글이라도 이미 공개된 행사와 같으면 «멈춤»으로 사람 판단에 올리지 않고 바로 «중복»으로 닫는다.
    2026-12-07 운영자 «사람판단으로 들어온것 대부분이 승인을 해도 중복 … 왜 중복건을 사람판단까지 올라오게 하는거야»"""
    rows = [raw("dup", "디토 오케스트라: 아리랑 랩소디", status="COLLECTED", approved=False, url="https://www.culture.go.kr/x/1"),
            raw("new", "처음 보는 연주회", status="COLLECTED", approved=False, url="https://www.culture.go.kr/x/2")]
    ev = [{"id": "e1", "title": "디토 오케스트라: 아리랑 랩소디", "event_date_start": D1, "region": "김해"}]
    db, _, _ = run(monkeypatch, tmp_path, rows, events=ev, held={"culture.go.kr"})
    assert by_id(db, "dup")["status"] == "DUPLICATE"
    assert by_id(db, "new")["status"] == "COLLECTED"
    assert by_id(db, "new")["content"]["publish_hold"]["reason"] in ("paused_source", "no_poster")


def test_far_start_published_when_admin_ok(monkeypatch, tmp_path):
    """시작이 60일 넘게 남은 승인 글은 기다리지만, 운영자가 «지금 공개»를 고르면(window_ok_by_admin) 바로 공개한다.
    2026-12-08 운영자 메모 «날짜가 많이 남았지만 승인»(신창용 피아노 리사이틀)"""
    rows = [raw("wait", "먼 리사이틀", start=FAR, end=FAR),
            raw("now", "먼 리사이틀 지금 공개", start=FAR, end=FAR, window_ok_by_admin=True)]
    db, _, _ = run(monkeypatch, tmp_path, rows, ids=["wait", "now"])
    assert [e["raw_post_id"] for e in db.tables["events"]] == ["now"]
    assert by_id(db, "wait")["status"] == "REVIEW"
