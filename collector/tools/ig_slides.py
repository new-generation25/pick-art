"""인스타 게시물의 사진 장(캐러셀)을 모두 받아, 공연·전시 포스터가 몇 번째 장인지 고른다.

왜: 수집 도구는 포스터 주소를 게시물 대표 그림(https://www.instagram.com/p/<글>/media/?size=l)으로 적는데, 이 주소는
장 번호를 붙여도 언제나 첫 장만 준다(2026-12-05 시험). 첫 장이 관람후기·안내문·사진이고 포스터가 뒤 장에 있는 글은
엉뚱한 그림이 포스터가 됐다(12/5 드리운 스튜디오: 첫 장 «마술공연 후기» 모음이 공개 행사 포스터로 들어감.
운영자 «관람후기를 왜 메시지 보냈어?» → «둘 다 해»).

어떻게: 정기 수집이 쓰는 로그인된 브라우저 프로필(.cache/ig_profile)로 게시물을 열어 «다음» 단추로 장을 넘기며 그림을 받는다.
장이 하나면 그 장을 쓴다. 여럿이면 사이트 서버(/api/poster-pick, specs/031 remote_screen.md «포스터 장 고르기»)에 보내
Claude 가 포스터 장 번호를 고른다(«포스터 없음»이면 None). 서버가 없거나(배포 전) 비밀값이 없으면 첫 장을 쓰고
«확인 안 함»으로 남긴다 — 지금까지와 같은 결과라 공개가 막히지는 않는다.

사용 (collector 폴더에서, PYTHONIOENCODING=utf-8)
  python tools/ig_slides.py <게시물 주소>                       장을 받아 .cache/ig_slides/<글>/ 에 두고 서버에 고르게 한다(저장 안 함)
  python tools/ig_slides.py <게시물 주소> --raw <raw_posts.id>   고른 장을 그 글(공개됐으면 행사까지)의 포스터로 바꾼다
  python tools/ig_slides.py <게시물 주소> --raw <id> --use 2     사람이 본 장 번호(1부터)로 바꾼다
  python tools/ig_slides.py <게시물 주소> --caption               캡션 전문(«더 보기»로 접힌 뒤쪽까지)을 JSON 으로
"""
import asyncio
import base64
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROFILE_DIR = os.path.join(HERE, ".cache", "ig_profile")
CACHE = os.path.join(HERE, ".cache", "ig_slides")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
MAX_SLIDES = 8          # 서버로 보내는 장 수 한도(그림이 커서 본문이 무거워진다)
DEFAULT_PICK_URL = "https://picka.news/api/poster-pick"
SKIP_CODES = (0, 401, 403, 404, 503)   # 서버가 없거나 비밀값이 안 맞음 → 첫 장으로 두고 «확인 안 함»

# 게시물 본문의 사진 장만 읽는다(아래 «더 보기» 격자의 다른 글 그림은 빼려고 «다음» 단추가 든 묶음 안의 ul li img 만 본다).
# 2026-12-06: 영상(릴스) 글은 본문에 그림이 없어 예전 대비책(main img[object-fit])이 «더 보기» 칸의 다른 글 그림을 집었다
# (@busan_indie 의 pandagetdummy 쇼케이스 영상 글에 〈소공연02〉 포스터가 붙음, 운영자 «포스터도 없고»). 다른 글로 가는 링크 안의
# 그림은 빼고, 영상이 있으면 video=true 로 알려 표지를 따로 받는다(fetch_slides)
SLIDE_JS = """() => {
  const other = el => { const a = el.closest('a[href]'); const h = a ? (a.getAttribute('href') || '') : ''; return h.includes('/p/') || h.includes('/reel/'); };
  const b = document.querySelector('button[aria-label="다음"],button[aria-label="Next"],button[aria-label="돌아가기"],button[aria-label="Go back"]');
  let root = b; while (root && !root.querySelector('ul')) root = root.parentElement;
  let imgs = root ? [...root.querySelectorAll('ul li img')].filter(i => !other(i)) : [];
  if (!imgs.length) {   // 한 장짜리 글: 본문 첫 그림(다른 글 링크 안의 그림은 빼고)
    const a = [...document.querySelectorAll('main article img, main img[style*="object-fit"]')].find(i => !other(i));
    imgs = a ? [a] : [];
  }
  const video = [...document.querySelectorAll('main video')].some(v => !other(v) && v.clientWidth >= 200);
  return {imgs: imgs.filter(i => i.naturalWidth >= 400).map(i => i.currentSrc || i.src), video};
}"""


def code_of(url):
    m = re.search(r"/(?:p|reel)/([A-Za-z0-9_-]+)", url or "")
    return m.group(1) if m else None


async def open_ctx(p, headless=True):
    ctx = await p.chromium.launch_persistent_context(PROFILE_DIR, headless=headless, locale="ko-KR", user_agent=UA)
    page = ctx.pages[0] if ctx.pages else await ctx.new_page()
    return ctx, page


