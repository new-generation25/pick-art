// «내 지역 먼저 보기»를 서버가 처음부터 알게 하는 쿠키(운영자 2026-11-30 «처음부터 설정값 읽어서 (10)으로 보이게»).
// 로그인 정보는 브라우저 저장소(localStorage)에만 있어 서버가 읽지 못한다. 그래서 홈이 전체 목록(100여 건)을 먼저 그린 뒤
// 브라우저가 설정을 읽고 지역 주소로 옮겼다. 설정이 켜진 로그인 사용자의 지역을 이 쿠키에 적어 두면,
// 홈(/)에 들어올 때 서버가 바로 지역 주소(/region/…)로 보낸다. 값은 지역 이름 하나뿐(개인정보·로그인 정보 아님).
// 쓰는 곳: FilterBar(프로필을 읽을 때마다 맞춤), 내 정보·처음 설정(저장할 때), 로그아웃(지움). 읽는 곳: app/page.tsx

export const MY_REGION_COOKIE = "pica_my_region";

/** 브라우저에서: 지역이 있으면 1년 동안 적고, 없으면 지운다 */
export function rememberMyRegion(region: string | null | undefined): void {
    if (typeof document === "undefined") return;
    document.cookie = region
        ? `${MY_REGION_COOKIE}=${encodeURIComponent(region)}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`
        : `${MY_REGION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure`;
}
