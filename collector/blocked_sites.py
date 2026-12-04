"""막히는 누리집(위험 사이트) 관리 — 운영자 2026-11-27 지시.

「막히는 사이트는 위험 사이트로 간주하고, 3회까지 시도 후 막히면 접근하지 않는다.
 위험 사이트 리스트로 등록하고 관리자 확인으로 남겨 둔다.」

- 정기 실행 한 번 = 시도 한 번. 차단(HTTP 401·403·406·429·451, 방화벽 안내 문구, 접속 거부·끊김·시간 초과)이면
  .cache/blocked_sites.json 의 그 주소(host) 연속 차단 수를 1 올리고, 성공하면 0으로 되돌린다.
- 연속 3회가 되면 그 host 를 쓰는 출처(whitelist, 인스타 제외)의 paused_reason 에 「위험 사이트」를 적는다.
  관리자 «출처» 화면에 «쉬는 중»과 이유로 보이고(«살펴볼 것» 묶음), main.py 는 paused_reason 이 있는 출처를 읽지 않는다.
  다시 돌리려면 관리자가 확인한 뒤 그 칸을 비운다(연속 차단 수는 등록할 때 0으로 돌려 두었다).
- 수집분을 공개할 때(publish_verified)도 쉬는 출처의 host 는 링크 확인을 하지 않고 건너뛴다.
"""
import json
import os
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

LIMIT = 3
BLOCK_CODES = {401, 403, 406, 429, 451}
# 방화벽·봇 차단 안내 화면에 나오는 말(정상 페이지에 잘 안 나오는 것만)
BLOCK_MARKERS = ("비정상적인 접근", "비정상 접근", "접근이 차단", "접근이 거부", "웹 방화벽", "웹방화벽",
                 "Web Application Firewall", "Request Rejected", "Request Blocked", "Access Denied")
STATE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".cache", "blocked_sites.json")
KST = timezone(timedelta(hours=9))


class SiteBlocked(Exception):
    """누리집이 이 회선의 접근을 막았다(차단 응답 코드나 방화벽 안내 화면)"""


# 부산 공공 기관 누리집 — 운영자 2026-11-29 «부산 접속 금지», «부산공공 기관은 웹접근 하지 말라고 했잖아».
# 출처의 «쉬는 중» 표시와 관계없이 이 주소(하위 주소 포함)로는 요청을 보내지 않는다. 부산 공공 자료는 공공데이터 API
# (apis.data.go.kr, public_data_api.py)와 KOPIS 로 받는다. 11/29 16:00 정기 수집이 쉬는 중 표시가 붙기 전 출처를 읽어
# 부산시 누리집 3곳이 위험 사이트로 등록되고, 영화의전당·을숙도·영도문화예술회관은 표시가 없어 그대로 읽혔다.
BUSAN_PUBLIC = (
    "busan.go.kr", "busandabom.net", "bscc.or.kr", "bscf.or.kr", "visitbusan.net", "sciport.or.kr",
    "haeundae.go.kr", "dureraum.org", "esd.moonhwain.net", "yeongdo.moonhwain.net",
)
# 예외: 부산시 공공데이터포털(자료를 내려받으라고 연 곳, 인증키로 정식 요청) — 운영자 2026-12-05
# «data.busan.go.kr 는 공개하기 위한 사이트 잖아», «데이터 공개를 위한 곳이고, 정식으로 요청하면 되잖아»
BUSAN_PUBLIC_ALLOW = ("data.busan.go.kr",)
BUSAN_PUBLIC_REASON = ("부산 공공 기관 누리집 접속 금지(운영자 2026-11-29 «부산 접속 금지») — "
                       "부산 공공 자료는 공공데이터 API로 받는다")


class ForbiddenHost(Exception):
    """보내면 안 되는 주소(부산 공공 기관 누리집)로 요청하려 했다"""