async def fetch_slides(ctx, page, code, out_dir=None, max_n=MAX_SLIDES):
    """게시물의 사진 장을 차례대로 받아 파일 경로 목록으로 돌려준다(못 열면 빈 목록)"""
    out_dir = out_dir or os.path.join(CACHE, code)
    os.makedirs(out_dir, exist_ok=True)
    r = await page.goto(f"https://www.instagram.com/p/{code}/", wait_until="domcontentloaded")
    if not r or r.status >= 400:
        return []
    await page.wait_for_timeout(4500)
    order, video = [], False
    for _ in range(max_n + 2):
        got = await page.evaluate(SLIDE_JS)
        video = video or bool(got.get("video"))
        for s in got.get("imgs") or []:
            if s and s.split("?")[0] not in [o.split("?")[0] for o in order]:
                order.append(s)
        nxt = await page.query_selector('button[aria-label="다음"], button[aria-label="Next"]')
        if not nxt or len(order) >= max_n:
            break
        # 로그인 안내 같은 창이 단추를 덮으면 클릭이 30초 동안 안 눌리고 단계 전체가 멈췄다(12/11~12/12 정기 수집
        # «판단 대기 포스터: 실패 — waiting 500ms»). 5초 안에 안 눌리면 화면 위치를 거치지 않는 click 으로 한 번, 그래도 안 되면 지금까지 본 장만 쓴다
        try:
            await nxt.click(timeout=5000)
        except Exception:  # noqa: BLE001
            try:
                await nxt.evaluate("b => b.click()")
            except Exception:  # noqa: BLE001
                break
        await page.wait_for_timeout(1300)
    if not order and video:
        # 영상 글: 게시물 대표 그림 주소(/media/?size=l)가 영상 표지를 준다
        return await _video_cover(ctx, page, code, out_dir)
    paths = []
    for i, s in enumerate(order[:max_n]):
        try:
            resp = await ctx.request.get(s)
            if resp.status != 200:
                continue
            fn = os.path.join(out_dir, f"s{i + 1}.jpg")
            with open(fn, "wb") as fh:
                fh.write(await resp.body())
            paths.append(fn)
        except Exception:  # noqa: BLE001
            continue
    return paths


async def _video_cover(ctx, page, code, out_dir):
    """영상 글의 표지 한 장 → [경로] (못 받으면 영상 화면 그대로 찍은 것, 그것도 안 되면 빈 목록)"""
    fn = os.path.join(out_dir, "s1.jpg")
    try:
        resp = await ctx.request.get(f"https://www.instagram.com/p/{code}/media/?size=l")
        body = await resp.body() if resp.status == 200 else b""
        if body[:3] == bytes([0xFF, 0xD8, 0xFF]) or body[:4] == b"RIFF" or body[:4] == bytes([0x89, 0x50, 0x4E, 0x47]):
            with open(fn, "wb") as fh:
                fh.write(body)
            return [fn]
    except Exception:  # noqa: BLE001
        pass
    try:
        v = await page.query_selector("main video")
        if v:
            await v.screenshot(path=fn, type="jpeg", quality=90)
            return [fn]
    except Exception:  # noqa: BLE001
        pass
    return []


def post(url, secret, body, timeout=180):
    """(상태 코드, 응답 JSON 또는 None). 비밀값은 머리에만 싣는다"""
    import requests
    try:
        r = requests.post(url, json=body, headers={"x-pica-secret": secret, "User-Agent": "pick-art-collector/1.0"}, timeout=timeout)
    except Exception:  # noqa: BLE001
        return 0, None
    try:
        return r.status_code, r.json()
    except ValueError:
        return r.status_code, None


def _shrink(path, side=1100):
    """서버로 보낼 JPEG(긴 변 side 이하) base64"""
    from PIL import Image
    import io
    im = Image.open(path).convert("RGB")
    im.thumbnail((side, side))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=82)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def choose(paths, rid, title="", text="", url=None, secret=None, send=post):
    """(고른 파일 경로 또는 None, 장 번호(1부터) 또는 None, 메모).
    한 장이면 그 장. 여럿이면 서버가 고른다. 서버가 «포스터 없음»이면 (None, None, 이유).
    서버를 못 쓰면 첫 장 + «확인 안 함»"""
    if not paths:
        return None, None, "사진 장을 받지 못함"
    if len(paths) == 1:
        return paths[0], 1, "한 장짜리 글"
    url = url or (os.getenv("POSTER_PICK_URL") or DEFAULT_PICK_URL).strip()
    secret = (secret if secret is not None else os.getenv("SCREEN_SHARED_SECRET") or "").strip()
    if not secret:
        return paths[0], 1, "확인 안 함: SCREEN_SHARED_SECRET 없음 — 첫 장"
    body = {"items": [{"id": rid, "title": title or "", "text": (text or "")[:800],
                       "slides_b64": [_shrink(p) for p in paths[:MAX_SLIDES]]}]}
    code, data = send(url, secret, body)
    if code in SKIP_CODES or code != 200 or not isinstance(data, dict):
        return paths[0], 1, f"확인 안 함: 서버 응답 {code} — 첫 장"
    res = next((r for r in (data.get("results") or []) if isinstance(r, dict) and r.get("id") == rid), None)
    if res is None:
        return paths[0], 1, "확인 안 함: 서버가 이 글을 판정하지 못함 — 첫 장"
    idx = res.get("poster_index")
    why = (res.get("reason") or "").strip()[:200]
    if idx is None:
        return None, None, "포스터 장 없음: " + (why or "서버 판정")
    if not isinstance(idx, int) or not 0 <= idx < len(paths):
        return paths[0], 1, f"확인 안 함: 서버 번호 이상({idx}) — 첫 장"
    return paths[idx], idx + 1, f"{idx + 1}번째 장" + (f": {why}" if why else "")


