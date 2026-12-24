/**
 * 관리자 화면 DB 읽기 기억(운영자 2026-12-23 «메뉴를 이동할때 마다 읽는 거면 새로고침 할때만 읽도록 해도 되지않아?»).
 *
 * 관리자 화면은 메뉴에 들어갈 때마다 처음부터 다시 읽었다(Supabase 전송량: 업로드 대기열 한 시간에 45번 등).
 * 브라우저 supabase 클라이언트의 fetch 를 감싸, 관리자 주소(/admin…)에 있을 때의 REST 읽기(GET·HEAD)는
 * 같은 주소면 기억해 둔 응답을 다시 쓴다. 새로 읽는 때:
 *  - 브라우저 새로고침(기억은 탭 메모리에만 있다)
 *  - 관리자 상단 «새로고침» 단추(clearAdminReadCache 뒤 화면을 다시 그림)
 *  - 무엇이든 바꾸는 요청(POST·PATCH·PUT·DELETE — 저장·승인·rpc)을 보낸 직후: 기억을 통째로 비운다
 *  - 주기적으로 상태를 보는 화면은 다시 읽기 전에 clearAdminReadCache() 를 부른다
 * 공개 화면(/admin 밖)은 건드리지 않는다. 로그인·저장소 요청도 건드리지 않는다(/rest/v1/ 만).
 */

type Saved = { status: number; statusText: string; headers: [string, string][]; body: string; at: number };

const store = new Map<string, Saved>();
const listeners = new Set<() => void>();

/** 읽기만 하는 rpc(POST 로 가지만 DB 를 바꾸지 않는다) — 관리자 화면·메뉴 숫자가 열 때마다 부른다.
 *  여기 없는 rpc 는 바꾸는 요청으로 보고 기억을 비운다(새 rpc 가 읽기 전용이면 여기 더한다) */
export const READ_ONLY_RPC = new Set([
    "poster_dup_candidates", "storage_usage", "ended_events_report",
    "admin_member_points", "admin_member_providers", "admin_push_stats", "admin_member_stats", "admin_member_activity",
    "admin_space_board", "admin_space_todo",
]);

function rpcName(url: string): string | null {
    const m = url.match(/\/rest\/v1\/rpc\/([A-Za-z0-9_]+)/);
    return m ? m[1] : null;
}

function isReadMethod(method: string, url: string): boolean {
    const m = method.toUpperCase();
    if (m === "GET" || m === "HEAD") return true;
    const fn = rpcName(url);
    return m === "POST" && !!fn && READ_ONLY_RPC.has(fn);
}

export function isCacheableRead(method: string, url: string, pathname: string): boolean {
    return isReadMethod(method, url) && url.includes("/rest/v1/") && pathname.startsWith("/admin");
}

export function isWrite(method: string, url = ""): boolean {
    return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) && !isReadMethod(method, url);
}

/** 같은 읽기인지 가르는 열쇠 — 주소 + 응답 모양을 바꾸는 머리말(Range·Prefer·Accept) + rpc 인자 */
export function cacheKey(method: string, url: string, headers: Headers, body = ""): string {
    return [method.toUpperCase(), url, headers.get("range") || "", headers.get("prefer") || "", headers.get("accept") || "", body].join("\u0001");
}

export function clearAdminReadCache(): void {
    store.clear();
    for (const f of listeners) f();
}

/** 기억을 비울 때 알림(관리자 틀이 «마지막으로 읽은 시각» 표시를 지울 때 쓴다) */
export function onAdminCacheClear(f: () => void): () => void {
    listeners.add(f);
    return () => { listeners.delete(f); };
}

export function adminCacheSize(): number {
    return store.size;
}

function rebuild(s: Saved): Response {
    return new Response(s.body === "" && s.status === 204 ? null : s.body, { status: s.status, statusText: s.statusText, headers: s.headers });
}

/** supabase createClient({ global: { fetch } }) 에 넣는 fetch. base 는 시험에서 바꿔 넣는다 */
export function makeAdminCachingFetch(base: typeof fetch, pathnameOf: () => string = () => (typeof window === "undefined" ? "" : window.location.pathname)): typeof fetch {
    return async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const method = (init?.method || (typeof input === "object" && "method" in input ? input.method : "GET") || "GET").toUpperCase();
        if (isWrite(method, url)) {
            const res = await base(input, init);
            if (url.includes("/rest/v1/")) clearAdminReadCache();
            return res;
        }
        if (!isCacheableRead(method, url, pathnameOf())) return base(input, init);
        const key = cacheKey(method, url, new Headers(init?.headers), typeof init?.body === "string" ? init.body : "");
        const hit = store.get(key);
        if (hit) return rebuild(hit);
        const res = await base(input, init);
        if (res.ok) {
            const body = method === "HEAD" ? "" : await res.clone().text();
            const headers: [string, string][] = [];
            res.headers.forEach((v, k) => headers.push([k, v]));
            store.set(key, { status: res.status, statusText: res.statusText, headers, body, at: Date.now() });
        }
        return res;
    };
}
