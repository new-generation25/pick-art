import hashlib
from urllib.parse import urlparse
import os
import io
import asyncio
import aiohttp
from PIL import Image
from io import BytesIO
from datetime import datetime
from supabase import Client

LINK_HEADERS = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"}

async def check_link(session: aiohttp.ClientSession, url: str) -> tuple:
    """링크가 실제로 열리는지 확인한다. (ok, status, 최종 URL)"""
    if not url or not url.startswith("http"):
        return False, None, url
    try:
        for attempt in range(2):
            async with session.get(url, headers=LINK_HEADERS, timeout=aiohttp.ClientTimeout(total=20), allow_redirects=True) as r:
                status, final = r.status, str(r.url)
            # 첫 접속에 세션 쿠키를 주며 주소 뒤 값을 떨어뜨리는 사이트(거창문화재단 등): 쿠키를 받은 뒤 한 번 더 연다
            if status < 400 or final == url or attempt == 1:
                return status < 400, status, final
        return False, status, final
    except Exception as e:
        return False, type(e).__name__, url

def encode_poster(img_data: bytes) -> bytes:
    """포스터 저장본 만들기: 긴 변 1600px로 줄인 WebP(quality 85). 저장소 파일과 지문(poster_sha256)은 이 결과로 정해진다.
    공공기관 포스터는 수억 픽셀짜리도 있어 Pillow 픽셀 상한을 푼다."""
    Image.MAX_IMAGE_PIXELS = None
    img = Image.open(io.BytesIO(img_data))
    img.draft("RGB", (1600, 1600))
    img.thumbnail((1600, 1600))
    out = io.BytesIO()
    img.save(out, format="WEBP", quality=85)
    return out.getvalue()


async def process_and_upload_image(supabase: Client, img_url: str, storage_path: str) -> tuple:
    """
    이미지를 다운로드하여 원본과 썸네일(600px) WebP로 변환 후 업로드합니다.
    """
    if os.path.isfile(img_url):  # 내려받아 둔 포스터(로컬 파일)도 받는다
        with open(img_url, "rb") as f:
            img_data = f.read()
    else:
        origin = "{0.scheme}://{0.netloc}/".format(urlparse(img_url))
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                   "Referer": origin}
        async with aiohttp.ClientSession(headers=headers) as session:
            try:
                async with session.get(img_url, timeout=aiohttp.ClientTimeout(total=40)) as resp:
                    if resp.status != 200:
                        print(f"Failed to download image: {img_url} (status: {resp.status})")
                        return None, None, None
                    img_data = await resp.read()
            except Exception as e:
                print(f"Error downloading image {img_url}: {e}")
                return None, None, None

    try:
        # 파일명 생성
        filename = os.path.basename(storage_path)
        name_only, _ = os.path.splitext(filename)
        timestamp = int(datetime.now().timestamp())
        
        orig_path = f"posters/{name_only}_orig.webp"
        
        orig_data = encode_poster(img_data)

        # Supabase Upload (upsert=True)
        # 원본 업로드
        supabase.storage.from_("posters").upload(
            path=orig_path,
            file=orig_data,
            file_options={"content-type": "image/webp", "upsert": "true", "cache-control": "86400"}  # 2026-12-17 전송량: 캐시 없음(no-cache)이던 것을 1일로(같은 경로 덮어쓰기가 있어 1년은 안 씀)
        )

        # Public URL 가져오기
        # 주의: 로컬 Supabase는 기본적으로 http://127.0.0.1:54321/... 를 반환함.
        # Docker 내부 통신 등 이슈로 인해 Next.js에서 127.0.0.1 접속 시 에러가 날 수 있으므로
        # localhost 로 치환하여 반환한다.
        orig_url = supabase.storage.from_("posters").get_public_url(orig_path)
        
        # 중요: 127.0.0.1 -> localhost 치환
        if "127.0.0.1" in orig_url:
            orig_url = orig_url.replace("127.0.0.1", "localhost")

        # 썸네일은 일단 원본 URL을 같이 쓰거나 필요 시 추가 구현 (여기선 원본만 리턴)
        # 세 번째 값: 저장소에 올린 파일의 지문(SHA-256, specs/014). events.poster_sha256 과 같은 계산
        return orig_url, orig_url, hashlib.sha256(orig_data).hexdigest()

    except Exception as e:
        print(f"Error processing image {img_url}: {e}")
        return None, None, None
