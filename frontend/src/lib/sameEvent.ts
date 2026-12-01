// 공개 판단: 같은 계정이 같은 행사를 여러 게시물로 올린 대기 글을 한 묶음으로 (specs/029, 운영자 2026-12-01 «모두 같은 행사잖아»)

export type SamePost = {
    id: string;
    collected_at?: string;
    content?: {
        title?: unknown; description?: unknown; review_bucket?: unknown; publish_approved_at?: unknown; publish_failed_at?: unknown;
        ai_suggestion?: { account?: unknown; date_start?: unknown; date_end?: unknown; venue?: unknown; poster_url?: unknown } | null;
        [k: string]: unknown;
    } | null;
    image_urls?: unknown;
};

const ISO = /^20\d\d-\d\d-\d\d$/;
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** 제목 비교용: 소문자, 글자·숫자만(띄어쓰기·기호·이모지 뺌) */
export function titleKey(title: unknown): string {
    return str(title).toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "");
}

function accountOf(p: SamePost): string {
    return str(p.content?.ai_suggestion?.account).trim().replace(/^@/, "").toLowerCase();
}

function range(p: SamePost): [string, string] | null {
    const a = p.content?.ai_suggestion;
    const s = str(a?.date_start), e = str(a?.date_end) || s;
    return ISO.test(s) && ISO.test(e) ? [s, e] : null;
}

/** 두 글이 같은 행사로 보이는가: 같은 계정 + 제목 앞부분이 같음(짧은 쪽 5자 이상) + 기간이 둘 다 있으면 겹침 */
export function sameEvent(a: SamePost, b: SamePost): boolean {
    const acc = accountOf(a);
    if (!acc || acc !== accountOf(b)) return false;
    const ta = titleKey(a.content?.title), tb = titleKey(b.content?.title);
    const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
    if (short.length < 5 || !long.startsWith(short)) return false;
    const ra = range(a), rb = range(b);
    if (ra && rb && !(ra[0] <= rb[1] && rb[0] <= ra[1])) return false;
    return true;
}

/** 대표로 고를 점수: 승인함 > 날짜 > 장소 > 포스터 > 본문 길이 */
export function repScore(p: SamePost): number {
    const c = p.content || {};
    const a = c.ai_suggestion || {};
    let s = 0;
    if (str(c.publish_approved_at)) s += 1000;
    if (range(p)) s += 100;
    if (str(a.venue).trim()) s += 10;
    if (str(a.poster_url) || (Array.isArray(p.image_urls) && p.image_urls.length)) s += 5;
    s += Math.min(str(c.description).length, 2000) / 1000;
    return s;
}

const BUCKET_RANK: Record<string, number> = { consent: 3, human: 2, candidate: 1 };

export type SameGroup<T extends SamePost> = {
    key: string;          // 묶음 이름(가장 먼저 모인 글 id) — 대표를 바꿔도 그대로
    rep: T;               // 대표 글
    others: T[];          // 나머지(같은 행사로 보이는 글)
    bucket: string;       // 묶음이 보일 갈래(가장 엄한 것)
};

/**
 * 대기 글 → 묶음. 묶이지 않은 글도 한 장짜리 묶음으로 돌려준다(순서는 처음 목록 순서).
 * pick: 묶음 key → 운영자가 고른 대표 id. split: 운영자가 «묶음 풀기»한 묶음 key.
 */
export function groupSameEvent<T extends SamePost>(posts: T[], pick: Record<string, string> = {}, split: ReadonlySet<string> = new Set()): SameGroup<T>[] {
    const parent = posts.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const byAcc = new Map<string, number[]>();
    posts.forEach((p, i) => { const a = accountOf(p); if (a) byAcc.set(a, [...(byAcc.get(a) || []), i]); });
    for (const idx of byAcc.values()) {
        for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) {
            if (sameEvent(posts[idx[x]], posts[idx[y]])) { const rx = find(idx[x]), ry = find(idx[y]); if (rx !== ry) parent[Math.max(rx, ry)] = Math.min(rx, ry); }
        }
    }
    const members = new Map<number, number[]>();
    posts.forEach((_, i) => { const r = find(i); members.set(r, [...(members.get(r) || []), i]); });
    const out: SameGroup<T>[] = [];
    for (const [root, idx] of [...members].sort((a, b) => a[0] - b[0])) {
        const key = posts[root].id;
        const list = idx.map(i => posts[i]);
        if (list.length > 1 && split.has(key)) {
            for (const p of list) out.push({ key: p.id, rep: p, others: [], bucket: str(p.content?.review_bucket) });
            continue;
        }
        const chosen = list.find(p => p.id === pick[key]);
        const rep = chosen || [...list].sort((a, b) => repScore(b) - repScore(a))[0];
        const bucket = list.map(p => str(p.content?.review_bucket)).sort((a, b) => (BUCKET_RANK[b] || 0) - (BUCKET_RANK[a] || 0))[0];
        out.push({ key, rep, others: list.filter(p => p !== rep), bucket });
    }
    return out;
}
