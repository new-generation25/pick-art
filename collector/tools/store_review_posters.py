"""판단 대기 인스타 글의 포스터를 피카 저장소에 미리 올려 둔다 (운영자 2026-11-28 «둘 다 해»: 관리자 화면에서도 포스터가 보이게).

왜: 인스타 글의 포스터 주소(content.ai_suggestion.poster_url = https://www.instagram.com/p/<글>/media/?size=l)는
인스타그램 그림 서버로 넘어가는데, 그 서버가 다른 사이트(picka.news)에서 그림을 띄우는 것을 막는다
(Cross-Origin-Resource-Policy). 그래서 관리자 «공개 판단» 카드에서 대부분 «포스터 없음»으로 보였다.
공개할 때는 tools/publish_verified.py · review_instagram.py 가 같은 그림을 저장소에 올려 쓰므로, 그 일을 판단 전에 당겨 한다.

무엇을: raw_posts 가운데 status 가 REVIEW·COLLECTED·PENDING 이고, image_urls 가 비어 있고, poster_url 이 인스타그램 주소인 글.
  - 저장 키는 공개 단계와 같다: posters/ig_<sha1(id)[:12]>_orig.webp → 공개할 때 다시 올려도 같은 파일을 덮어쓴다(중복 저장 없음).
  - image_urls 에 저장소 주소를 넣는다. 그사이 상태가 바뀌었거나 image_urls 가 채워진 글은 건드리지 않는다.
  - 내려받기에 실패한 글은 그대로 두고 다음 회차에 다시 본다. 지우는 것은 없다.
  - 끝난 행사의 저장 파일은 기존 정리(ended_events_purge)가 raw_posts.image_urls 까지 지운다.

사용 (collector 폴더에서. 마지막 줄이 한 줄 요약)
  python tools/store_review_posters.py --dry-run          대상만 센다
  python tools/store_review_posters.py --apply [--limit N] 올리고 image_urls 를 채운다(기본 한 회차 200건)
  python tools/store_review_posters.py --apply --ids id1,id2   그 글만(세션이 책갈피 등으로 손으로 넣은 직후)

언제 도는가 (2026-11-28 운영자 «수집할 때 바로 포스터도 옮기게» → «그렇게 해»)
  - 정기 실행(main.py): 인스타 수집 → 분류 → 이 단계
  - tools/collect_instagram.py 를 따로 돌려도 끝에 이 단계를 부른다
  - 세션이 raw_posts 에 인스타 글을 손으로 넣었으면 바로 --apply --ids 로 돌린다(안 돌리면 다음 정기 실행까지 관리자 카드에 «포스터 없음»)
"""
import asyncio
import hashlib
import os
import re
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "tools"))
os.chdir(HERE)

STATUSES = ("REVIEW", "COLLECTED", "PENDING")
IG_MEDIA = re.compile(r"^https://(www\.)?instagram\.com/p/[^/]+/media/")
PAGE = 1000


def storage_key(post_id: str) -> str:
    """공개 단계(publish_verified·review_instagram)와 같은 키 — 같은 글이면 같은 파일"""
    return "ig_" + hashlib.sha1(post_id.encode()).hexdigest()[:12]


def targets(rows):
    """raw_posts 줄들 → 포스터를 올릴 글 [(id, status, poster_url)]. 테스트에서 바로 부른다"""
    out = []
    for r in rows:
        if r.get("status") not in STATUSES or (r.get("image_urls") or []):
            continue
        a = ((r.get("content") or {}).get("ai_suggestion") or {})
        url = (a.get("poster_url") or "").strip() if isinstance(a, dict) else ""
        if IG_MEDIA.match(url):
            out.append((r["id"], r["status"], url))
    return out


def read_rows(sb):
    rows, start = [], 0
    while True:
        data = (sb.table("raw_posts").select("id,status,image_urls,content->ai_suggestion->>poster_url,content->>title,content->>description")
                .in_("status", list(STATUSES)).order("collected_at", desc=True).range(start, start + PAGE - 1).execute().data or [])
        # content->ai_suggestion->>poster_url 은 열 이름 poster_url 로 돌아온다 — targets() 가 읽는 모양으로 맞춘다
        rows += [{"id": d["id"], "status": d["status"], "image_urls": d.get("image_urls"),
                  "content": {"ai_suggestion": {"poster_url": d.get("poster_url")},
                              "title": d.get("title") or "", "description": d.get("description") or ""}} for d in data]
        if len(data) < PAGE:
            return rows
        start += PAGE


SLIDES_PER_RUN = 30   # 사진 장을 넘겨 보는 글 수 한도(한 글에 10초쯤, 정기 수집 단계 제한 15분 안)
SLIDE_GAP = 8         # 인스타 게시물 페이지 사이 쉬는 초


