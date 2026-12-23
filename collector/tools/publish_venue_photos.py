"""공간 페이지용 공개 사진 사본을 만든다 (2026-12-23).

설문 사진은 비공개 버킷 venue-survey-photos/<설문 토큰>/<파일> 에 있다. 경로에 설문 링크 토큰이 들어 있어 그대로 공개하면
토큰이 샌다. 사용 동의(photo_consent)한 응답의 사진만 공개 버킷 venue-photos/<무작위>.<확장자> 로 복사하고
venue_surveys.public_photos(photos 와 같은 자리)에 이름을 적는다. 동의가 없어진 응답은 공개 사본을 지우고 칸을 비운다.
이름은 무작위라 바뀌지 않으므로 1년 캐시를 건다(전송량).

사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/publish_venue_photos.py [--apply]   — 마지막 줄이 한 줄 요약
"""
import argparse
import os
import secrets
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from database import Database  # noqa: E402

SRC, DST = "venue-survey-photos", "venue-photos"
TYPES = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp"}


def plan(rows):
    """할 일: (응답 id, 새 public_photos, 복사할 [(자리, 원본)], 지울 [이름])"""
    out = []
    for r in rows:
        photos = r.get("photos") or []
        cur = list(r.get("public_photos") or [])
        cur += [None] * (len(photos) - len(cur))
        if r.get("photo_consent"):
            copy = [(i, p) for i, p in enumerate(photos) if p and not cur[i]]
            drop = [x for x in cur[len(photos):] if x]
            new = cur[:len(photos)]
        else:
            copy, drop, new = [], [x for x in cur if x], [None] * len(photos)
        if copy or drop or new != list(r.get("public_photos") or []):
            out.append((r["id"], new, copy, drop))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    sb = Database().supabase
    rows = sb.table("venue_surveys").select("id,invite_token,self_name,photos,photo_consent,public_photos").not_.is_("photos", "null").execute().data or []
    # 시험 응답(초대 source=test, 이름 «ㅇ»)은 공개하지 않는다
    tests = {i["token"] for i in (sb.table("venue_survey_invites").select("token").eq("source", "test").execute().data or [])}
    rows = [r for r in rows if r.get("invite_token") not in tests and (r.get("self_name") or "").strip() != "ㅇ"]
    todo = plan(rows)
    n_copy = sum(len(c) for _, _, c, _ in todo)
    n_drop = sum(len(d) for _, _, _, d in todo)
    if not a.apply:
        print(f"미리보기: 응답 {len(todo)}건 — 복사할 사진 {n_copy}장, 지울 공개 사본 {n_drop}장. --apply 로 한다")
        return 0
    done = failed = 0
    for sid, new, copy, drop in todo:
        for i, src in copy:
            ext = src.rsplit(".", 1)[-1].lower() if "." in src else "jpg"
            ext = ext if ext in TYPES else "jpg"
            name = f"{secrets.token_urlsafe(12)}.{ext}"
            try:
                data = sb.storage.from_(SRC).download(src)
                sb.storage.from_(DST).upload(name, data, file_options={"content-type": TYPES[ext], "cache-control": "31536000", "upsert": "false"})
                new[i] = name
                done += 1
            except Exception as e:  # 한 장 실패해도 나머지는 계속
                print(f"  실패 {sid}:{i} {type(e).__name__}", flush=True)
                failed += 1
        if drop:
            try:
                sb.storage.from_(DST).remove(drop)
            except Exception as e:
                print(f"  지우기 실패 {sid} {type(e).__name__}", flush=True)
        sb.table("venue_surveys").update({"public_photos": new}).eq("id", sid).execute()
    mark = "⚠️ " if failed else "✅ "
    print(f"{mark}공간 사진 공개 사본: 복사 {done}장, 실패 {failed}장, 지움 {n_drop}장")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