async def upload(sb, rid, path, slide):
    sys.path.insert(0, HERE)
    sys.path.insert(0, os.path.join(HERE, "tools"))
    from utils import process_and_upload_image
    from store_review_posters import storage_key
    suffix = "" if slide in (None, 1) else f"_s{slide}"
    _, p_url, _ = await process_and_upload_image(sb, path, storage_key(rid) + suffix)
    return p_url


def mark(sb, rid, slide, note, p_url=None, event_too=False):
    """content.ai_suggestion 에 poster_slide·poster_pick 을 적고, p_url 이 있으면 image_urls(와 공개 행사 포스터)를 바꾼다"""
    row = (sb.table("raw_posts").select("content").eq("id", rid).limit(1).execute().data or [{}])[0]
    c = row.get("content") or {}
    a = c.setdefault("ai_suggestion", {})
    a["poster_slide"] = slide
    # none: 서버가 «포스터 장 없음» · checked: 한 장짜리이거나 서버가 장을 고름 · unchecked: 장을 못 받았거나 서버를 못 써 첫 장
    a["poster_pick"] = ("none" if note.startswith("포스터 장 없음")
                        else "checked" if slide and not note.startswith("확인 안 함") else "unchecked")
    a["poster_pick_note"] = note
    upd = {"content": c}
    if p_url:
        upd["image_urls"] = [p_url]
    sb.table("raw_posts").update(upd).eq("id", rid).execute()
    if p_url and event_too:
        # 이미 공개된 행사(events.raw_post_id 로 이 글과 이어짐)의 포스터도 바꾼다. 썸네일은 새 그림에 맞게 비운다
        sb.table("events").update({"poster_image_url": p_url, "poster_thumb_url": None}).eq("raw_post_id", rid).execute()


async def _main(argv):
    from dotenv import load_dotenv
    load_dotenv(os.path.join(HERE, ".env.local"))
    url = next((a for a in argv if "instagram.com" in a), None)
    code = code_of(url)
    if not code:
        print("게시물 주소를 주세요(https://www.instagram.com/p/<글>/)")
        sys.exit(1)
    if "--caption" in argv:
        # 캡션 전문(«더 보기»로 접힌 뒤쪽까지). 운영자 2026-12-01 «인스타그램 텍스트 내용이 다 있는데 왜 다 못읽었어»
        # — 클럽 나섭 12월 일정 9개 중 5개만 읽고 «본문 뒤쪽 일정은 읽지 못함»으로 공개됐다
        sys.path.insert(0, HERE)
        from insta_browser_scraper import fetch_caption
        from playwright.async_api import async_playwright
        async with async_playwright() as p:
            ctx, page = await open_ctx(p)
            try:
                author, text = await fetch_caption(page, code)
            finally:
                await ctx.close()
        print(json.dumps({"code": code, "author": author, "caption": text}, ensure_ascii=False))
        return
    rid = argv[argv.index("--raw") + 1] if "--raw" in argv else None
    use = int(argv[argv.index("--use") + 1]) if "--use" in argv else None
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        ctx, page = await open_ctx(p)
        try:
            paths = await fetch_slides(ctx, page, code)
        finally:
            await ctx.close()
    print(f"사진 장 {len(paths)}개: " + ", ".join(paths))
    if use:
        if not 1 <= use <= len(paths):
            print(f"--use {use} 는 범위 밖")
            sys.exit(1)
        path, slide, note = paths[use - 1], use, f"{use}번째 장(사람이 고름)"
    else:
        sb_title = ""
        path, slide, note = choose(paths, rid or code, sb_title)
    print(f"고른 장: {slide} · {note}")
    if not rid:
        return
    sys.path.insert(0, HERE)
    from database import Database
    sb = Database().supabase
    p_url = await upload(sb, rid, path, slide) if path else None
    mark(sb, rid, slide, note, p_url, event_too=True)
    print(f"✅ 포스터 바꿈: {p_url or '없음(포스터 장 없음)'}")


if __name__ == "__main__":
    asyncio.run(_main(sys.argv[1:]))