async def playwright_slider():
    """정기 수집 프로필 브라우저로 사진 장을 받아 포스터 장을 고르는 함수와 닫는 함수를 돌려준다(tools/ig_slides.py).
    브라우저를 못 띄우면 (None, None) — 그때는 지금까지처럼 첫 장(대표 그림)을 쓴다"""
    import ig_slides
    from playwright.async_api import async_playwright
    pw = await async_playwright().start()
    try:
        ctx, page = await ig_slides.open_ctx(pw)
    except Exception:
        await pw.stop()
        raise

    async def slider(post_id, url, title, text):
        paths = await ig_slides.fetch_slides(ctx, page, ig_slides.code_of(url))
        await asyncio.sleep(SLIDE_GAP)
        return ig_slides.choose(paths, post_id, title, text)

    async def close():
        await ctx.close()
        await pw.stop()
    return slider, close


async def store(sb, limit=200, only_ids=None, slides=True, slider=None):
    """대상 글의 포스터를 저장소에 올리고 image_urls 를 채운다. only_ids 가 있으면 그 글만.
    다른 도구(collect_instagram.py 등)가 글을 넣은 직후 바로 부른다(운영자 2026-11-28 «수집할 때 바로 포스터도 옮기게» → «그렇게 해»).
    slides: 게시물의 사진 장을 모두 받아 포스터 장을 고른다(2026-12-05 «둘 다 해» — 대표 그림은 언제나 첫 장이라
    첫 장이 관람후기·안내문인 글은 엉뚱한 그림이 포스터가 됐다). 고른 결과는 ai_suggestion.poster_slide·poster_pick 에 남긴다.
    서버가 «포스터 장 없음»이라 하면 올리지 않고 poster_pick='none' 으로 남긴다(공개 단계가 대표 그림으로 되돌아가지 않는다).
    한 회차에 SLIDES_PER_RUN 글까지만 넘겨 보고, 남은 글은 다음 회차로 둔다.
    돌려주는 값: (저장, 실패, 건너뜀, 남은 것)"""
    from utils import process_and_upload_image
    import ig_slides
    rows = read_rows(sb)
    info = {r["id"]: r.get("content") or {} for r in rows}
    todo = targets(rows)
    if only_ids is not None:
        want = set(only_ids)
        todo = [t for t in todo if t[0] in want]
    over = max(0, len(todo) - limit)
    todo = todo[:limit]
    close = None
    if slides and todo and slider is None:
        try:
            slider, close = await playwright_slider()
        except Exception as e:  # noqa: BLE001
            print(f"   (사진 장을 보지 못함 → 대표 그림(첫 장)으로: {type(e).__name__})")
            slider = None
    saved = failed = skipped = 0
    looked = deferred = 0
    try:
        for post_id, status, url in todo:
            src, key, pick = url, storage_key(post_id), None
            if slides and slider is not None:
                if looked >= SLIDES_PER_RUN:
                    deferred += 1
                    continue
                looked += 1
                c = info.get(post_id) or {}
                try:
                    path, slide, note = await slider(post_id, url, c.get("title") or "", c.get("description") or "")
                except Exception as e:  # noqa: BLE001 — 한 글이 막혀도 단계 전체를 멈추지 않고 대표 그림(첫 장)으로
                    print(f"   (사진 장을 보지 못함 {post_id[:8]} → 대표 그림(첫 장)으로: {type(e).__name__})")
                    path, slide, note = None, None, ""
                pick = (slide, note)
                if path is None and note.startswith("포스터 장 없음"):
                    ig_slides.mark(sb, post_id, None, note)
                    skipped += 1
                    continue
                if path:
                    src = path
                    if slide and slide > 1:
                        key += f"_s{slide}"
            _, p_url, _ = await process_and_upload_image(sb, src, key)
            if not p_url:
                failed += 1
                continue
            res = (sb.table("raw_posts").update({"image_urls": [p_url]})
                   .eq("id", post_id).eq("status", status).eq("image_urls", "{}").execute())
            if res.data:
                saved += 1
                if pick:
                    ig_slides.mark(sb, post_id, pick[0], pick[1])
            else:
                skipped += 1   # 그사이 상태가 바뀌었거나 다른 단계가 이미 채웠다
            await asyncio.sleep(0.5)   # 인스타그램에 몰아서 요청하지 않는다
    finally:
        if close:
            await close()
    return saved, failed, skipped, over + deferred


def summary(saved, failed, skipped, left):
    mark = "✅" if failed == 0 else "⚠️"
    return f"{mark} 포스터 저장: {saved}건 저장 · 실패 {failed}건 · 건너뜀 {skipped}건" + (f" · 다음 회차로 {left}건" if left else "")


async def main(argv):
    apply = "--apply" in argv
    limit = 200
    if "--limit" in argv:
        limit = int(argv[argv.index("--limit") + 1])
    only = None
    if "--ids" in argv:   # 사람·세션이 손으로 넣은 글만 바로 처리: --ids id1,id2
        only = [x.strip() for x in argv[argv.index("--ids") + 1].split(",") if x.strip()]
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    from database import Database
    sb = Database().supabase

    if not apply:
        todo = targets(read_rows(sb))
        if only is not None:
            todo = [t for t in todo if t[0] in set(only)]
        print(f"✅ 포스터 저장(미리 보기): 대상 {len(todo)}건")
        return
    print(summary(*await store(sb, limit, only)))


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
