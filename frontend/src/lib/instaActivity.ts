// 관리자 «현황 › 인스타 활동»의 «그날 활동»·«최근 7일과 그 전 7일» (운영자 2026-11-29 «활동리포트도 피카앱으로»,
// 설계 docs/plan/admin_activity_design_2026-11-29). 따로 있던 «피카 활동 리포트» 아티팩트의 그날 화면을 옮긴 것.
// 자료: ops_snapshots 의 insta_activity(활동 한 줄씩, 최근 30일) · insta_daily(날짜별 합계) · insta_stats(계정 숫자) · insta_runs(회차).
// 순수 함수만 둔다(node 시험: src/lib/__tests__/instaActivity.test.mjs).

export type ActKind = "게시" | "스토리" | "팔로우" | "댓글" | "DM" | "허락요청" | "허락" | "반응" | "답례";
/** via: «허락» 줄이 DM 으로 받은 허락인지(«DM»)·댓글로 받은 허락인지(«댓글»). 12/2 전에 만든 자료에는 없다 */
export type Activity = { id: string; date: string; at?: string; kind: string; account?: string; name?: string; detail?: string; link?: string; result?: string; scale?: string; via?: string };
export type DailyRow = { date: string; posts?: number | null; posts_small?: number | null; posts_public?: number | null; stories?: number | null; follows?: number | null; comments?: number | null; dms?: number | null; new_permits?: number | null; permits_total?: number | null; feedback?: number | null; thanks_like?: number | null; thanks_reply?: number | null };
export type StatRow = { date: string; followers?: number | null; views_7d?: number | null };
export type RunRow = { date: string; round?: string; start?: string; end?: string; minutes?: number | null; status?: string; cache_read_m?: number | null };

/** 회차 기록의 상태 값 → 화면 글 */
export const RUN_STATUS: Record<string, string> = { done: "끝남", running: "기록 때 진행 중", failed: "실패", stopped: "멈춤" };

/** 운영 규칙의 하루 한도(docs/INSTA_ENGAGE.md): 피드 8 · 팔로우 12 · 일반 댓글 20 · 허락 DM 40.
 *  피드는 2026-12-02부터 8(그 전 11/27~12/1은 5) — 지난 날짜는 5로 본다.
 *  일반 댓글은 2026-12-08부터 다시 20. 11/29~12/7에는 0(대상 게시물은 좋아요 → 허락 DM)이었고 그 전은 20이었다
 *  — 지난 기록을 볼 때 «한도 넘음»이 잘못 뜨지 않게 날짜로 고른다 */
export const LIMITS = { posts: 8, follows: 12, comments: 20, dms: 40 } as const;
export const COMMENTS_ZERO_FROM = "2026-11-29";
export const COMMENTS_BACK_FROM = "2026-12-08";
export const POSTS_EIGHT_FROM = "2026-12-02";
export function limitsOn(date: string): { posts: number; follows: number; comments: number; dms: number } {
    const posts = date < POSTS_EIGHT_FROM ? 5 : LIMITS.posts;
    const comments = date >= COMMENTS_ZERO_FROM && date < COMMENTS_BACK_FROM ? 0 : LIMITS.comments;
    return { ...LIMITS, posts, comments };
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function addDay(day: string, k: number): string {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + k);
    return d.toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' → '11/29 (일)' */
export function dayLabel(day: string): string {
    const d = new Date(`${day}T00:00:00Z`);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()} (${"일월화수목금토"[d.getUTCDay()]})`;
}

/** 활동 시각 → 'hh:mm' (한국 시간). 시각이 없으면 "" */
export function hhmm(at?: string): string {
    if (!at) return "";
    const t = Date.parse(at);
    if (Number.isNaN(t)) return /^\d{4}-\d\d-\d\d[ T](\d\d:\d\d)/.exec(at)?.[1] || "";
    return new Date(t + 9 * 3600 * 1000).toISOString().slice(11, 16);
}

/** 계정 문자열(@handle) → 인스타 주소. 계정 꼴이 아니면 "" */
export function igLink(account?: string): string {
    const h = (account || "").trim().replace(/^@/, "");
    return /^[A-Za-z0-9._]{1,30}$/.test(h) ? `https://www.instagram.com/${h}/` : "";
}

export interface DayView {
    date: string;
    lists: Record<ActKind, Activity[]>;
    tiles: {
        posts: number; postsSmall: number | null; postsPublic: number | null; stories: number;
        follows: number; comments: number; dms: number;
        newPermits: number; permitsTotal: number | null; dmPermits: number;
        feedback: number; thanksLike: number; thanksReply: number;
        followers: number | null; views7d: number | null; followersDate: string | null;
    };
    runs: RunRow[];
    empty: boolean;
}

