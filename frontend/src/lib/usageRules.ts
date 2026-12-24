/**
 * 이용 기록·숫자 세기 규칙 (2026-12-23 운영자 «재방문 카운트는 로그인 사용자 계정으로 하면 되고. 가급적 로그인을 유도하고.
 * 머문 시간이나 검색어 같은것도 로그로 남기고», 같은 날 «로봇이 들어오면 감지해서 통계에서 빼자»).
 *   A 회원 방문: 하루 한 줄(날짜 + 그날 화면을 본 초). 어느 화면인지·IP 는 남기지 않는다
 *   B 행사 화면에 머문 시간: 구간별 날짜별 숫자(계정과 잇지 않음)
 *   C 검색어: 날짜·말·지역별 숫자(계정과 잇지 않음). 이메일·전화번호 모양·주소는 저장하지 않는다
 *   D 해외·자동 접속 빼기: 나라는 서버(x-vercel-ip-country)에서만 본다. 로봇 이름은 브라우저와 서버 둘 다에서 본다
 *   로그인 권유 창: 로그인 안 한 사람이 세 번째 화면으로 갈 때 한 번. 화면 수는 이 기기 안에서만 센다
 * 순수 함수만 둔다(시험: src/lib/__tests__/usageRules.test.mjs). 다른 lib 을 값으로 가져오지 않는다.
 */

/* ── D. 로봇·해외 접속 ─────────────────────────────────────────── */

/** 이름이 로봇인 접속(검색 로봇·링크 미리보기·자동 브라우저). 페이지를 읽는 것은 막지 않고 숫자에서만 뺀다 */
export const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|kakaotalk-scrap|yeti|headless|lighthouse/i;

export function isBotAgent(ua: string | null | undefined): boolean {
    return !ua || BOT.test(ua);
}

/**
 * 숫자 세기·기록 기준이 바뀐 날(한국 날짜). 이날부터 행사 조회·머문 시간 등은 «국내 접속 + 사람으로 본 접속»만 센다
 * (해외 서버의 링크 검사, 화면을 보이기만 하고 5초 안에 행동 없이 나간 접속을 뺀다). 지난 숫자는 다시 거를 수 없다.
 * 관리자 화면의 행사 조회 추이 그래프에 이날을 표시한다. 바뀐 코드를 실제로 배포한 날로 고친다.
 */
export const COUNT_RULE_CHANGED = "2026-12-24";

/** 서버가 받은 나라 값(x-vercel-ip-country)으로 셀지. 한국만 센다. 값이 없으면(로컬·알 수 없음) 세지 않는다 */
export function countsFromCountry(country: string | null | undefined): boolean {
    return (country || "").trim().toUpperCase() === "KR";
}

/* ── B. 머문 시간 ─────────────────────────────────────────────── */

/** 움직임이 없으면 이만큼 지난 뒤부터 세지 않는다 */
export const IDLE_MS = 30 * 60 * 1000;

export type DwellBucket = "lt10" | "10_29" | "30_119" | "ge120";
export const DWELL_BUCKETS: readonly DwellBucket[] = ["lt10", "10_29", "30_119", "ge120"];

