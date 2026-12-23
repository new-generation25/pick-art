// 관리자 «SNS 관리 › 쓰레드·유튜브» 보기 화면의 자료 읽기 (2026-12-23 운영자 «피카앱에서 예정된 쓰레드 글을 볼 수 있도록 …»).
// 자료는 PC 가 ops_snapshots 에 올린다(collector/tools/publish_sns_plan.py — Threads 회차가 9~23시 매시간):
//   sns_threads.data = { profile, manage, posts[], drafts[], account, results[] }, sns_youtube.data = { profile, manage, posts[] }
// 어느 키든 없을 수 있어 빈 값으로 읽는다. 예정/지난 것은 날짜·시각을 한국 시각과 견줘 나눈다. 올라갔는지는 posts[].posted(PC 가 확인한 기록, 12/23부터)로만 말한다.

export type ThreadPost = {
    date?: string | null; time?: string | null; tag?: string | null; text?: string | null; body?: string | null;
    more?: string[] | null; use?: string | null; hold?: string | null;
    proposal?: { tag?: string | null; body?: string | null } | null;
    poll?: string[] | null; more_poll?: string[] | null;
    /** 올라간 것을 PC 가 확인한 기록(collector/tools/threads_edit.py posted). 없으면 null */
    posted?: { at?: string | null; url?: string | null } | null;
};
export type ThreadResult = { date?: string; kind?: string; name?: string; views?: number; profile?: number; follows?: number; checked?: string };
export type AccountItem = { label?: string; value?: string; sub?: string };
/** 실제로 올라간 글(게시함). PC 가 Threads 에서 읽어 올린다(12/24~). 숫자 칸은 null 이면 모르는 것 — 0 으로 쓰지 않는다 */
export type ThreadHistory = {
    at?: string | null; url?: string | null; source?: "text" | "insta" | string | null; tag?: string | null; body?: string | null; more?: string[] | null;
    likes?: number | null; replies?: number | null; reposts?: number | null; views?: number | null; profile?: number | null; follows?: number | null; checked?: string | null;
};
export type ThreadsPlan = { profile: string; manage: string; posts: ThreadPost[]; drafts: ThreadPost[]; account: AccountItem[]; results: ThreadResult[]; history: ThreadHistory[] };

export type YoutubePost = { date?: string | null; time?: string | null; status?: string | null; title?: string | null; url?: string | null; seconds?: number | null; note?: string | null; file?: string | null };
export type YoutubePlan = { profile: string; manage: string; posts: YoutubePost[] };

/* eslint-disable @typescript-eslint/no-explicit-any -- 수집기가 올린 JSON 을 모양 검사하며 읽는다 */
const arr = <T,>(v: any): T[] => (Array.isArray(v) ? v.filter(x => x && typeof x === "object") : []);
const str = (v: any) => (typeof v === "string" ? v : "");

export function readThreads(data: any): ThreadsPlan {
    const d = data && typeof data === "object" ? data : {};
    const acc = d.account && typeof d.account === "object" ? d.account : {};
    return { profile: str(d.profile), manage: str(d.manage), posts: arr(d.posts), drafts: arr(d.drafts),
        account: arr(Array.isArray(acc) ? acc : acc.items), results: arr(d.results), history: arr(d.history) };
}

export function readYoutube(data: any): YoutubePlan {
    const d = data && typeof data === "object" ? data : {};
    return { profile: str(d.profile), manage: str(d.manage), posts: arr(d.posts) };
}

/** 한국 시각 «YYYY-MM-DD HH:MM» */
export function kstNow(nowMs = Date.now()): string {
    const d = new Date(nowMs + 9 * 3600 * 1000);
    return d.toISOString().slice(0, 16).replace("T", " ");
}

const at = (p: { date?: string | null; time?: string | null }) => `${p.date || ""} ${(p.time || "").slice(0, 5) || "23:59"}`;

