// 관리자 «SNS 관리 › 쓰레드·유튜브» 보기 화면의 자료 읽기 (2026-12-23 운영자 «피카앱에서 예정된 쓰레드 글을 볼 수 있도록 …»).
// 자료는 PC 가 ops_snapshots 에 올린다(collector/tools/publish_sns_plan.py — Threads 회차가 9~23시 매시간):
//   sns_threads.data = { profile, manage, posts[], drafts[], account, results[] }, sns_youtube.data = { profile, manage, posts[] }
// 어느 키든 없을 수 있어 빈 값으로 읽는다. 글이 실제로 올라갔는지는 이 자료에 없다 — 예정/지난 것은 날짜·시각을 한국 시각과 견줘 나눈다.

export type ThreadPost = {
    date?: string | null; time?: string | null; tag?: string | null; text?: string | null; body?: string | null;
    more?: string[] | null; use?: string | null; hold?: string | null;
    proposal?: { tag?: string | null; body?: string | null } | null;
    poll?: string[] | null; more_poll?: string[] | null;
};
export type ThreadResult = { date?: string; kind?: string; name?: string; views?: number; profile?: number; follows?: number; checked?: string };
export type AccountItem = { label?: string; value?: string; sub?: string };
export type ThreadsPlan = { profile: string; manage: string; posts: ThreadPost[]; drafts: ThreadPost[]; account: AccountItem[]; results: ThreadResult[] };

export type YoutubePost = { date?: string | null; time?: string | null; status?: string | null; title?: string | null; url?: string | null; seconds?: number | null; note?: string | null; file?: string | null };
export type YoutubePlan = { profile: string; manage: string; posts: YoutubePost[] };

/* eslint-disable @typescript-eslint/no-explicit-any -- 수집기가 올린 JSON 을 모양 검사하며 읽는다 */
const arr = <T,>(v: any): T[] => (Array.isArray(v) ? v.filter(x => x && typeof x === "object") : []);
const str = (v: any) => (typeof v === "string" ? v : "");

export function readThreads(data: any): ThreadsPlan {
    const d = data && typeof data === "object" ? data : {};
    const acc = d.account && typeof d.account === "object" ? d.account : {};
    return { profile: str(d.profile), manage: str(d.manage), posts: arr(d.posts), drafts: arr(d.drafts),
        account: arr(Array.isArray(acc) ? acc : acc.items), results: arr(d.results) };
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
