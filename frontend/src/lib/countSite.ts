import { supabase } from "@/lib/supabase";
import { isOpsDevice } from "@/lib/opsDevice";
import { BOT } from "@/lib/countEvent";

/**
 * 사이트 전체 집계 (앱 설치 안내, 12/19). 날짜별 숫자 하나만 올린다 — 사람·기기·IP·쿠키는 남기지 않는다.
 * 서버 함수 count_site 가 정해진 종류만, 관리자 접속은 빼고 센다. 관리자로 로그인한 적이 있는 기기·자동 브라우저는 보내지 않는다.
 */
export type SiteCountKind = "install_band_shown" | "install_click" | "app_installed" | "inapp_visit";

export function countSite(kind: SiteCountKind) {
    if (typeof navigator === "undefined" || navigator.webdriver || BOT.test(navigator.userAgent)) return;
    if (isOpsDevice()) return;
    void supabase.rpc("count_site", { p_kind: kind }).then(() => undefined, () => undefined);
}

/** 창 하나에 한 번만 센다(새로 고침·페이지 이동으로 늘지 않게, 창을 닫으면 사라지는 sessionStorage) */
export function countSiteOnce(kind: SiteCountKind) {
    try {
        const key = `pica-site-${kind}`;
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
    } catch { /* 저장소를 못 쓰면 그냥 센다 */ }
    countSite(kind);
}
