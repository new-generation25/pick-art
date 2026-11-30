"""목록 카드용 작은 포스터를 만든다(운영자 2026-11-30 «작은 포스터부터»).

홈 첫 화면이 원본 포스터(평균 125KB, 큰 것 2.6MB) 25장, 2.7MB 를 받았다. 카드에는 가로 120~180px 로만 보인다.
공개(PUBLISHED) 행사 중 poster_thumb_url 이 빈 것의 포스터를 받아 가로 480px WebP(quality 72)로 줄여
posters 버킷 thumbs/<원본 주소 지문>.webp 에 올리고 events.poster_thumb_url 에 적는다.
- 원본이 이미 작으면(60KB 이하) 또는 줄여도 크게 작아지지 않으면 원본 주소를 그대로 적는다(파일을 늘리지 않는다).
- 같은 포스터를 쓰는 행사는 한 번만 받는다. 포스터 주소가 바뀌면 DB 트리거가 poster_thumb_url 을 비워 다음 회차에 다시 만든다.
- 부산 공공 기관 누리집·막힌 누리집·쉬는 출처의 그림은 받지 않는다(blocked_sites, 2026-11-29 «부산 접속 금지»). 그 행사는 원본 주소 그대로 보인다.
- 안내 그림(poster_placeholder)인 행사는 글자 포스터로 보이므로 건너뛴다.

쓰기는 collector/.env.local 의 service 키로 한다(RLS 우회). 키는 출력하지 않는다.
사용(collector 폴더에서, 마지막 줄이 한 줄 요약):
  python tools/poster_thumbs.py                    미리보기: 만들 수만 센다
  python tools/poster_thumbs.py --apply [--limit 400]
  python tools/poster_thumbs.py --sample <주소> --out <파일>   한 장만 줄여 로컬 파일로(저장소·DB 안 씀)
"""
import argparse
import hashlib
import io
import os
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

WIDTH, MAX_H, QUALITY = 480, 960, 72
SMALL = 60_000          # 이보다 작은 원본은 줄이지 않고 그대로 쓴다
GAIN = 0.8              # 줄인 파일이 원본의 80% 를 넘으면 원본을 그대로 쓴다
LIMIT = 400
BUCKET = "posters"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"


def make_thumb(data: bytes) -> bytes:
    """가로 480px(세로 960px 넘지 않게) WebP. 투명한 곳은 흰 바탕, 움직이는 GIF 는 첫 장면"""
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = None
    img = Image.open(io.BytesIO(data))
    img.seek(0)
    img.draft("RGB", (WIDTH * 2, MAX_H * 2))
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        bg = Image.new("RGB", img.size, (255, 255, 255))
        bg.paste(img, mask=img.split()[-1])
        img = bg
    else:
        img = img.convert("RGB")
    img.thumbnail((WIDTH, MAX_H), Image.LANCZOS)
    out = io.BytesIO()
    img.save(out, format="WEBP", quality=QUALITY, method=6)
    return out.getvalue()


def thumb_path(url: str) -> str:
    return f"thumbs/{hashlib.sha1(url.encode('utf-8')).hexdigest()[:24]}.webp"


def decide(orig: bytes, thumb: bytes | None) -> str:
    """'orig'(원본 그대로) 또는 'thumb'(줄인 사본을 올림)"""
    if len(orig) <= SMALL or thumb is None or len(thumb) > len(orig) * GAIN:
        return "orig"
    return "thumb"


def plan(rows, no_fetch):
    """행사 줄 → (받을 원본 주소 → 행사 id 목록, 건너뛴 수). 같은 주소는 한 번만"""
    from blocked_sites import host_of, is_held
    todo, held, bad = {}, 0, 0
    for r in rows:
        u = (r.get("poster_image_url") or "").strip()
        if r.get("poster_placeholder"):
            continue
        if not u.startswith(("http://", "https://")):
            bad += 1
            continue
        if is_held(host_of(u), no_fetch):
            held += 1
            continue
        todo.setdefault(u, []).append(r["id"])
    return todo, held, bad