const KINDS: ActKind[] = ["게시", "스토리", "팔로우", "댓글", "DM", "허락요청", "허락", "반응", "답례"];

/** 고른 날의 타일·목록·회차. 타일 숫자는 목록과 맞도록 활동 줄을 센다(소규모·공공 나눔, 누적 허락, 팔로워는 합계 자료) */
export function dayView(date: string, acts: Activity[], daily: DailyRow[], stats: StatRow[], runs: RunRow[]): DayView {
    const lists = Object.fromEntries(KINDS.map(k => [k, [] as Activity[]])) as Record<ActKind, Activity[]>;
    for (const a of acts) if (a.date === date && (KINDS as string[]).includes(a.kind)) lists[a.kind as ActKind].push(a);
    for (const k of KINDS) lists[k].sort((a, b) => (a.at || "").localeCompare(b.at || "") || a.id.localeCompare(b.id));
    const d = daily.find(r => r.date === date);
    const st = [...stats].filter(s => s.date <= date && n(s.followers) != null).sort((a, b) => b.date.localeCompare(a.date))[0];
    const thanks = lists["답례"];
    // 답례는 «좋아요»(결과 좋아요)와 대댓글(결과 저장됨 등)로 나뉜다. 설명에 «댓글 좋아요»가 들어 있어 설명으로는 가르지 않는다
    const thanksReply = thanks.filter(a => !(a.result || "").includes("좋아요")).length;
    const tiles = {
        posts: lists["게시"].length, postsSmall: n(d?.posts_small), postsPublic: n(d?.posts_public), stories: lists["스토리"].length,
        follows: lists["팔로우"].length, comments: lists["댓글"].length, dms: lists["DM"].length,
        newPermits: lists["허락"].length, permitsTotal: n(d?.permits_total),
        // «허락 DM» 칸 «보낸 DM / 허락받은 DM»(2026-12-02 운영자). via 가 없는 옛 자료는 허락 전부를 센다
        dmPermits: lists["허락"].filter(a => a.via !== "댓글").length,
        feedback: lists["반응"].length, thanksLike: thanks.length - thanksReply, thanksReply,
        followers: st ? n(st.followers) : null, views7d: st ? n(st.views_7d) : null, followersDate: st?.date || null,
    };
    const dayRuns = runs.filter(r => r.date === date).sort((a, b) => (a.start || "").localeCompare(b.start || ""));
    return { date, lists, tiles, runs: dayRuns, empty: KINDS.every(k => !lists[k].length) && !dayRuns.length };
}

export type WeekRow = { key: string; label: string; recent: number | null; prev: number | null };

/** 최근 7일(today 포함) vs 그 전 7일. 팔로워 증가는 7일 전 끝 숫자와 견준다 */
export function weekCompare(today: string, acts: Activity[], stats: StatRow[]): WeekRow[] {
    const r0 = addDay(today, -6), p0 = addDay(today, -13), p1 = addDay(today, -7);
    const inR = (d: string) => d >= r0 && d <= today, inP = (d: string) => d >= p0 && d <= p1;
    const oldest = acts.reduce((m, a) => (a.date && a.date < m ? a.date : m), today);
    const prevKnown = oldest <= p0;   // 활동 자료가 그 전 7일을 다 덮을 때만 숫자를 낸다
    const count = (kinds: string[]) => {
        let r = 0, p = 0;
        for (const a of acts) if (kinds.includes(a.kind)) { if (inR(a.date)) r++; else if (inP(a.date)) p++; }
        return [r, prevKnown ? p : null] as const;
    };
    const rows: WeekRow[] = ([
        ["posts", "게시", ["게시"]], ["follows", "팔로우", ["팔로우"]], ["comments", "댓글", ["댓글"]],
        ["dms", "허락 DM", ["DM"]], ["permits", "새 허락", ["허락"]], ["feedback", "받은 반응", ["반응"]],
    ] as const).map(([key, label, kinds]) => { const [recent, prev] = count([...kinds]); return { key, label, recent, prev }; });
    const fol = (from: string, to: string) => {
        const s = stats.filter(x => x.date >= from && x.date <= to && n(x.followers) != null).sort((a, b) => a.date.localeCompare(b.date));
        return s.length >= 2 ? (s[s.length - 1].followers as number) - (s[0].followers as number) : null;
    };
    rows.push({ key: "followers", label: "팔로워 증가", recent: fol(addDay(r0, -1), today), prev: fol(addDay(p0, -1), p1) });
    return rows;
}
