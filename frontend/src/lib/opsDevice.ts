/**
 * 운영자 기기 표시 (운영자 2026-12-17 «사이트 방문 통계에 운영자는 제외되도록 해»).
 * 관리자로 로그인한 적이 있는 기기에 표시를 남긴다. 로그아웃한 뒤에도 그 기기의 방문·행사 숫자는 세지 않는다.
 * 이 기기 안(localStorage)에만 두고 서버로 보내지 않는다.
 */
const KEY = "pica-ops-device";

export function markOpsDevice() {
    try { localStorage.setItem(KEY, "1"); } catch { /* 저장소를 못 쓰면 표시하지 않는다 */ }
}

export function isOpsDevice(): boolean {
    try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}