def rows_without_thumb(sb):
    out, off = [], 0
    while True:
        d = (sb.table("events").select("id,poster_image_url,poster_placeholder")
             .eq("status", "PUBLISHED").is_("poster_thumb_url", "null").not_.is_("poster_image_url", "null")
             .order("event_date_start", desc=True).range(off, off + 999).execute().data)
        out += d
        if len(d) < 1000:
            return out
        off += 1000


def fetch(url: str) -> bytes:
    import requests
    # KOPIS 는 http 로 주지만 https 도 같은 그림이 열린다(lib/posters.ts posterSrc)
    r = requests.get(url, timeout=30, headers={"User-Agent": UA})
    r.raise_for_status()
    if not (r.headers.get("content-type") or "").startswith("image/"):
        raise ValueError("그림이 아님")
    return r.content


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--limit", type=int, default=LIMIT)
    ap.add_argument("--sample")
    ap.add_argument("--out")
    a = ap.parse_args()

    if a.sample:
        orig = fetch(a.sample)
        th = make_thumb(orig)
        with open(a.out or "thumb_sample.webp", "wb") as f:
            f.write(th)
        print(f"원본 {len(orig) // 1024}KB → 사본 {len(th) // 1024}KB ({decide(orig, th)})")
        return

    os.chdir(HERE)
    from dotenv import load_dotenv
    load_dotenv(".env.local")
    from database import Database
    from blocked_sites import held_hosts, paused_hosts
    db = Database()
    sb = db.supabase
    no_fetch = held_hosts()
    try:
        no_fetch |= paused_hosts(db)
    except Exception:
        pass
    todo, held, bad = plan(rows_without_thumb(sb), no_fetch)
    urls = list(todo)[:a.limit]
    if not a.apply:
        print(f"미리보기: 작은 포스터 만들 그림 {len(todo)}개(행사 {sum(map(len, todo.values()))}건) · 막힌 누리집 건너뜀 {held}건 · 주소 아님 {bad}건. --apply 로 만든다")
        return

    stats = {"thumb": 0, "orig": 0, "fail": 0, "before": 0, "after": 0}

    def work(url):
        try:
            orig = fetch(url)
            th = make_thumb(orig) if len(orig) > SMALL else None
            how = decide(orig, th)
            if how == "thumb":
                path = thumb_path(url)
                sb.storage.from_(BUCKET).upload(path=path, file=th, file_options={"content-type": "image/webp", "upsert": "true", "cache-control": "31536000"})
                dest = sb.storage.from_(BUCKET).get_public_url(path)
            else:
                dest = url
            # 그사이 포스터가 바뀐 행사는 건드리지 않는다(같은 원본 주소인 것만)
            sb.table("events").update({"poster_thumb_url": dest}).in_("id", todo[url]).eq("poster_image_url", url).execute()
            return how, len(orig), len(th) if how == "thumb" else len(orig)
        except Exception as e:  # 한 장 실패해도 나머지는 계속, 다음 회차에 다시
            print(f"  실패 {url[:90]}: {type(e).__name__} {str(e)[:80]}", flush=True)
            return "fail", 0, 0

    with ThreadPoolExecutor(max_workers=4) as ex:
        for how, b, after in ex.map(work, urls):
            stats[how] += 1
            stats["before"] += b
            stats["after"] += after
    left = len(todo) - len(urls)
    saved = (stats["before"] - stats["after"]) // 1024
    print(f"작은 포스터: 만듦 {stats['thumb']}개 · 원본이 작아 그대로 {stats['orig']}개 · 실패 {stats['fail']}개 · "
          f"줄어든 양 {saved}KB · 막힌 누리집 건너뜀 {held}건{f' · 남은 그림 {left}개(다음 회차)' if left > 0 else ''}")


if __name__ == "__main__":
    main()
