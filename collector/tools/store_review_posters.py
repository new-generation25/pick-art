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
"""
import asyncio
import hashlib
import os
import re
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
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
        data = (sb.table("raw_posts").select("id,status,image_urls,content->ai_suggestion->>poster_url")
                .in_("status", list(STATUSES)).order("collected_at", desc=True).range(start, start + PAGE - 1).execute().data or [])
        # content->ai_suggestion->>poster_url 은 열 이름 poster_url 로 돌아온다 — targets() 가 읽는 모양으로 맞춘다
        rows += [{"id": d["id"], "status": d["status"], "image_urls": d.get("image_urls"),
                  "content": {"ai_suggestion": {"poster_url": d.get("poster_url")}}} for d in data]
        if len(data) < PAGE:
            return rows
        start += PAGE


async def main(argv):
    apply = "--apply" in argv
    limit = 200
    if "--limit" in argv:
        limit = int(argv[argv.index("--limit") + 1])
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    from database import Database
    from utils import process_and_upload_image
    sb = Database().supabase

    todo = targets(read_rows(sb))
    if not apply:
        print(f"✅ 포스터 저장(미리 보기): 대상 {len(todo)}건")
        return
    saved = failed = skipped = 0
    for post_id, status, url in todo[:limit]:
        _, p_url, _ = await process_and_upload_image(sb, url, storage_key(post_id))
        if not p_url:
            failed += 1
            continue
        res = (sb.table("raw_posts").update({"image_urls": [p_url]})
               .eq("id", post_id).eq("status", status).eq("image_urls", "{}").execute())
        if res.data:
            saved += 1
        else:
            skipped += 1   # 그사이 상태가 바뀌었거나 다른 단계가 이미 채웠다
        await asyncio.sleep(0.5)   # 인스타그램에 몰아서 요청하지 않는다
    left = max(0, len(todo) - limit)
    mark = "✅" if failed == 0 else "⚠️"
    print(f"{mark} 포스터 저장: {saved}건 저장 · 실패 {failed}건 · 건너뜀 {skipped}건" + (f" · 다음 회차로 {left}건" if left else ""))


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:]))
