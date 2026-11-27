"""글 하나가 화이트리스트의 어느 출처에서 왔는지 고른다 (database.save_raw_post 가 쓴다).

예전에는 도메인만 같으면 맞다고 봤다. 그래서 인스타그램 글은 모두 화이트리스트의 첫 인스타 계정(@sunmom.life)으로
맞춰졌다(2026-11-28 운영자 「화이트리스트 매칭 버그 고쳐」). 이제는
  1) source_id·source_url 이 화이트리스트 값과 똑같으면 그것
  2) 여러 계정이 한 도메인을 나눠 쓰는 곳(인스타그램·블로그·페이스북·스레드·유튜브 등)은 계정 이름이 같을 때만
     — 계정은 글을 모은 도구가 넘긴 account(예: content.ai_suggestion.account), 없으면 source_url 첫 경로 조각
  3) 그 밖의 사이트는 호스트가 같을 때(www.·m. 차이와 하위 도메인은 같은 곳으로 본다)
다른 도메인끼리 경로 조각(portal·board 등)만 같다고 맞추던 규칙은 뺐다.
"""
from urllib.parse import urlparse

# 한 도메인 아래 계정이 여럿인 곳. 경로 첫 조각이 계정(블로그 id·핸들)이다
SHARED_HOSTS = {
    "instagram.com", "facebook.com", "threads.net", "threads.com", "youtube.com", "x.com", "twitter.com",
    "tiktok.com", "blog.naver.com", "cafe.naver.com", "post.naver.com", "brunch.co.kr", "linktr.ee",
}
# 경로 첫 조각이지만 계정이 아닌 것(글·릴스 주소 등)
NOT_ACCOUNT = {"p", "reel", "reels", "tv", "stories", "explore", "watch", "shorts", "post", "posts", "status", "share"}


def _host(url):
    if not url or "://" not in url and "." not in url.split("/")[0]:
        return ""
    h = urlparse(url if "://" in url else "https://" + url).netloc.lower().split(":")[0]
    for pre in ("www.", "m."):
        if h.startswith(pre):
            h = h[len(pre):]
    return h


def _shared(host):
    return next((s for s in SHARED_HOSTS if host == s or host.endswith("." + s)), None)


def _account(url):
    path = urlparse(url if "://" in url else "https://" + url).path
    part = next((x for x in path.split("/") if x), "")
    part = part.lstrip("@").lower()
    return "" if part in NOT_ACCOUNT else part


def match_whitelist(whitelist, source_id=None, source_url=None, account=None):
    """맞는 화이트리스트 항목(dict) 하나, 없으면 None."""
    for item in whitelist:
        v = item.get("value")
        if v and v in (source_id, source_url):
            return item
    host = _host(source_url)
    if not host:
        return None
    shared = _shared(host)
    if shared:
        acc = (account or "").lstrip("@").lower() or _account(source_url)
        if not acc:
            return None
        for item in whitelist:
            v = item.get("value") or ""
            if _shared(_host(v)) == shared and _account(v) == acc:
                return item
        return None
    for item in whitelist:
        wh = _host(item.get("value") or "")
        if wh and not _shared(wh) and (host == wh or host.endswith("." + wh)):
            return item
    return None