/** 오늘부터의 예정(날짜·시각 순)과 지난 것(최근 것이 앞). 날짜 없는 글은 예정의 맨 뒤 */
export function splitByTime<T extends { date?: string | null; time?: string | null }>(posts: T[], now: string): { upcoming: T[]; past: T[] } {
    const dated = posts.filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p.date || ""));
    const undated = posts.filter(p => !/^\d{4}-\d{2}-\d{2}$/.test(p.date || ""));
    const upcoming = dated.filter(p => at(p) >= now).sort((a, b) => at(a).localeCompare(at(b)));
    const past = dated.filter(p => at(p) < now).sort((a, b) => at(b).localeCompare(at(a)));
    return { upcoming: [...upcoming, ...undated], past };
}

/** «12/25(목) 19:00» */
export function whenLabel(p: { date?: string | null; time?: string | null }): string {
    if (!p.date || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) return "날짜 미정";
    const [y, m, d] = p.date.split("-").map(Number);
    const wd = "일월화수목금토"[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${m}/${d}(${wd})${p.time ? ` ${p.time.slice(0, 5)}` : ""}`;
}

// ── 예약 글 고치기(운영자 2026-12-23 «수동버튼 추가해서 저장하면 수정 반영하도록») ──
// 화면은 insta_now_requests(kind=threads_edit, payload={before,after})에 줄을 적고, PC(now_requests.py → threads_edit.py)가 Threads 예약 글을 고친다.
// 아래 검사는 collector/tools/threads_edit.py check_edit 와 같은 규칙이다(PC 도 한 번 더 검사한다).

export type EditFields = { date: string; time: string; tag: string; body: string; more: string[] };
export const THREADS_LIMIT = 500;   // Threads 한 글 글자 수
export const EDIT_MIN_AHEAD = 5;    // 지금부터 이만큼(분)은 남아 있어야 고친다

/** 글자 수 — PC(파이썬 len)와 같게 코드 포인트로 센다(이모지 하나 = 1) */
export const charCount = (s: string) => [...s].length;

/** PC 의 pick() 과 같은 모양: 시각은 HH:MM, 본문·이어지는 글은 앞뒤 공백 없이 */
export function pickEdit(p: ThreadPost): EditFields {
    return { date: p.date || "", time: (p.time || "").slice(0, 5), tag: p.tag || "",
        body: (p.body || "").trim(), more: (p.more || []).map(m => (m || "").trim()) };
}

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const same = (a: EditFields, b: EditFields) =>
    a.date === b.date && a.time === b.time && a.tag === b.tag && a.body === b.body && a.more.length === b.more.length && a.more.every((m, i) => m === b.more[i]);

/** 저장해도 되는지. 안 되면 이유를 글로 */
export function checkEdit(posts: ThreadPost[], before: EditFields, afterRaw: EditFields, nowMs = Date.now()): { ok: true } | { ok: false; why: string } {
    const no = (why: string) => ({ ok: false as const, why });
    const after = pickEdit(afterRaw);
    if (!DATE.test(after.date) || !TIME.test(after.time)) return no("날짜·시각을 읽을 수 없음");
    const soon = kstNow(nowMs + EDIT_MIN_AHEAD * 60000);
    if (`${before.date} ${before.time}` < soon) return no("지금 예약된 시각이 이미 지났거나 5분 안이라 고칠 수 없음");
    if (`${after.date} ${after.time}` < soon) return no("바꿀 시각이 이미 지났거나 5분 안임");
    if (!after.body || !after.tag || after.more.some(m => !m)) return no("빈 칸이 있음");
    if (after.more.length !== before.more.length) return no("이어지는 글의 수는 여기서 바꿀 수 없음");
    if ([after.body, ...after.more].some(t => charCount(t) > THREADS_LIMIT)) return no(`한 글이 ${THREADS_LIMIT}자를 넘음`);
    const row = posts.find(p => same(pickEdit(p), before));
    if (posts.some(p => p !== row && p.date === after.date && (p.time || "").slice(0, 5) === after.time)) return no("같은 시각에 다른 예약 글이 있음");
    if (same(after, before)) return no("바꾼 내용이 없음");
    return { ok: true };
}

export type EditRequest = {
    id: string; status: string; requested_at?: string | null; done_at?: string | null; result?: string | null;
    payload?: { before?: Partial<EditFields>; after?: Partial<EditFields> } | null;
};

/** 이 글에 해당하는 가장 최근 요청. 반영 전 요청은 before 의 날짜·시각으로, 반영된(done) 요청은 바뀐 after 의 날짜·시각으로 짝짓는다. 취소한 것은 뺀다 */
export function requestFor(reqs: EditRequest[], p: { date?: string | null; time?: string | null }): EditRequest | null {
    const key = `${p.date || ""} ${(p.time || "").slice(0, 5)}`;
    const k = (f?: Partial<EditFields>) => `${f?.date || ""} ${(f?.time || "").slice(0, 5)}`;
    const hit = reqs.filter(r => r.status !== "cancelled" && k(r.status === "done" ? r.payload?.after : r.payload?.before) === key);
    hit.sort((a, b) => (b.requested_at || "").localeCompare(a.requested_at || ""));
    return hit[0] || null;
}

/** 올라갔는지: posted 기록이 있으면 «업로드됨», 예약 시각이 지났는데 기록이 없으면 «확인 전», 아직이면 null */
export function uploadState(p: ThreadPost, now: string): { kind: "posted"; at: string; url: string } | { kind: "unconfirmed" } | null {
    if (p.posted && (p.posted.at || p.posted.url)) return { kind: "posted", at: p.posted.at || "", url: p.posted.url || "" };
    if (/^\d{4}-\d{2}-\d{2}$/.test(p.date || "") && p.time && `${p.date} ${p.time.slice(0, 5)}` <= now) return { kind: "unconfirmed" };
    return null;
}

/** «Threads 12/25 19:00» — 요청 줄 제목 */
export function editTitle(f: { date: string; time: string }): string {
    const [, m, d] = f.date.split("-").map(Number);
    return `Threads ${m}/${d} ${f.time}`;
}

// ── 탭(운영자 2026-12-24 «인스타그램 처럼 올라갈것 게시함 등 탭으로 구분해야지. 지난 자료도 넣고») ──

/** «올라갈 것»: 예약 시각이 지났는데 올라간 기록이 없는 글(맨 위, 오래된 것부터) + 아직 시각이 안 온 글(가까운 것부터). 올라간 글은 뺀다 */
export function toPost(posts: ThreadPost[], now: string): ThreadPost[] {
    const { upcoming, past } = splitByTime(posts, now);
    const unconfirmed = past.filter(p => uploadState(p, now)?.kind === "unconfirmed").reverse();
    return [...unconfirmed, ...upcoming];
}

/** 게시함 자료: history 가 있으면 그것, 없으면 posts 중 올라간 기록(posted)이 있는 글 */
export function postedItems(plan: Pick<ThreadsPlan, "history" | "posts">): ThreadHistory[] {
    if (plan.history.length) return plan.history;
    return plan.posts.filter(p => p.posted && (p.posted.at || p.posted.url)).map(p => ({
        at: p.posted?.at || `${p.date || ""} ${(p.time || "").slice(0, 5)}`, url: p.posted?.url || null, source: "text", tag: p.tag || null,
        body: p.body || p.text || "", more: p.more || [],
    }));
}

export type HistoryFilter = "" | "text" | "insta";

/** 최근 날부터 날짜별로 묶고, 같은 날은 늦은 시각부터 */
export function groupByDay(items: ThreadHistory[], filter: HistoryFilter = ""): { date: string; items: ThreadHistory[] }[] {
    const keep = items.filter(h => !filter || (filter === "insta" ? h.source === "insta" : h.source !== "insta"));
    const sorted = [...keep].sort((a, b) => (b.at || "").localeCompare(a.at || ""));
    const out: { date: string; items: ThreadHistory[] }[] = [];
    for (const h of sorted) {
        const date = (h.at || "").slice(0, 10) || "날짜 모름";
        const last = out[out.length - 1];
        if (last && last.date === date) last.items.push(h); else out.push({ date, items: [h] });
    }
    return out;
}

/** 반응 숫자 중 아는 것만 [이름, 값] */
export function reactions(h: ThreadHistory): [string, number][] {
    const pairs: [string, number | null | undefined][] = [["조회", h.views], ["좋아요", h.likes], ["답글", h.replies], ["프로필 방문", h.profile], ["팔로우", h.follows]];
    return pairs.filter((x): x is [string, number] => typeof x[1] === "number");
}

// ── 탭 모양 개선(운영자 2026-12-24 «쓰레드탭 ui도 조금더 개선해», 시안 docs/insta/쓰레드탭_시안.html) ──

/** «YYYY-MM-DD» 에 n일 더하기 */
export function addDays(date: string, n: number): string {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 오늘과 며칠 차이(오늘 0, 내일 1, 어제 -1) */
export function dayDiff(date: string, today: string): number {
    const t = (x: string) => { const [y, m, d] = x.split("-").map(Number); return Date.UTC(y, m - 1, d); };
    return Math.round((t(date) - t(today)) / 86400000);
}

export type NextItem = { kind: "post"; p: ThreadPost } | { kind: "gap"; date: string; hasDraft: boolean };

/** «올라갈 것» 목록에 글이 없는 날을 끼운다: 첫 예정일부터 마지막 예정일 뒤 2일까지. 시각 지난 글(맨 위)과 날짜 없는 글(맨 뒤)에는 끼우지 않는다 */
export function withGaps(next: ThreadPost[], drafts: ThreadPost[], today: string, after = 2): NextItem[] {
    const isDay = (p: ThreadPost) => /^\d{4}-\d{2}-\d{2}$/.test(p.date || "");
    const draftDays = new Set(drafts.filter(isDay).map(p => p.date as string));
    const gap = (date: string): NextItem => ({ kind: "gap", date, hasDraft: draftDays.has(date) });
    const out: NextItem[] = [];
    let d = "";
    for (const p of next) {
        if (!isDay(p) || (p.date as string) < today) { out.push({ kind: "post", p }); continue; }
        if (!d) d = p.date as string;
        while (d < (p.date as string)) { out.push(gap(d)); d = addDays(d, 1); }
        out.push({ kind: "post", p });
        d = addDays(p.date as string, 1);
    }
    if (d) {
        const firstUndated = out.findIndex(x => x.kind === "post" && !isDay(x.p));
        const tail = Array.from({ length: after }, (_, i) => gap(addDays(d, i)));
        if (firstUndated < 0) out.push(...tail); else out.splice(firstUndated, 0, ...tail);
    }
    return out;
}

export type HistorySort = "new" | "replies" | "likes";

/** 거르고 정렬: 최근은 시각 늦은 것부터, 답글·좋아요는 많은 것부터(모르는 값은 맨 뒤, 같으면 최근 것부터) */
export function sortHistory(items: ThreadHistory[], filter: HistoryFilter, sort: HistorySort): ThreadHistory[] {
    const keep = items.filter(h => !filter || (filter === "insta" ? h.source === "insta" : h.source !== "insta"));
    const byAt = (a: ThreadHistory, b: ThreadHistory) => (b.at || "").localeCompare(a.at || "");
    if (sort === "new") return [...keep].sort(byAt);
    return [...keep].sort((a, b) => ((b[sort] ?? -1) - (a[sort] ?? -1)) || byAt(a, b));
}

/** 거르기 단추의 건수 */
export function sourceCounts(items: ThreadHistory[]): Record<HistoryFilter, number> {
    const insta = items.filter(h => h.source === "insta").length;
    return { "": items.length, text: items.length - insta, insta };
}

/** 접힌 본문: 빈 줄을 뺀다 */
export const foldBody = (s: string) => s.split("\n").filter(x => x.trim()).join("\n");
