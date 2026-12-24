/**
 * 로그인 흐름의 규칙 (2026-12-23 운영자 «다섯 곳 모두 고쳐» — 로그인에서 이용자를 놓치는 다섯 곳).
 *   ① 찜을 누르고 로그인하면 돌아와서 저절로 찜(«로그인 뒤 할 일»을 이 기기 저장소에 10분만 적어 둔다)
 *   ② 로그인 뒤 보던 화면으로(next) — 같은 사이트 안 경로만 받는다(열린 리다이렉트 막기)
 *   ⑤ 누른 자리(찜·장소 찜·알림·제보·협약)에 맞는 로그인 화면 한 줄
 * 순수 함수만 둔다(시험: src/lib/__tests__/loginFlow.test.mjs). 다른 lib 을 값으로 가져오지 않는다.
 * 방문 기록을 남기지 않는다: 적어 두는 것은 이 기기 localStorage 의 할 일 하나뿐이고 서버로 보내지 않는다.
 */

/** 로그인·가입 화면 자체. 이 경로들로는 돌려보내지 않는다(로그인 화면으로 다시 가는 고리를 막는다) */
const AUTH_PATH = /^\/(?:login|welcome|signup)(?:[/?#]|$)|^\/auth\//;

/**
 * 로그인 뒤 돌아갈 주소(next) 검사. 같은 사이트 안 경로만 돌려주고, 아니면 null.
 * «/» 로 시작하고 «//» 가 아니어야 한다(전부터 있던 검사). 거기에 더해
 * 역슬래시(브라우저가 «/\evil.com» 을 «//evil.com» 처럼 읽는다)와 제어 문자(탭·줄바꿈은 주소에서 지워져 «/\t/evil.com» → «//evil.com»)를 거절한다.
 * 스킴(https:, javascript:)이 붙은 값은 «/» 로 시작하지 않으므로 거절된다.
 */
export function safeNext(raw: string | null | undefined): string | null {
    if (!raw || raw.length > 2000) return null;
    if (!raw.startsWith("/") || raw.startsWith("//")) return null;
    if (raw.includes("\\")) return null;
    if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
    if (AUTH_PATH.test(raw)) return null;
    return raw;
}

/** 어디서 로그인하러 왔는지(로그인 화면 한 줄을 고른다) */
export type LoginWhy = "fav" | "venue" | "push" | "tip" | "partner" | "stamp" | "space";
const WHYS: readonly LoginWhy[] = ["fav", "venue", "push", "tip", "partner", "stamp", "space"];

/** 로그인 화면으로 보낸 뒤 이 자리로 돌아오는 주소. path 가 같은 사이트 경로가 아니거나 «/» 면 next 를 붙이지 않는다 */
export function loginHref(path?: string | null, why?: LoginWhy | null): string {
    const q = new URLSearchParams();
    const next = safeNext(path);
    if (next && next !== "/") q.set("next", next);
    if (why && WHYS.includes(why)) q.set("why", why);
    const s = q.toString();
    return s ? `/login?${s}` : "/login";
}

/** 로그인 화면 주소의 검색 값(window.location.search)에서 돌아갈 곳 */
export function nextFromSearch(search: string): string | null {
    return safeNext(new URLSearchParams(search).get("next"));
}

/** 로그인 화면 주소에서 «어디서 왔는지». ?why= 가 먼저, 없으면 next 경로로 짐작(제보·협약), 모르면 null */
export function loginWhy(search: string): LoginWhy | null {
    const q = new URLSearchParams(search);
    const why = q.get("why");
    if (why && (WHYS as readonly string[]).includes(why)) return why as LoginWhy;
    const next = safeNext(q.get("next")) || "";
    if (/^\/tip(?:[/?#]|$)/.test(next)) return "tip";
    if (/^\/partners(?:[/?#]|$)/.test(next)) return "partner";
    return null;
}

/** 로그인 화면 제목 아래 한 줄. 실제로 되는 기능만 쓴다(브랜드 가이드 7절 말투: 해요체, 과장 없이) */
export const LOGIN_LEAD: Record<LoginWhy | "default", string> = {
    fav: "로그인하면 이 행사를 바로 찜해 둘게요. 알림을 켜면 전날 알려 드려요.",
    venue: "로그인하면 이 장소를 찜해 둘게요. 알림을 켜면 새 행사가 올라올 때 알려 드려요.",
    push: "찜한 행사 전날과 금요일 주말 소식을 휴대폰으로 받아요.",
    tip: "로그인하면 제보가 피카에 실렸을 때 활동 포인트가 쌓여요.",
    partner: "로그인하면 신청 상태를 보고 언제든 철회를 요청할 수 있어요.",
    stamp: "모은 우표를 계정으로 옮겨 드려요. 휴대폰을 바꿔도 남아 있어요.",
    space: "로그인하면 공간 페이지를 직접 고칠 수 있어요.",
    default: "찜한 행사와 내 지역을 어느 기기에서나 볼 수 있어요.",
};

export function loginLead(why: LoginWhy | null): string {
    return LOGIN_LEAD[why ?? "default"];
}

/**
 * 로그인 권유 창(세 번째 화면) 글 (2026-12-23 운영자 확정). 로그인 화면 맨 아래 작은 글도 같은 말을 쓴다.
 * 앱 안 브라우저(lib/inApp kakaoFirst)면 구글 버튼을 빼므로 작은 글도 카카오만 말한다.
 */
export const LOGIN_NUDGE = {
    title: "더 둘러보려면 로그인해 주세요",
    body: "고른 지역과 관심 분야의 행사를 먼저 보여 드려요.",
    later: "그냥 볼게요",
} as const;

/** 작은 글. providers: 보이는 로그인 버튼(both = 카카오·구글, kakao = 앱 안 브라우저, google = 카카오 로그인을 끈 때) */
export function loginSmallText(providers: "both" | "kakao" | "google"): string {
    const which = providers === "kakao" ? "카카오" : providers === "google" ? "구글" : "카카오나 구글";
    return `아이디와 비밀번호를 만들지 않고, 사용하던 ${which} 계정으로 바로 돼요.`;
}

/* ── 로그인 뒤 할 일 ───────────────────────────────────────────────
 * 주소 표시(?fav=1)로 하지 않는다: 그 링크를 받은 다른 회원에게 저절로 찜이 된다.
 * sessionStorage 가 아니라 localStorage 에 둔다: 카카오톡을 거쳐 돌아오면 새 탭이 될 수 있는데 sessionStorage 는 탭마다 따로다.
 * (다른 브라우저로 돌아오면 localStorage 도 없지만, 그때는 로그인 정보(같은 localStorage)도 없어 로그인 자체가 그 브라우저에서 이어지지 않는다)
 * 할 일은 하나만 둔다(마지막에 누른 것). 10분이 지나면 버린다. 꺼낼 때 지우므로 새로 고침해도 다시 하지 않는다.
 */
export type AfterLoginKind = "fav" | "venue" | "push";
/**
 * id: 찜이면 행사 id, 장소 찜이면 장소 id, 알림이면 AFTER_LOGIN_PUSH_ID.
 * 알림은 경로로 맞추지 않는다: 홈(/)은 가입 뒤 내 지역 쿠키로 /region/… 으로 옮겨 가 경로가 달라진다
 */
export interface AfterLogin { kind: AfterLoginKind; id: string; at: number }

export const AFTER_LOGIN_KEY = "pica-after-login";
export const AFTER_LOGIN_TTL_MS = 10 * 60 * 1000;
export const AFTER_LOGIN_PUSH_ID = "push";

/** localStorage 와 같은 모양(시험에서는 Map 으로 바꿔 넣는다) */
export interface KeyStore {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

const KINDS: readonly AfterLoginKind[] = ["fav", "venue", "push"];

/** 이 기기 localStorage. 못 쓰는 환경(서버, 막힌 저장소)이면 null */
export function localStore(): KeyStore | null {
    try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
}

/** 적어 둔 값 읽기. 깨졌거나 기한이 지났으면 null */
export function readAfterLogin(raw: string | null, now: number): AfterLogin | null {
    if (!raw) return null;
    let v: unknown;
    try { v = JSON.parse(raw); } catch { return null; }
    if (!v || typeof v !== "object") return null;
    const { kind, id, at } = v as Record<string, unknown>;
    if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) return null;
    if (typeof id !== "string" || !id || id.length > 300) return null;
    if (typeof at !== "number" || !Number.isFinite(at)) return null;
    // 시계가 조금 어긋난 기기를 위해 앞으로 1분까지는 받는다
    if (at > now + 60_000 || now - at > AFTER_LOGIN_TTL_MS) return null;
    return { kind: kind as AfterLoginKind, id, at };
}

/** 로그인으로 보내기 직전에 적는다 */
export function saveAfterLogin(store: KeyStore | null, kind: AfterLoginKind, id: string, now: number): void {
    if (!store || !id) return;
    try { store.setItem(AFTER_LOGIN_KEY, JSON.stringify({ kind, id, at: now })); } catch { /* 못 적으면 돌아와서 다시 누르면 된다 */ }
}

/** 적어 둔 할 일이 이것(kind·id)인지 보기만 한다(지우지 않는다). 화면을 옮겨 가는 중일 수 있는 곳(홈의 알림 버튼)에서 먼저 본다 */
export function peekAfterLogin(store: KeyStore | null, kind: AfterLoginKind, id: string, now: number): boolean {
    if (!store) return false;
    let raw: string | null;
    try { raw = store.getItem(AFTER_LOGIN_KEY); } catch { return false; }
    const a = readAfterLogin(raw, now);
    return !!a && a.kind === kind && a.id === id;
}

/**
 * 돌아와 로그인된 것을 확인한 뒤 부른다. 적어 둔 할 일이 이것(kind·id)이면 지우고 true — 한 번만 실행된다.
 * 기한이 지났거나 깨진 값은 지운다. 다른 자리의 할 일이면 그대로 두고 false.
 */
export function takeAfterLogin(store: KeyStore | null, kind: AfterLoginKind, id: string, now: number): boolean {
    if (!store) return false;
    let raw: string | null;
    try { raw = store.getItem(AFTER_LOGIN_KEY); } catch { return false; }
    if (raw === null) return false;
    const a = readAfterLogin(raw, now);
    const drop = () => { try { store.removeItem(AFTER_LOGIN_KEY); } catch { /* 지우지 못하면 기한(10분)이 지나 버려진다 */ } };
    if (!a) { drop(); return false; }
    if (a.kind !== kind || a.id !== id) return false;
    drop();
    return true;
}

/* ── 가입 화면에서 «보던 지역» 짐작 ─────────────────────────────── */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 돌아갈 주소에서 지역을 짐작할 단서. 지역 이름이 맞는지는 쓰는 쪽(가입 화면)이 지역 목록으로 거른다.
 *   pathname: 경로(/region/<slug> 면 쓰는 쪽이 regionFromPath 로 읽는다)
 *   regionParam: ?region= 값(쉼표로 여럿일 수 있다)
 *   eventId / venueId: /events/<uuid>, /venues/<uuid> 면 그 id(쓰는 쪽이 DB 에서 지역을 읽는다)
 */
export function nextPlace(next: string | null): { pathname: string; regionParam: string | null; eventId: string | null; venueId: string | null } {
    const safe = safeNext(next);
    if (!safe) return { pathname: "/", regionParam: null, eventId: null, venueId: null };
    const u = new URL(safe, "https://picka.news");
    const ev = u.pathname.match(/^\/events\/([^/]+)/)?.[1] ?? null;
    const ve = u.pathname.match(/^\/venues\/([^/]+)/)?.[1] ?? null;
    return {
        pathname: u.pathname,
        regionParam: u.searchParams.get("region"),
        eventId: ev && UUID.test(ev) ? ev : null,
        venueId: ve && UUID.test(ve) ? ve : null,
    };
}
