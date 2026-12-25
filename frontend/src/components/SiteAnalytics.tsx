"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { isOpsDevice } from "@/lib/opsDevice";
import { BOT } from "@/lib/countEvent";

/**
 * Vercel Web Analytics — 방문 수와 유입 경로(utm 포함). 쿠키를 쓰지 않는다.
 * 운영자는 세지 않는다: 관리자 화면(/admin), 관리자로 로그인한 적이 있는 기기, 자동 브라우저, 이름이 로봇인 접속.
 */
function dropOps(event: BeforeSendEvent): BeforeSendEvent | null {
    if (typeof window === "undefined") return event;
    if (navigator.webdriver) return null;
    if (BOT.test(navigator.userAgent)) return null; // 이름이 로봇인 접속(행사 조회 수와 같은 목록, 12/23)
    if (isOpsDevice()) return null;
    try {
        if (new URL(event.url).pathname.startsWith("/admin")) return null;
    } catch { /* 주소를 못 읽으면 그대로 센다 */ }
    return event;
}

export function SiteAnalytics() {
    return <Analytics beforeSend={dropOps} />;
}
