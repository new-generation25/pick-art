import { supabase } from "@/lib/supabase";
import { isOpsDevice } from "@/lib/opsDevice";
import { BOT } from "@/lib/usageRules";
import { whenHuman } from "@/lib/humanGate";
import { countBotOnce } from "@/lib/track";

/**
 * 사이트 전체 집계 (앱 설치 안내, 12/19). 날짜별 숫자 하나만 올린다 — 사람·기기·IP·쿠키는 남기지 않는다.
 * 서버 함수 count_site 가 정해진 종류만, 관리자 접속은 빼고 센다. 관리자로 로그인한 적이 있는 기기·자동 브라우저는 보내지 않는다.
 * 2026-12-23~: 로봇 이름이면 «로봇 이름으로 뺌»을 따로 세고(lib/track countBotOnce), 사람으로 본 뒤에만 보낸다(lib/humanGate)
 */
export type SiteCountKind = "install_band_shown" | "install_click" | "app_installed" | "inapp_visit";

export function countSite(kind: SiteCountKind) {
    if (typeof navigator === "undefined") return;
    if (navigator.webdriver || BOT.test(navigator.userAgent)) { countBotOnce(); return; }
    if (isOpsDevice()) return;
    whenHuman(() => { void supabase.rpc("count_site", { p_kind: kind }).then(() => undefined, () => undefined); });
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

/**
 * utm 유입 (12/20, 인스타 프로필·스토리 링크 스티커에 utm 을 붙인다). Vercel 방문 집계는 utm 기준을 유료에서만 주므로
 * utm 이 붙은 주소로 들어온 창 하나를 날짜·source·medium·campaign 별 숫자 하나로 센다(count_utm). 같은 창에서 같은 조합은 한 번만
 */
export function countUtmFromUrl(search: string) {
    const q = new URLSearchParams(search);
    const source = (q.get("utm_source") || "").trim();
    if (!source) return;
    const medium = (q.get("utm_medium") || "").trim();
    const campaign = (q.get("utm_campaign") || "").trim();
    if (typeof navigator === "undefined") return;
    if (navigator.webdriver || BOT.test(navigator.userAgent)) { countBotOnce(); return; }
    if (isOpsDevice()) return;
    try {
        const key = `pica-utm-${source}|${medium}|${campaign}`;
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
    } catch { /* 저장소를 못 쓰면 그냥 센다 */ }
    whenHuman(() => { void supabase.rpc("count_utm", { p_source: source, p_medium: medium, p_campaign: campaign }).then(() => undefined, () => undefined); });
}
