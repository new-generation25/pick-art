"""수집 직후 자동 판별: 판별 대기 글을 사이트 서버에 보내 Claude 판정만 받아 오고, 저장은 이 PC 가 한다.

운영자 2026-12-05 «수집 단계에서 충분히 검증하고 피카데이터로 가져와야지», 방식 «PC가 부르는 방식»
(규격: specs/031-instant-publish-screen/remote_screen.md). 서버에는 DB 를 쓰는 키를 두지 않는다 — 서버는 판정만 돌려주고,
이 도구가 screen_review.py 의 검사(validate)·반영(cmd_save)을 그대로 거쳐 저장한다.

정기 수집(main.py)이 대기함 정리(triage) 바로 뒤에 부른다. 서버가 없거나(배포 전) 비밀값이 없으면 건너뛰고 끝낸다(종료 코드 0) —
남은 글은 관리자 «공개 판단»을 열 때 서버가, 또는 1·2회차 「판별」이 맡는다.

설정 (collector/.env.local)
  SCREEN_API_URL        기본 https://picka.news/api/screen-judge
  SCREEN_SHARED_SECRET  서버 환경 변수와 같은 값. 출력하지 않는다

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8. 마지막 줄이 한 줄 요약)
  python tools/screen_remote.py              판별 대기를 3건씩 보내 판정을 받아 저장(한 회차 최대 60건)
  python tools/screen_remote.py --dry-run    보낼 글 수와 본문 크기만 본다(보내지 않는다)
  python tools/screen_remote.py --limit 6    이번에 처리할 최대 건수
"""
import argparse
import base64
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "tools"))
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402

load_dotenv(".env.local")
import screen_review as sr  # noqa: E402

DEFAULT_URL = "https://picka.news/api/screen-judge"
BATCH = 3            # 한 번에 보내는 글 수(포스터 그림이 함께 가서 본문이 크다. 서버 한도 5)
MAX_PER_RUN = 60     # 한 회차에 처리할 최대 건수
TIMEOUT = 240        # 서버가 글마다 Claude 를 부른다
EXAMPLES = 60        # 운영자 반려 사유 최근 몇 개를 기준으로 함께 보낼지
OPERATORS = ("pick.art.pica", "socialceos")


def reject_examples(store, n=EXAMPLES):
    """운영자가 대기함에서 반려하며 남긴 말(최근 n개) — 판별 기준으로 서버에 함께 보낸다. [{title, text}]"""
    rows, start = [], 0
    while True:
        page = (store.sb.table("raw_posts").select("content->>title,content->admin_notes")
                .not_.is_("content->admin_notes", "null").range(start, start + 999).execute().data or [])
        rows += page
        if len(page) < 1000:
            break
        start += 1000
    notes = []
    for r in rows:
        for nt in r.get("admin_notes") or []:
            text = (nt.get("text") or "").strip()
            if text and any(o in (nt.get("by") or "") for o in OPERATORS) and ("반려" in text or "제외" in text or "아님" in text):
                notes.append((nt.get("at") or "", (r.get("title") or "")[:80], text[:300]))
    notes.sort(reverse=True)
    return [{"title": t, "text": x} for _, t, x in notes[:n]]


def to_payload_item(it):
    """screen_review.cmd_pending 의 항목 → 서버로 보낼 모양(포스터 파일은 base64 로)"""
    b64 = None
    path = it.get("poster_file")
    if path and os.path.exists(path):
        with open(path, "rb") as fh:
            b64 = base64.b64encode(fh.read()).decode("ascii")
    return {"id": it["id"], "source": it.get("source"), "source_url": it.get("source_url"), "title": it.get("title") or "",
            "text": it.get("text") or "", "ai_suggestion": it.get("ai_suggestion") or {}, "collected_at": it.get("collected_at"),
            "checks": it.get("checks") or {}, "operator_comments": it.get("operator_comments") or [], "poster_b64": b64}


