/**
 * 사람으로 본 뒤에만 센다 (2026-12-23 운영자 «로봇이 들어오면 감지해서 통계에서 빼자»).
 * 이름을 숨긴 자동 접속(메타 DM 링크 검사 등, 보통 윈도우 PC 크롬으로 보인다)은 화면을 열기만 하고 아무것도 하지 않는다.
 * 그래서 «화면이 보이는 상태에서 스크롤·터치·클릭·키 입력 중 하나가 있거나, 화면이 보인 채 5초가 넘은 뒤»에야 숫자를 보낸다.
 * 그 전에 부른 세기는 대기열에 두었다가 사람으로 보는 순간 한꺼번에 보낸다. 끝내 사람으로 보지 못한 채 화면을 떠나면(pagehide)
 * 대기열은 버리고 «5초 안에 행동 없이 나감» 하나를 센다(onLeftFast — 진짜 사람이 5초 안에 나간 것도 여기 들어간다).
 * 한 번 사람으로 본 창은 새로 고침해도 사람으로 본다(sessionStorage, 서버로 보내지 않음).
 *
 * 규칙은 createHumanGate(순수 — 시계·화면 상태·타이머를 밖에서 넣는다), 브라우저 연결은 whenHuman·initHumanGate.
 * 시험: src/lib/__tests__/humanGate.test.mjs. 다른 lib 을 값으로 가져오지 않는다.
 */

export const HUMAN_WAIT_MS = 5000;
export const HUMAN_KEY = "pica-human";

export interface GateEnv {
    now(): number;
    visible(): boolean;
    /** ms 뒤 한 번 부른다. 되돌린 함수로 취소 */
    later(fn: () => void, ms: number): () => void;
}

export interface HumanGate {
    /** 사람으로 봤으면 바로, 아니면 대기열에 넣었다가 사람으로 볼 때 부른다 */
    whenHuman(cb: () => void): void;
    /** 스크롤·터치·클릭·키 입력 */
    input(): void;
    /** 화면이 보이게/가려지게 됨 */
    visibility(): void;
    /** 화면을 떠남(pagehide). 사람으로 보지 못했으면 대기열을 버리고 true(«5초 안에 행동 없이 나감»을 셀 때) — 한 번만 */
    leave(): boolean;
    /** 뒤로 가기 캐시(bfcache)로 같은 화면이 되살아남 — 다시 기다린다 */
    resume(): void;
    isHuman(): boolean;
}

export function createHumanGate(env: GateEnv, opts: { human?: boolean; onHuman?: () => void } = {}): HumanGate {
    let human = !!opts.human;
    let left = false;
    let queue: (() => void)[] = [];
    let visibleMs = 0;
    let since: number | null = null;
    let cancel: (() => void) | null = null;

    const flush = () => {
        const q = queue;
        queue = [];
        for (const cb of q) { try { cb(); } catch { /* 하나가 실패해도 나머지는 보낸다 */ } }
    };
    const becomeHuman = () => {
        if (human || left) return;
        human = true;
        if (cancel) { cancel(); cancel = null; }
        opts.onHuman?.();
        flush();
    };
    // 화면이 보인 시간을 모아 5초가 차면 사람으로 본다
    const arm = () => {
        if (cancel) { cancel(); cancel = null; }
        if (human || left) return;
        if (env.visible()) {
            since ??= env.now();
            const rest = HUMAN_WAIT_MS - visibleMs - (env.now() - since);
            if (rest <= 0) { becomeHuman(); return; }
            cancel = env.later(check, rest);
        } else if (since !== null) {
            visibleMs += env.now() - since;
            since = null;
        }
    };
    const check = () => { cancel = null; arm(); };

    if (!human) arm();

    return {
        whenHuman(cb) {
            if (left) return;
            if (human) { try { cb(); } catch { /* 세기 실패는 화면에 영향 없음 */ } return; }
            queue.push(cb);
        },
        input() {
            if (env.visible()) becomeHuman();
        },
        visibility() { arm(); },
        leave() {
            if (human || left) return false;
            left = true;
            if (cancel) { cancel(); cancel = null; }
            queue = [];
            return true;
        },
        resume() {
            if (!left) return;
            left = false;
            visibleMs = 0;
            since = null;
            arm();
        },
        isHuman: () => human,
    };
}

/* ── 브라우저 연결 ───────────────────────────────────────────── */

let gate: HumanGate | null = null;
let leftFastHandler: (() => void) | null = null;

/**
 * 화면이 뜰 때 한 번 부른다(UsageTracker). 입력·화면 상태·pagehide 를 듣기 시작한다. 두 번째부터는 아무것도 안 한다.
 * onLeftFast: 사람으로 보지 못한 채 떠날 때 한 번 부른다(그 창에서 사람으로 본 적이 없을 때만).
 */
export function initHumanGate(onLeftFast?: () => void): HumanGate | null {
    if (onLeftFast) leftFastHandler = onLeftFast;
    if (gate || typeof window === "undefined" || typeof document === "undefined") return gate;
    let remembered = false;
    try { remembered = sessionStorage.getItem(HUMAN_KEY) === "1"; } catch { /* 저장소를 못 쓰면 매번 확인 */ }
    gate = createHumanGate({
        now: () => Date.now(),
        visible: () => document.visibilityState === "visible",
        later: (fn, ms) => { const id = window.setTimeout(fn, ms); return () => window.clearTimeout(id); },
    }, {
        human: remembered,
        onHuman: () => { try { sessionStorage.setItem(HUMAN_KEY, "1"); } catch { /* 이번 화면에서만 */ } },
    });
    const g = gate;
    const onInput = () => g.input();
    for (const t of ["scroll", "touchstart", "pointerdown", "keydown", "wheel"]) {
        window.addEventListener(t, onInput, { passive: true, capture: true });
    }
    document.addEventListener("visibilitychange", () => g.visibility());
    window.addEventListener("pagehide", () => { if (g.leave()) leftFastHandler?.(); });
    window.addEventListener("pageshow", e => { if (e.persisted) g.resume(); });
    return gate;
}

/** 사람으로 본 뒤에 cb 를 부른다. 연결 전(initHumanGate 전)이면 연결부터 한다. 서버 그림에서는 아무것도 안 한다 */
export function whenHuman(cb: () => void): void {
    const g = gate ?? initHumanGate();
    g?.whenHuman(cb);
}