def busan_public(url_or_host: str) -> bool:
    """부산 공공 기관 누리집(하위 주소 포함)이면 True. 주소나 host 를 받는다"""
    s = (url_or_host or "").strip()
    h = host_of(s) if "://" in s else (s.split(":")[0].lower().removeprefix("www."))
    if any(h == x or h.endswith("." + x) for x in BUSAN_PUBLIC_ALLOW):
        return False
    return bool(h) and any(h == x or h.endswith("." + x) for x in BUSAN_PUBLIC)


_GUARDED = False
# 예외: 다봄 포스터 받기 — 운영자 2026-12-05 «가로 5개만 받아봐»(시험 5건 막힘 없음) → «회차마다 조금씩 받기».
# 공공데이터 API 에는 그림이 없어 다봄 상세 페이지에서 포스터 주소를 읽는다. tools/dabom_posters.py 가 allow_dabom_posters()
# 를 부른 프로세스에서만, 다봄의 상세 페이지·포스터 그림 경로만 연다(한 회차 몇 건, 15초 간격, 차단 응답이면 7일 쉼)
DABOM_POSTER_PATHS = ("/play/view.nm", "/event/view.nm", "/images/contents/")
_ALLOW_DABOM_POSTERS = False


def allow_dabom_posters():
    """이 프로세스에서 다봄 상세 페이지·포스터 그림 요청을 허용한다(tools/dabom_posters.py 만 부른다)"""
    global _ALLOW_DABOM_POSTERS
    _ALLOW_DABOM_POSTERS = True


def guard_blocks(url: str) -> bool:
    """가드가 이 주소를 막는가: 부산 공공 누리집이면 막는다. 다봄 포스터 예외가 켜진 프로세스의 다봄 상세·그림 경로만 통과"""
    if not busan_public(url):
        return False
    if _ALLOW_DABOM_POSTERS and host_of(url) == "busandabom.net":
        return not (urlparse(url).path or "").startswith(DABOM_POSTER_PATHS)
    return True


def install_guard():
    """aiohttp·requests 로 나가는 모든 요청에서 부산 공공 기관 주소를 막는다(ForbiddenHost).
    database.py 가 불러올 때 켠다 — 수집기·도구 대부분이 Database 를 쓰므로 한 곳에서 다 막힌다. 여러 번 불러도 한 번만 건다"""
    global _GUARDED
    if _GUARDED:
        return
    _GUARDED = True
    try:
        import requests

        _orig_req = requests.sessions.Session.request

        def _req(self, method, url, *a, **kw):
            if guard_blocks(str(url)):
                raise ForbiddenHost(f"부산 공공 기관 누리집 접속 금지: {url}")
            return _orig_req(self, method, url, *a, **kw)
        requests.sessions.Session.request = _req
    except ImportError:
        pass
    try:
        import aiohttp

        _orig_areq = aiohttp.ClientSession._request

        async def _areq(self, method, str_or_url, *a, **kw):
            if guard_blocks(str(str_or_url)):
                raise ForbiddenHost(f"부산 공공 기관 누리집 접속 금지: {str_or_url}")
            return await _orig_areq(self, method, str_or_url, *a, **kw)
        aiohttp.ClientSession._request = _areq
    except ImportError:
        pass