def post(url, secret, body, timeout=TIMEOUT):
    """(상태 코드, 응답 JSON 또는 None, 오류 글). 비밀값은 머리에만 싣고 어디에도 찍지 않는다"""
    import requests
    try:
        r = requests.post(url, json=body, headers={"x-pica-secret": secret, "User-Agent": "pick-art-collector/1.0"}, timeout=timeout)
    except Exception as e:  # noqa: BLE001
        return 0, None, f"연결 실패: {type(e).__name__}"
    try:
        data = r.json()
    except ValueError:
        data = None
    return r.status_code, data, "" if r.status_code == 200 else f"HTTP {r.status_code}"


def run(store, url, secret, limit=MAX_PER_RUN, dry=False, send=post):
    """판별 대기를 보내고 저장한다. (성공 여부, 한 줄 요약). 건너뛴 경우도 성공(True)으로 돌려준다 — 회차를 멈추지 않는다"""
    out, _ = sr.cmd_pending(store, limit)
    items = out["items"]
    if not items:
        return True, "✅ 수집 직후 판별: 판별 대기 없음"
    if not secret:
        return True, f"➖ 수집 직후 판별 건너뜀: SCREEN_SHARED_SECRET 없음 (판별 대기 {out['total']}건은 관리자 화면·회차 「판별」이 맡는다)"
    payload = [to_payload_item(it) for it in items]
    if dry:
        size = sum(len(json.dumps(p, ensure_ascii=False)) for p in payload)
        return True, f"(미리 보기) 판별 대기 {out['total']}건 중 {len(payload)}건 · 본문 약 {size // 1024}KB · {url}"
    examples = reject_examples(store) if hasattr(store, "sb") else []
    decisions, failed, stop = [], 0, ""
    for i in range(0, len(payload), BATCH):
        chunk = payload[i:i + BATCH]
        code, data, err = send(url, secret, {"today": out["today"], "reject_examples": examples, "items": chunk})
        if code in (0, 401, 403, 404, 503):
            # 서버가 없거나(배포 전) 비밀값이 안 맞는다: 이 회차는 더 보내지 않는다
            stop = {0: err, 401: "비밀값이 서버와 다름(401)", 403: "거부됨(403)", 404: "서버 경로 없음(배포 전, 404)",
                    503: "서버에 SCREEN_SHARED_SECRET 없음(503)"}[code]
            break
        if code != 200 or not isinstance(data, dict):
            failed += len(chunk)
            continue
        decisions += [d for d in (data.get("results") or []) if isinstance(d, dict)]
        failed += len(data.get("errors") or [])
    if not decisions:
        why = stop or f"판정을 받지 못함(실패 {failed}건)"
        return True, f"➖ 수집 직후 판별 건너뜀: {why} (판별 대기 {out['total']}건은 관리자 화면·회차 「판별」이 맡는다)"
    # 한 건이 검사에 걸리면 cmd_save 가 통째로 저장하지 않으므로, 걸리는 건을 먼저 빼고 저장한다
    good = [d for d in decisions if not sr.validate([d])]
    bad = len(decisions) - len(good)
    if not good:
        return True, f"➖ 수집 직후 판별: 받은 판정 {len(decisions)}건이 모두 저장 검사에 걸림 — 저장 안 함"
    ok, line = sr.cmd_save(store, out["run"], good)
    tail = (f" · 검사에 걸려 뺀 판정 {bad}" if bad else "") + (f" · 서버 실패 {failed}" if failed else "") + (f" · 중단: {stop}" if stop else "")
    return ok, line.replace("Claude 판별 저장", "수집 직후 판별(서버)") + tail


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--limit", type=int, default=MAX_PER_RUN)
    a = ap.parse_args()
    url = (os.getenv("SCREEN_API_URL") or DEFAULT_URL).strip()
    secret = (os.getenv("SCREEN_SHARED_SECRET") or "").strip()
    ok, line = run(sr.make_store(), url, secret, a.limit, a.dry_run)
    print(line)
    if not ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