/** 머문 초 → 구간: 10초 미만 / 10~29 / 30~119 / 120초 이상 */
export function dwellBucket(seconds: number): DwellBucket {
    const s = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
    if (s < 10) return "lt10";
    if (s < 30) return "10_29";
    if (s < 120) return "30_119";
    return "ge120";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 행사 화면 경로(/events/<uuid>)면 그 id */
export function eventIdFromPath(path: string | null | undefined): string | null {
    const m = (path || "").match(/^\/events\/([^/?#]+)\/?$/);
    return m && UUID.test(m[1]) ? m[1].toLowerCase() : null;
}

/**
 * 화면을 본 시간 시계. 화면이 실제로 보이는 동안만, 마지막 움직임 뒤 30분까지만 센다.
 *   acc: 모은 ms, since: 지금 세는 구간의 시작(안 세는 중이면 null), lastInput: 마지막 움직임, visible: 화면이 보이는지
 */
export interface Clock { acc: number; since: number | null; lastInput: number; visible: boolean; seen: boolean }

export function clockStart(now: number, visible: boolean): Clock {
    return { acc: 0, since: visible ? now : null, lastInput: now, visible, seen: visible };
}

/** 지금까지 센 시간을 acc 로 옮긴다 */
export function clockBank(c: Clock, now: number): Clock {
    if (c.since === null) return c;
    const end = Math.min(now, c.lastInput + IDLE_MS);
    const acc = c.acc + Math.max(0, end - c.since);
    return { ...c, acc, since: now < c.lastInput + IDLE_MS ? now : null };
}

/** 화면이 보이게/가려지게 됐을 때. 다시 보이는 것도 움직임으로 친다 */
export function clockOnVisible(c: Clock, visible: boolean, now: number): Clock {
    const b = clockBank(c, now);
    if (!visible) return { ...b, visible: false, since: null };
    return { ...b, visible: true, since: now, lastInput: now, seen: true };
}

/** 스크롤·터치·클릭·키 입력 */
export function clockOnInput(c: Clock, now: number): Clock {
    const b = clockBank(c, now);
    return { ...b, lastInput: now, since: b.visible ? (b.since ?? now) : null };
}

/** 모은 초(정수)를 꺼내고 남은 ms 는 둔다 */
export function clockTake(c: Clock, now: number): [number, Clock] {
    const b = clockBank(c, now);
    const s = Math.floor(b.acc / 1000);
    return [s, { ...b, acc: b.acc - s * 1000 }];
}

/** 한 번에 보낼 수 있는 회원 방문 초 상한(서버 함수와 같다) */
export const MEMBER_SECONDS_MAX = 4 * 3600;

/* ── C. 검색어 ────────────────────────────────────────────────── */

export const SEARCH_TERM_MAX = 40;

/** 도로명·지번 주소 모양: 한글 낱말 + (대로|로|길|동|리) + 빈칸 0~1 + 번지 숫자 */
const ADDRESS = /[가-힣]+(?:대로|로|길|동|리)\s?\d{1,5}(?:\s?-\s?\d{1,5})?/;

/**
 * 검색어 정리: 앞뒤 빈칸·겹친 빈칸·대소문자를 정리하고 40자까지. 저장하면 안 되는 말이면 null.
 *   이메일 모양, 숫자가 7자리 이상 이어진 것(빈칸·-·.·괄호·/ 를 빼고 셈 — 010-1234-5678 도 걸린다), 인터넷 주소(http·www.),
 *   집 주소 모양(도로명 «가야로 12»·«중앙대로 45번길 6», 지번 «봉황동 34-5»·«대동리 123» — 한글 낱말이 로·길·동·리로 끝나고 바로 번지 숫자)
 *   주소 모양은 «히어로 2»처럼 로·길·동·리로 끝나는 제목 + 숫자도 함께 걸린다(저장하지 않는 쪽을 택함). 숫자 없는 «봉황동»은 그대로 센다
 * DB 함수 count_search 도 같은 규칙으로 한 번 더 거른다.
 */
export function cleanSearchTerm(raw: string | null | undefined): string | null {
    const t = (raw || "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
    if (!t) return null;
    if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(t)) return null;
    if (/\d{7,}/.test(t.replace(/[\s.\-()/]/g, ""))) return null;
    if (/https?:|www\.|:\/\//.test(t)) return null;
    if (ADDRESS.test(t)) return null;
    return Array.from(t).slice(0, SEARCH_TERM_MAX).join("").trim() || null;
}

/** 지역 이름 정리(«김해», «김해,양산», «부산»). 글자·숫자·쉼표·가운뎃점만 30자까지 */
export function cleanRegion(raw: string | null | undefined): string {
    return Array.from((raw || "").replace(/[^가-힣a-zA-Z0-9,·]/g, "")).slice(0, 30).join("");
}

/* ── 로그인 권유 창 ───────────────────────────────────────────── */

/** 세지도 띄우지도 않는 화면(협약·설문·로그인·가입·약관·관리자, 로그인 안내가 따로 있는 우표첩·공간 고치기) */
const NUDGE_SKIP = /^\/(?:stamps|partners?|venue-survey|login|welcome|signup|privacy|terms|admin|auth|space-link|venues\/[^/?#]+\/edit)(?:[/?#]|$)/;

export function nudgeExcluded(path: string): boolean {
    return NUDGE_SKIP.test(path || "/");
}

/** 몇 번째 화면에서 띄우는지. 두 화면까지는 그대로 보고 세 번째 화면으로 갈 때 */
export const NUDGE_AT_SCREEN = 3;
/** 한 번 띄우면(닫거나 로그인 버튼을 누르거나) 이만큼 쉰다 */
export const NUDGE_SNOOZE_MS = 14 * 86400000;

/** 화면 수는 창 하나 안에서만(sessionStorage) 센다. 서버로 보내지 않는다 */
export interface NudgeScreens { n: number; last: string | null }
export const NUDGE_SCREENS_KEY = "pica-nudge-screens";
export const NUDGE_SNOOZE_KEY = "pica-nudge-snooze-until";

export function readNudgeScreens(raw: string | null): NudgeScreens {
    try {
        const v = raw ? JSON.parse(raw) : null;
        if (v && typeof v.n === "number" && v.n >= 0 && (v.last === null || typeof v.last === "string")) return { n: Math.floor(v.n), last: v.last };
    } catch { /* 깨졌으면 처음부터 */ }
    return { n: 0, last: null };
}

/** 화면을 옮길 때(경로가 바뀔 때만, 검색 값만 바뀐 것은 같은 화면). 빠지는 화면은 세지 않는다 */
export function nudgeAdvance(s: NudgeScreens, path: string): NudgeScreens {
    if (nudgeExcluded(path) || path === s.last) return s;
    return { n: s.n + 1, last: path };
}

/** 지금 띄울지 */
export function nudgeShouldShow(s: NudgeScreens, path: string, snoozeUntil: number, now: number, loggedIn: boolean): boolean {
    return !loggedIn && !nudgeExcluded(path) && s.last === path && s.n >= NUDGE_AT_SCREEN && now >= snoozeUntil;
}

export type NudgeCount = "shown" | "kakao" | "google" | "close";

/* ── 서버 길(/api/track)로 보내는 값 ──────────────────────────── */

export type EventCountKind = "view" | "outbound" | "calendar" | "share";
export type SkipKind = "bot_ua" | "left_fast";
/** 특집·골라 줘 숫자(specs/034): 특집을 연 창, 특집에서 행사로, 골라 줘 결과까지 본 창, 결과에서 행사로. 고른 조건은 보내지 않는다 */
export type SiteKind = "special_year_end" | "special_small_stage" | "special_to_event" | "pick_done" | "pick_to_event" | "stamp_added";

export type TrackBody =
    | { t: "event"; e: string; k: EventCountKind }
    | { t: "dwell"; e: string; b: DwellBucket }
    | { t: "member"; s: number }
    | { t: "search"; q: string; r: string; n: number }
    | { t: "nudge"; k: NudgeCount }
    | { t: "site"; k: SiteKind }
    | { t: "skip"; k: SkipKind };

const EVENT_KINDS: readonly string[] = ["view", "outbound", "calendar", "share"];
const NUDGE_KINDS: readonly string[] = ["shown", "kakao", "google", "close"];
const SKIP_KINDS: readonly string[] = ["bot_ua", "left_fast"];
/** DB 함수 count_site 와 같은 목록(20261225100000). stamp_added: 우표를 붙인 횟수(무엇을 봤는지는 보내지 않는다, specs/035) */
export const SITE_KINDS: readonly SiteKind[] = ["special_year_end", "special_small_stage", "special_to_event", "pick_done", "pick_to_event", "stamp_added"];

/**
 * 처리방침 새 판 시행일(안내 배포일 + 7일)부터만 받는 기록: A 회원 방문(회원별 날짜·초)뿐.
 * B 머문 시간·C 검색어·로그인 권유 창 숫자·뺀 수는 계정과 잇지 않는 날짜별 합계라 배포하는 날부터 센다(2026-12-23 운영자 결정).
 */
export function waitsForPolicy(b: TrackBody): boolean {
    return b.t === "member";
}

/** 받은 값 검사. 모양이 틀리면 null(서버는 아무것도 하지 않는다) */
export function parseTrack(v: unknown): TrackBody | null {
    if (!v || typeof v !== "object") return null;
    const o = v as Record<string, unknown>;
    const id = typeof o.e === "string" && UUID.test(o.e) ? o.e.toLowerCase() : null;
    switch (o.t) {
        case "event": return id && typeof o.k === "string" && EVENT_KINDS.includes(o.k) ? { t: "event", e: id, k: o.k as EventCountKind } : null;
        case "dwell": return id && typeof o.b === "string" && (DWELL_BUCKETS as readonly string[]).includes(o.b) ? { t: "dwell", e: id, b: o.b as DwellBucket } : null;
        case "member": {
            const s = typeof o.s === "number" && Number.isFinite(o.s) ? Math.floor(o.s) : NaN;
            return s >= 0 ? { t: "member", s: Math.min(s, MEMBER_SECONDS_MAX) } : null;
        }
        case "search": {
            const q = cleanSearchTerm(typeof o.q === "string" ? o.q : "");
            const n = typeof o.n === "number" && Number.isFinite(o.n) ? Math.max(0, Math.floor(o.n)) : NaN;
            return q && n >= 0 ? { t: "search", q, r: cleanRegion(typeof o.r === "string" ? o.r : ""), n } : null;
        }
        case "nudge": return typeof o.k === "string" && NUDGE_KINDS.includes(o.k) ? { t: "nudge", k: o.k as NudgeCount } : null;
        case "site": return (SITE_KINDS as readonly unknown[]).includes(o.k) ? { t: "site", k: o.k as SiteKind } : null;
        case "skip": return typeof o.k === "string" && SKIP_KINDS.includes(o.k) ? { t: "skip", k: o.k as SkipKind } : null;
        default: return null;
    }
}
