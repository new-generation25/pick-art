"""출처 수집 주기 (2026-11-29 운영자 «필수적으로 매일 해야 될 것과 정기적으로 해야 할 수집을 구분» → «적용해»).

whitelist.schedule 칸 값(tools/assign_schedule.py 가 매긴다):
  daily          매일
  mon,thu        적힌 요일만 (mon tue wed thu fri sat sun, 쉼표로 여러 개)
  monthly        매월 첫 수요일(1~7일의 수요일)
  off            읽지 않음(행사 게시판이 없는 첫 화면 주소 등)
  빈칸·모르는 값  매일(안전하게 읽는다)

하루 두 회차(10시·16시)와의 관계:
  - 누리집·블로그·KOPIS·다봄(웹)은 1회차(오전)에 그날 차례인 것만 읽는다. 1회차를 놓친 날만 2회차가 대신 읽는다.
  - 인스타 계정은 2회차(오후)에 그날 차례인 계정만 읽는다(main.instagram_due 가 회차를 가른다).
"""
import os
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

# 화이트리스트 밖에서 도는 웹 출처의 주기: 기관·KOPIS 는 시작 2~3주 전에 올라온다(11/29 실측 중간값 KOPIS 24일 전)
KOPIS_SCHEDULE = "mon,thu"
DABOM_SCHEDULE = "mon,thu"   # 자주 열수록 접속 차단을 부른다(11/28~)
DISCOVER_SCHEDULE = "sun"    # 인스타 새 계정 자동 발견·재채점

WEB_MARK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "logs", "web_last_run.txt")


def now_kst():
    return datetime.now(KST)


def is_first_wednesday(d):
    return d.weekday() == 2 and d.day <= 7


def is_due(schedule, now=None):
    """이 주기의 출처를 오늘 읽을 차례인가."""
    now = now or now_kst()
    s = (schedule or "").strip().lower()
    if not s or s == "daily":
        return True
    if s == "off":
        return False
    if s == "monthly":
        return is_first_wednesday(now.date())
    days = [x.strip() for x in s.split(",") if x.strip()]
    if not all(x in DAYS for x in days):
        return True  # 모르는 값은 읽는다
    return DAYS[now.weekday()] in days


def web_run_due(now=None, mark_path=WEB_MARK):
    """웹 출처를 이번 회차에 읽을까: 오전이면 늘, 오후면 그날 오전에 읽지 못했을 때만."""
    now = now or now_kst()
    if now.hour < 12:
        return True
    try:
        with open(mark_path, encoding="utf-8") as f:
            return f.read().strip() != now.date().isoformat()
    except OSError:
        return True


def _mark_path(name):
    return os.path.join(os.path.dirname(os.path.abspath(__file__)), "logs", f"{name}_last_read.txt")


def due_or_missed(schedule, name, now=None, mark_path=None):
    """오늘 차례이거나, 지난번에 읽은 뒤 차례였던 날을 놓쳤으면 True.
    2026-12-12 «실패와 경고에 대해서도 확인해»: PC가 12/8 낮~12/11 밤 꺼져 목요일(12/10) KOPIS·공공 API 를 건너뛰었고,
    금·토는 차례가 아니라 «쉼» — 월요일(12/14)까지 1주 가까이 새 공연이 안 들어올 뻔했다. 놓친 차례는 다음 회차가 메운다.
    읽은 날은 mark_read(name) 로 남긴다. 기록이 없으면 요일만 본다."""
    now = now or now_kst()
    if is_due(schedule, now):
        return True
    s = (schedule or "").strip().lower()
    days = [x.strip() for x in s.split(",") if x.strip()]
    if not days or not all(x in DAYS for x in days):
        return False
    try:
        with open(mark_path or _mark_path(name), encoding="utf-8") as f:
            last = datetime.fromisoformat(f.read().strip()).date()
    except (OSError, ValueError):
        return False
    d = last + timedelta(days=1)
    while d < now.date():
        if DAYS[d.weekday()] in days:
            return True
        d += timedelta(days=1)
    return False


def mark_read(name, now=None, mark_path=None):
    p = mark_path or _mark_path(name)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        f.write((now or now_kst()).date().isoformat())


def mark_web_done(now=None, mark_path=WEB_MARK):
    os.makedirs(os.path.dirname(mark_path), exist_ok=True)
    with open(mark_path, "w", encoding="utf-8") as f:
        f.write((now or now_kst()).date().isoformat())


INSTA_SESSION_MARK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "logs", "insta_session.txt")


def insta_session_down(mark_path=INSTA_SESSION_MARK):
    """정기 수집 인스타 로그인이 풀려 있나 — tools/collect_instagram.py 가 마지막 실행에서 남긴 «ok|fail 시각»(2026-12-15)"""
    try:
        with open(mark_path, encoding="utf-8") as f:
            return f.read().strip().startswith("fail")
    except OSError:
        return False


def covered_by_insta(item):
    """12/1 재선별에서 «같은 단체가 이미 출처에 있음(인스타 …)»으로 쉬게 한 웹 출처인가.
    «인스타·웹 …»(같은 단체 웹 출처가 따로 있음)·부산 접속 금지·위험 사이트는 아니다 — 그것들은 인스타가 막혀도 계속 쉰다"""
    r = (item.get("paused_reason") or "").strip()
    v = item.get("value") or ""
    return "instagram.com" not in v and "같은 단체가 이미 출처에 있음(인스타 " in r

