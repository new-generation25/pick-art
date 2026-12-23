import { supabase } from "@/lib/supabase";
import { isOpsDevice } from "@/lib/opsDevice";
import { whenHuman } from "@/lib/humanGate";
import { kstDay, usageLogOpen } from "@/lib/privacyVersion";
import { BOT, waitsForPolicy, type TrackBody } from "@/lib/usageRules";

/**
 * 숫자·이용 기록을 서버 길(/api/track)로 보낸다 (2026-12-23). 서버가 나라(x-vercel-ip-country)를 보고 국내 접속만 DB 로 넘긴다
 * — 나라는 서버만 알 수 있고 저장하지 않는다. 브라우저에서는 먼저 거른다:
 *   로봇 이름·자동 브라우저(navigator.webdriver) → 보내지 않고 «로봇 이름으로 뺌»을 창 하나에 한 번 센다
 *   관리자로 로그인한 적이 있는 기기(opsDevice) → 보내지 않는다
 *   사람으로 보기 전(lib/humanGate: 화면이 보인 채 입력 한 번 또는 5초) → 대기열에서 기다린다
 *   A 회원 방문(회원별 날짜·초)은 처리방침 새 판 시행일(lib/privacyVersion POLICY_EFFECTIVE) 전에는 보내지 않는다(서버·DB 도 한 번 더 막는다).
 *   B 머문 시간·C 검색어·로그인 권유 창 숫자는 계정과 잇지 않는 합계라 배포하는 날부터 보낸다(2026-12-23 운영자 결정)
 * 로그인했으면 로그인 토큰을 붙인다: DB 함수가 관리자 접속을 빼고(is_admin), 회원 방문(A)은 본인 계정에만 쓴다(auth.uid).
 */

let token: string | null = null;
let wired = false;

function wire() {
    if (wired || typeof window === "undefined") return;
    wired = true;
    void supabase.auth.getSession().then(({ data }) => { token = data.session?.access_token ?? null; }, () => undefined);
    supabase.auth.onAuthStateChange((_e, s) => { token = s?.access_token ?? null; });
}

export function isAutomated(): boolean {
    return typeof navigator === "undefined" || !!navigator.webdriver || BOT.test(navigator.userAgent);
}

function post(body: TrackBody, auth: string | null) {
    try {
        void fetch("/api/track", {
            method: "POST",
            keepalive: true,   // 화면을 떠날 때(pagehide) 보내는 것도 끝까지 가게
            headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
            body: JSON.stringify(body),
        }).then(() => undefined, () => undefined);
    } catch { /* 숫자 하나가 빠져도 화면에는 영향이 없다 */ }
}

/** 로봇 이름으로 뺀 접속을 창 하나에 한 번 센다(사람과 잇지 않는 날짜별 숫자) */
export function countBotOnce() {
    if (typeof window === "undefined" || isOpsDevice()) return;
    try {
        if (sessionStorage.getItem("pica-bot-counted")) return;
        sessionStorage.setItem("pica-bot-counted", "1");
    } catch { /* 저장소를 못 쓰면 그냥 센다 */ }
    post({ t: "skip", k: "bot_ua" }, null);
}

/** 사람으로 보지 못한 채 떠난 접속 하나(pagehide). 대기열을 거치지 않고 바로 보낸다 */
export function countLeftFast() {
    if (isAutomated() || isOpsDevice()) return;
    post({ t: "skip", k: "left_fast" }, null);
}

/**
 * 보낸다. opts.now: 화면을 떠나는 중이면(pagehide) 사람 확인 대기열을 거치지 않는다(그때는 이미 사람으로 본 경우만 부른다).
 * opts.token: 부르는 쪽이 이미 아는 로그인 토큰(떠나는 중에는 기다릴 수 없다)
 */
export function sendTrack(body: TrackBody, opts: { now?: boolean; token?: string | null } = {}) {
    if (isAutomated()) { countBotOnce(); return; }
    if (isOpsDevice()) return;
    if (waitsForPolicy(body) && !usageLogOpen(kstDay(Date.now()))) return;
    wire();
    const go = () => post(body, opts.token !== undefined ? opts.token : token);
    if (opts.now) go();
    else whenHuman(go);
}
