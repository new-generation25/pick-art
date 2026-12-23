import { sendTrack } from "@/lib/track";
import { BOT } from "@/lib/usageRules";

/**
 * 행사별 조회·클릭 집계 (specs/011). 날짜별 숫자 하나만 올린다 — 사람·기기·IP·쿠키는 남기지 않는다.
 * 서버 함수 count_event 가 공개 행사만, 관리자 접속은 빼고 센다.
 * 2026-12-23~: 서버 길(/api/track, lib/track)로 보낸다 — 국내 접속만(x-vercel-ip-country=KR), 로봇 이름·자동 브라우저·관리자 기기는 빼고,
 * 사람으로 본 뒤(lib/humanGate: 화면이 보인 채 입력 한 번 또는 5초)에만 센다. 기준이 바뀐 날: lib/usageRules COUNT_RULE_CHANGED
 */
export type CountKind = "view" | "outbound" | "calendar" | "share";

/** 로봇 이름 판별은 lib/usageRules 한 곳에 둔다(전부터 여기서 가져다 쓰던 곳을 위해 그대로 내보낸다) */
export { BOT };

export function countEvent(eventId: string, kind: CountKind) {
    // 기다리지 않는다: 숫자 하나가 빠져도 화면에는 영향이 없다
    sendTrack({ t: "event", e: eventId, k: kind });
}

/** 상세 조회는 같은 창에서 새로 고침할 때마다 늘지 않게 한 번만 (창을 닫으면 사라지는 sessionStorage, 서버로 보내지 않음) */
export function countViewOnce(eventId: string) {
    try {
        const key = `pica-viewed-${eventId}`;
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
    } catch { /* 저장소를 못 쓰면 그냥 센다 */ }
    countEvent(eventId, "view");
}
