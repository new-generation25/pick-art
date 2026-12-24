/**
 * 앱 안 브라우저 판정 (specs/023 FR-006). 인스타그램 같은 앱이 띄우는 브라우저에서는 구글 로그인이 막힌다
 * (구글이 앱 안 웹뷰의 로그인을 거절함). 그런 브라우저로 보이면 «외부 브라우저로 열기» 안내를 먼저 보여 준다.
 * 돌려주는 값: 앱 이름(안내 글에 씀) 또는 null(보통 브라우저이거나 알 수 없음)
 */
export function inAppBrowser(ua: string): string | null {
    if (/Instagram/i.test(ua)) return "인스타그램";
    if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "페이스북";
    if (/KAKAOTALK/i.test(ua)) return "카카오톡";
    if (/NAVER\(inapp/i.test(ua)) return "네이버";
    if (/\bLine\//i.test(ua)) return "라인";
    if (/Android.*; wv\)/i.test(ua)) return "앱";   // 안드로이드 웹뷰 공통 표시
    return null;
}

export const isAndroid = (ua: string) => /Android/i.test(ua);

/**
 * 로그인 버튼 순서 (2026-12-23 운영자 «다섯 곳 모두 고쳐» ④): 앱 안 브라우저면 카카오를 맨 위에.
 * 구글은 앱 안 웹뷰의 로그인을 거절하는 경우가 있다. 보통 브라우저는 지금 순서(구글 → 카카오) 그대로.
 */
export const kakaoFirst = (ua: string) => inAppBrowser(ua) !== null;

/** 안드로이드에서 지금 주소를 크롬으로 여는 링크 */
export function chromeIntent(href: string): string {
    const u = new URL(href);
    // 어디서 왔는지(utm_*)는 앱 안 화면이 이미 셌다. 크롬까지 들고 가면 같은 방문이 두 번 세어진다(2026-12-25)
    for (const k of [...u.searchParams.keys()]) if (k.startsWith("utm_")) u.searchParams.delete(k);
    // 주소의 #부분은 뺀다(intent 주소는 # 뒤를 자기 설정으로 읽는다)
    return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;end`;
}
