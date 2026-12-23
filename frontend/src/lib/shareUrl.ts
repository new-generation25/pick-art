// 공유 버튼이 내보내는 주소(2026-12-23 운영자 «붙여» — 공유 버튼과 DM 링크에 출처 이름표). 지금 주소에 붙어 있던 utm_* 는 지우고
// utm_source=share&utm_medium=link 를 붙인다(Threads 로 온 사람이 공유하면 Threads 로 잘못 세는 것을 막는다). 지역 같은 다른 값은 그대로.
// 이름 규칙은 docs/INSTA_DAILY.md «링크와 utm». 새 기록 없이 지금의 utm_visits_daily(날짜별 숫자)로만 센다.
export function shareUrl(href: string): string {
    let u: URL;
    try { u = new URL(href); } catch { return href; }
    for (const k of [...u.searchParams.keys()]) if (k.toLowerCase().startsWith("utm_")) u.searchParams.delete(k);
    u.searchParams.set("utm_source", "share");
    u.searchParams.set("utm_medium", "link");
    u.hash = "";
    return u.toString();
}

/** DM 짧은 주소 /partner 가 보낼 곳: 국내 접속만 utm 을 붙인다(메타 서버가 DM 링크를 해외에서 열어 보는 것은 숫자에 섞지 않는다) */
export function partnerTarget(country: string | null | undefined): string {
    return (country || "").toUpperCase() === "KR" ? "/partners?utm_source=instagram&utm_medium=dm&utm_campaign=partners" : "/partners";
}