def host_of(url: str) -> str:
    h = (urlparse(url or "").hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def check_response(status: int, text: str = ""):
    """차단 응답이면 SiteBlocked 를 낸다. 안내 문구는 짧은 화면(방화벽 안내는 대개 짧다)에서만 본다"""
    if status in BLOCK_CODES:
        raise SiteBlocked(f"HTTP {status}")
    if text and len(text) < 20000:
        for m in BLOCK_MARKERS:
            if m in text:
                raise SiteBlocked(f"차단 안내 화면 «{m}»")


def _load():
    try:
        with open(STATE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _save(state):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    with open(STATE, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=1)


def pause_reason(reason: str, count: int = LIMIT, day: str = None) -> str:
    day = day or datetime.now(KST).date().isoformat()
    return (f"위험 사이트({day}): {count}회 연속 접근 차단({reason})"
            f" — 관리자 확인 전까지 접근하지 않음. 확인 뒤 이 칸을 비우면 다시 읽음")[:300]


def mark_risky(db, host: str, reason: str, count: int = LIMIT) -> list:
    """host 를 쓰는 출처(인스타 제외)의 paused_reason 에 위험 사이트를 적는다. 이미 쉬는 출처는 그대로 둔다. 바꾼 이름들을 돌려준다"""
    rows = db.supabase.table("whitelist").select("id,name,value,type,paused_reason").ilike("value", f"%{host}%").execute().data or []
    changed = []
    for r in rows:
        if r.get("type") == "instagram" or host_of(r.get("value")) != host or (r.get("paused_reason") or "").strip():
            continue
        db.supabase.table("whitelist").update({"paused_reason": pause_reason(reason, count)}).eq("id", r["id"]).execute()
        changed.append(r.get("name") or r.get("value"))
    return changed


def record(db, url: str, blocked: bool, reason: str = "") -> str:
    """정기 실행 한 번의 결과를 적는다. 3회째 차단이면 위험 사이트로 등록하고 보고용 한 줄을 돌려준다"""
    host = host_of(url)
    if not host:
        return ""
    state = _load()
    cur = state.get(host, {"fails": 0})
    if not blocked:
        if cur.get("fails"):
            state[host] = {"fails": 0, "last_ok": datetime.now(KST).isoformat(timespec="minutes")}
            _save(state)
        return ""
    cur["fails"] = int(cur.get("fails") or 0) + 1
    cur["last_block"] = datetime.now(KST).isoformat(timespec="minutes")
    cur["last_reason"] = reason
    note = f" (연속 차단 {cur['fails']}/{LIMIT})"
    if cur["fails"] >= LIMIT:
        names = mark_risky(db, host, reason, cur["fails"])
        cur["risky_since"] = datetime.now(KST).date().isoformat()
        cur["fails"] = 0  # 관리자가 쉬게 함을 풀면 다시 처음부터 센다
        note = f" ⛔ 위험 사이트로 등록 — 관리자 확인 전까지 접근 안 함({', '.join(names) or host})"
    state[host] = cur
    _save(state)
    return note


def held_hosts() -> set:
    """막힌 기록이 남은 host(연속 차단 중이거나 «위험 사이트»로 쉬는 중). 그림·링크도 요청하지 않는다.
    3회째에 위험 사이트가 되면 횟수가 0으로 돌아가므로(record) risky_since 도 본다 — 2026-11-29 다봄 그림 61장을 회차마다 다시 받으려 했다"""
    return {h for h, s in _load().items() if int(s.get("fails") or 0) > 0 or s.get("risky_since")} | set(BUSAN_PUBLIC)


def is_held(host: str, held) -> bool:
    """host 가 held 에 있거나 그 하위 주소면 True (classicbusan.busan.go.kr → busan.go.kr). host 는 host_of 값"""
    h = (host or "").lower()
    return bool(h) and any(h == x or h.endswith("." + x) for x in held)


def paused_hosts(db) -> set:
    """쉬게 한 출처(인스타 제외)의 host 들 — 이 host 의 링크는 확인하지 않는다"""
    rows = db.supabase.table("whitelist").select("value,type,paused_reason").not_.is_("paused_reason", "null").execute().data or []
    hosts = {host_of(r["value"]) for r in rows if r.get("type") != "instagram" and (r.get("paused_reason") or "").strip()}
    # 화이트리스트에 없는 출처(다봄 문화달력 등)도 막힌 기록이 남아 있으면 쉬게 한다: 다음 수집이 열리면 0으로 돌아간다
    # (2026-11-28 다봄이 이 회선을 막은 뒤 공개 단계가 링크 66개를 20초씩 기다리던 문제)
    hosts |= {h for h, s in _load().items() if int(s.get("fails") or 0) > 0}
    return hosts | set(BUSAN_PUBLIC)
