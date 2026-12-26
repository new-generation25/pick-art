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
// 화면은 insta_now_requests(kind=threads_edit)에 줄을 적고, PC(now_requests.py → threads_edit.py)가 Threads 예약 글을 고친다.
// 아래 검사는 collector/tools/threads_edit.py check_edit 와 같은 규칙이다(PC 도 한 번 더 검사한다).

// 12/24 운영자 «앱에서 순서나 내용을 수정할 수 있도록 해»: payload 가 셋이다.
//   {before, after}                       예약 글 하나
//   {changes: [{before, after}, …]}       예약 글 순서 바꾸기(이웃한 두 글의 날짜·시각을 맞바꿈)
//   {target: "drafts", changes: […]}      초안. Threads 에 아직 없는 글이라 PC 가 Claude 없이 요청 순서대로 원본에 적는다
//   {target: "reserve", draft: {…}}       초안 «예약 등록하기»(12/24 운영자 «단추도 더해»). PC 가 Threads 에 예약을 하나 만들고 초안을 예약 글 목록으로 옮긴다
//   {target: "drafts", add: {…}}          새 글을 초안에 더한다(12/26 운영자 «추가도 할 수 있고»). «저장하고 예약 등록»은 이 줄과 reserve 줄을 한 번에 넣는다

export type EditFields = { date: string; time: string; tag: string; body: string; more: string[] };
/** 초안은 투표까지 고친다. 날짜가 없는 초안은 원본 값(null) 그대로 보내야 PC 가 짝을 찾는다 */
export type DraftFields = Omit<EditFields, "date"> & { date: string | null; poll: string[]; more_poll: string[] };
type Fields = EditFields | DraftFields;
export type Change<F extends Fields = Fields> = { before: F; after: F };
export const THREADS_LIMIT = 500;   // Threads 한 글 글자 수
export const POLL_LIMIT = 25;       // 투표 항목 하나 글자 수
export const POLL_MAX = 4;          // 투표 항목 수(2~4)
export const EDIT_MIN_AHEAD = 5;    // PC 가 처리할 때 이만큼(분)은 남아 있어야 고친다
export const SCREEN_AHEAD = 20;     // 화면은 이만큼 남은 글만 받는다. PC 가 10분마다 보고 그때 위 5분을 다시 재므로, 5분만 남기면 «저장했습니다» 뒤에 거절된다

export const RESERVE_AHEAD = 20;    // PC 가 예약을 새로 만드는 데 남아 있어야 하는 분(threads_edit.py RESERVE_AHEAD)
export const RESERVE_SCREEN_AHEAD = 30;   // 화면은 PC 가 10분마다 보는 것까지 더해 이만큼 남은 초안만 받는다

/** 글자 수 — PC(파이썬 len)와 같게 코드 포인트로 센다(이모지 하나 = 1) */
export const charCount = (s: string) => [...s].length;

type Raw = { [K in keyof DraftFields]?: DraftFields[K] | null };
const trims = (v?: string[] | null) => (v || []).map(m => (m || "").trim());

/** PC 의 pick() 과 같은 모양: 시각은 HH:MM, 본문·이어지는 글은 앞뒤 공백 없이 */
export function pickEdit(p: Raw): EditFields {
    return { date: p.date || "", time: (p.time || "").slice(0, 5), tag: p.tag || "", body: (p.body || "").trim(), more: trims(p.more) };
}
/** PC 의 pick_draft() 와 같은 모양 */
export function pickDraft(p: Raw): DraftFields {
    return { ...pickEdit(p), date: p.date ?? null, poll: trims(p.poll), more_poll: trims(p.more_poll) };
}

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const KEYS = ["date", "time", "tag", "body", "more", "poll", "more_poll"] as const;
const same = (a: Raw, b: Raw) => KEYS.every(k => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));
const slot = (f: { date?: string | null; time?: string | null }) => `${f.date || ""} ${(f.time || "").slice(0, 5)}`;

type CheckOptions = { draft?: boolean; /** 초안일 때: 시각이 겹치면 안 되는 예약 글 */ others?: ThreadPost[]; nowMs?: number; /** 남아 있어야 하는 분. 화면은 SCREEN_AHEAD */ ahead?: number };
type Checked = { ok: true } | { ok: false; why: string };

/** 저장해도 되는지. 안 되면 이유를 글로. PC 의 check_edit 와 같은 규칙·같은 순서 */
export function checkChanges(rows: ThreadPost[], changes: { before: Raw; after: Raw }[], { draft = false, others = [], nowMs = Date.now(), ahead = EDIT_MIN_AHEAD }: CheckOptions = {}): Checked {
    const no = (why: string): Checked => ({ ok: false, why });
    const pick: (p: Raw) => Raw & { body: string; tag: string; more: string[] } = draft ? pickDraft : pickEdit;
    const pairs = changes.map(c => ({ before: pick(c.before), after: pick(c.after) }));
    if (!pairs.length || pairs.some(c => !DATE.test(c.after.date || "") || !TIME.test(c.after.time || ""))) return no("날짜·시각을 읽을 수 없음");
    const have = rows.map(pick), used = new Set<number>();
    const soon = kstNow(nowMs + ahead * 60000);
    for (const { before, after } of pairs) {
        const i = have.findIndex((h, n) => !used.has(n) && same(h, before));
        if (i < 0) return no(`화면을 연 뒤 이 ${draft ? "초안이" : "예약 글이"} 바뀌었음 — 적은 글을 복사해 두고 닫은 뒤 다시 고쳐야 함`);
        used.add(i);
        if (!draft && slot(before) < soon) return no(`지금 예약된 시각이 이미 지났거나 ${ahead}분 안이라 고칠 수 없음`);
        if (slot(after) < soon) return no(`바꿀 시각이 이미 지났거나 ${ahead}분 안임`);
        const polls = draft ? [after.poll || [], after.more_poll || []] : [];
        if (!after.body || !after.tag || [after.more, ...polls].some(x => x.some(m => !m))) return no("빈 칸이 있음");
        if (!draft && after.more.length !== before.more.length) return no("이어지는 글의 수는 여기서 바꿀 수 없음");
        if (polls.some(x => x.length === 1 || x.length > POLL_MAX || x.some(m => charCount(m) > POLL_LIMIT))) return no(`투표 항목은 2~${POLL_MAX}개, 하나에 ${POLL_LIMIT}자까지`);
        if (after.more_poll?.length && !after.more.length) return no("이어지는 글의 투표만 남아 있음");
        if ([after.body, ...after.more].some(t => charCount(t) > THREADS_LIMIT)) return no(`한 글이 ${THREADS_LIMIT}자를 넘음`);
    }
    const taken = new Set([...have.filter((_, i) => !used.has(i)), ...others].map(slot));
    for (const { after } of pairs) {
        if (taken.has(slot(after))) return no(draft ? "같은 시각에 다른 글이 있음" : "같은 시각에 다른 예약 글이 있음");
        taken.add(slot(after));
    }
    return pairs.every(c => same(c.before, c.after)) ? no("바꾼 내용이 없음") : { ok: true };
}

/** 이 초안을 Threads 에 예약 등록해도 되는지. PC 의 check_reserve 와 같은 규칙·같은 순서. taken: 예약 글이 차지한 날짜·시각 */
export function checkReserve(drafts: ThreadPost[], draft: Raw, { taken = [], nowMs = Date.now(), ahead = RESERVE_AHEAD }: { taken?: Raw[]; nowMs?: number; ahead?: number } = {}): Checked {
    const no = (why: string): Checked => ({ ok: false, why });
    const d = pickDraft(draft), polls = [d.poll, d.more_poll];
    if (!DATE.test(d.date || "") || !TIME.test(d.time)) return no("날짜·시각이 없음");
    if (!drafts.some(x => same(pickDraft(x), d))) return no("화면을 연 뒤 이 초안이 바뀌었음 — 지금 글을 보고 다시 눌러야 함");
    if (slot(d) < kstNow(nowMs + ahead * 60000)) return no(`올릴 시각이 이미 지났거나 ${ahead}분 안임 — 날짜·시각을 먼저 고쳐야 함`);
    if (!d.body || !d.tag || [d.more, ...polls].some(x => x.some(m => !m))) return no("태그나 글에 빈 칸이 있음");
    if (polls.some(x => x.length === 1 || x.length > POLL_MAX || x.some(m => charCount(m) > POLL_LIMIT))) return no(`투표 항목은 2~${POLL_MAX}개, 하나에 ${POLL_LIMIT}자까지`);
    if (d.more_poll.length && !d.more.length) return no("이어지는 글의 투표만 남아 있음");
    if ([d.body, ...d.more].some(t => charCount(t) > THREADS_LIMIT)) return no(`한 글이 ${THREADS_LIMIT}자를 넘음`);
    return taken.some(x => slot(x) === slot(d)) ? no("같은 시각에 다른 예약 글이 있음") : { ok: true };
}

/** 새 글을 더해도 되는지. taken: 초안과 예약 글이 차지한 날짜·시각. ahead: 초안으로만 둘 때는 SCREEN_AHEAD, 바로 예약할 때는 RESERVE_SCREEN_AHEAD */
export function checkAdd(d: Raw, taken: Raw[], { nowMs = Date.now(), ahead = SCREEN_AHEAD }: { nowMs?: number; ahead?: number } = {}): Checked {
    const c = checkReserve([d as ThreadPost], d, { nowMs, ahead });
    return c.ok && taken.some(x => slot(x) === slot(d)) ? { ok: false, why: "같은 시각에 다른 글이 있음" } : c;
}

/** 새 글을 놓을 첫 자리: from 부터 글이 하나도 없는 날의 time. 그날 남은 시간이 모자라면 다음 날 */
export function freeDay(taken: Raw[], from: string, time = "19:00", nowMs = Date.now()): string {
    const days = new Set(taken.map(x => x.date)), soon = kstNow(nowMs + RESERVE_SCREEN_AHEAD * 60000);
    let d = from;
    while (days.has(d) || `${d} ${time}` < soon) d = addDays(d, 1);
    return d;
}

/** 쓴 적 있는 태그를 많이 쓴 순서로. Threads 에 있는 글자와 똑같아야 하므로 고를 수 있게 보인다 */
export function usedTags(plan: Pick<ThreadsPlan, "posts" | "drafts" | "history">): string[] {
    const n = new Map<string, number>();
    for (const p of [...plan.posts, ...plan.drafts, ...plan.history]) if (p.tag) n.set(p.tag, (n.get(p.tag) || 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}

/** 예약 글 하나를 저장해도 되는지 */
export const checkEdit = (posts: ThreadPost[], before: EditFields, after: EditFields, nowMs = Date.now()) => checkChanges(posts, [{ before, after }], { nowMs });

/** 순서 바꾸기: 두 글의 날짜·시각만 맞바꾼다 */
export function swapChanges(a: ThreadPost, b: ThreadPost, draft: true): Change<DraftFields>[];
export function swapChanges(a: ThreadPost, b: ThreadPost, draft?: false): Change<EditFields>[];
export function swapChanges(a: ThreadPost, b: ThreadPost, draft = false): Change[] {
    const [x, y] = draft ? [pickDraft(a), pickDraft(b)] : [pickEdit(a), pickEdit(b)];
    return [{ before: x, after: { ...x, date: y.date, time: y.time } as Fields }, { before: y, after: { ...y, date: x.date, time: x.time } as Fields }];
}

export type EditRequest = {
    id: string; status: string; requested_at?: string | null; started_at?: string | null; done_at?: string | null; result?: string | null;
    payload?: { target?: string; draft?: Raw | null; add?: Raw | null; before?: Raw | null; after?: Raw | null; changes?: { before?: Raw | null; after?: Raw | null }[] | null } | null;
};
/** 초안 «예약 등록하기» 요청이면 그 초안 */
export const reserveOf = (r: EditRequest): DraftFields | null => (r.payload?.target === "reserve" ? pickDraft(r.payload.draft || {}) : null);
/** 새 글을 더하는 요청이면 그 글 */
export const addOf = (r: EditRequest): DraftFields | null => (r.payload?.target === "drafts" && r.payload.add ? pickDraft(r.payload.add) : null);
/** 초안 쪽 요청(고치기·더하기·예약 등록). 예약 글과는 짝짓지 않는다 */
const isDraftRequest = (r: EditRequest) => r.payload?.target === "drafts" || r.payload?.target === "reserve";
const isActive = (r: EditRequest) => r.status === "pending" || r.status === "running";
/** 요청에 든 변화들({before, after} 하나짜리도 목록으로) */
export function changesOf(r: EditRequest): { before: Raw; after: Raw }[] {
    const p = r.payload;
    const list = Array.isArray(p?.changes) ? p.changes : p?.before || p?.after ? [p] : [];
    return list.filter(c => c && typeof c === "object").map(c => ({ before: c.before || {}, after: c.after || {} }));
}
const isRecent = (r: EditRequest, nowMs: number) => nowMs - (Date.parse(r.done_at || r.requested_at || "") || 0) < 86400000;
const newest = (a: EditRequest, b: EditRequest) => (Date.parse(b.requested_at || "") || 0) - (Date.parse(a.requested_at || "") || 0);

/** 이 예약 글에 해당하는 가장 최근 요청. 반영 전 요청은 before 의 날짜·시각으로, 반영된(done) 요청은 바뀐 after 의 날짜·시각으로 짝짓는다. 취소한 것과 초안 요청은 뺀다 */
export function requestFor(reqs: EditRequest[], p: { date?: string | null; time?: string | null }): EditRequest | null {
    const hit = reqs.filter(r => r.status !== "cancelled" && !isDraftRequest(r) && changesOf(r).some(c => slot(r.status === "done" ? c.after : c.before) === slot(p)));
    return hit.sort(newest)[0] || null;
}
/** 실패했는데 «올라갈 것» 어느 줄에도 붙지 않는 최근(하루) 예약 글 요청 — 그 사이 글이 올라갔거나 바뀐 때 */
export const lostEdits = (reqs: EditRequest[], shown: ThreadPost[], nowMs = Date.now()): EditRequest[] => reqs
    .filter(r => r.status === "failed" && !isDraftRequest(r) && isRecent(r, nowMs) && !shown.some(p => requestFor(reqs, p)?.id === r.id))
    // 뒤에 같은 글을 다시 고쳐 끝냈으면 알리지 않는다
    .filter(r => !reqs.some(x => x.status !== "failed" && x.status !== "cancelled" && newest(x, r) < 0 && changesOf(x).some(c => changesOf(r).some(d => slot(c.before) === slot(d.before))))).sort(newest);
/** 반영을 기다리는 요청이 있는 예약 글인지(순서 바꾸기는 두 글 모두) */
export const isLocked = (reqs: EditRequest[], p: ThreadPost) => reqs.some(r => isActive(r) && !isDraftRequest(r) && changesOf(r).some(c => slot(c.before) === slot(p)));

/** PC 가 시작하기 전이라 날짜·시각을 아직 다시 정할 수 있는 요청: 예약 글 하나 고치기(순서 바꾸기는 두 글이라 뺀다) */
export const retimable = (reqs: EditRequest[], p: ThreadPost): EditRequest | null => {
    const mine = reqs.filter(r => isActive(r) && !isDraftRequest(r) && changesOf(r).some(c => slot(c.before) === slot(p)));
    return mine.length === 1 && mine[0].status === "pending" && changesOf(mine[0]).length === 1 ? mine[0] : null;
};

/** 투표·태그까지는 보지 않고, 날짜·시각과 글이 같으면 같은 초안. 날짜·시각만 보면 순서를 바꾼 뒤의 실패가 그 자리에 온 다른 초안에 붙는다 */
const sameDraft = (a: Raw, b: Raw) => { const x = pickDraft(a), y = pickDraft(b); return slot(x) === slot(y) && x.body === y.body && JSON.stringify(x.more) === JSON.stringify(y.more); };
/** Threads 에 예약 등록 중인 초안인지: 기다리거나 처리 중, 또는 끝났는데 아직 옛 자료라 초안에 남아 보이는 때. PC 도 이 동안 고친 것은 거절한다 */
export const isReserving = (reqs: EditRequest[], p: Raw, updatedAt: string | null) => reqs.some(r => {
    const d = reserveOf(r);
    return !!d && (isActive(r) || (r.status === "done" && (Date.parse(r.done_at || "") || 0) > (Date.parse(updatedAt || "") || 0))) && sameDraft(d, p);
});
/** 예약 등록을 기다리는 초안들이 차지할 날짜·시각. 이미 예약 글(posts)로 옮겨진 것은 뺀다 — PC 는 자료를 먼저 올리고 done 을 적는다 */
export const reservingSlots = (reqs: EditRequest[], posts: ThreadPost[] = []): DraftFields[] => reqs.flatMap(r => {
    const d = isActive(r) ? reserveOf(r) : null;
    return d && !posts.some(p => sameDraft(p, d)) ? [d] : [];
});
/** 반영을 기다리는 예약 글 고치기가 차지할 날짜·시각 */
export const movingSlots = (reqs: EditRequest[]): Raw[] => reqs.flatMap(r => (isActive(r) && !isDraftRequest(r) ? changesOf(r).map(c => c.after) : []));

// ── 초안: 저장한 내용을 PC 가 원본에 적기 전에도 화면에 보이고, 이어서 또 고칠 수 있게 덮어 보인다 ──

export type DraftRow = { p: ThreadPost; /** 날짜·시각을 뺀 내용으로 만든 열쇠(순서를 바꿔도 같은 줄) */ key: string; req: EditRequest | null };
export type DraftView = {
    rows: DraftRow[];
    /** 어느 초안에도 붙지 않는 최근(하루) 실패 — 초안이 그 사이 없어졌거나 크게 바뀐 때 */
    lost: EditRequest[];
    /** 기다리거나 처리 중인데 어느 초안에도 붙지 않는 예약 등록 — 앞의 고치기가 거절돼 글이 되돌아간 때. 취소할 곳이 있어야 한다 */
    stray: EditRequest[];
};

/** 줄의 열쇠: 날짜·시각을 뺀 내용. n: 같은 내용의 몇 번째 */
export const draftKey = (f: { body: string; more: string[] }, n = 1) => `${n}${JSON.stringify([f.body, f.more])}`;

/** 자료에 아직 없는 요청을 요청 순서대로 덮는다. PC 는 시작 → 적기 → 자료 올리기 → done 순서라, 자료가 나온 뒤 시작한 done 만 아직 들어 있지 않다(자료를 다시 올리지 못한 때) */
function overlay(drafts: ThreadPost[], reqs: EditRequest[], posts: ThreadPost[], updatedAt: string | null) {
    const base = Date.parse(updatedAt || "") || 0;
    const list = drafts.map(p => ({ p, ids: [] as string[] })), applied: string[] = [];
    const todo = reqs.filter(r => isDraftRequest(r) && (isActive(r) || (r.status === "done" && (Date.parse(r.started_at || r.done_at || "") || 0) > base))).sort((a, b) => newest(b, a));
    for (const r of todo) {
        const cs = changesOf(r), add = addOf(r);
        if (add) {
            // 시각이 지났는지는 보지 않는다(PC 도 초안을 더할 때는 보지 않는다)
            if (!checkAdd(add, [...list.map(x => x.p), ...posts], { nowMs: 0, ahead: 0 }).ok) continue;
            list.push({ p: add, ids: [r.id] }); applied.push(r.id);
            continue;
        }
        // 먼저 예약 등록을 맡긴 초안을 뒤에(다른 기기에서) 고친 것은 PC 가 거절한다
        if (isActive(r) && reqs.some(x => { const d = isActive(x) ? reserveOf(x) : null; return !!d && newest(r, x) < 0 && cs.some(c => same(pickDraft(c.before), d)); })) continue;
        // 시각이 지났는지는 PC 가 본다. 여기서는 짝이 있고 시각이 겹치지 않는지만
        if (!checkChanges(list.map(x => x.p), cs, { draft: true, others: posts, nowMs: 0 }).ok) continue;
        const used = new Set<number>();
        const at = cs.map(c => { const i = list.findIndex((x, n) => !used.has(n) && same(pickDraft(x.p), pickDraft(c.before))); used.add(i); return i; });
        cs.forEach((c, n) => { list[at[n]] = { p: { ...list[at[n]].p, ...pickDraft(c.after) }, ids: [...list[at[n]].ids, r.id] }; });
        applied.push(r.id);
    }
    return { list, applied };
}

export function draftView(drafts: ThreadPost[], reqs: EditRequest[], posts: ThreadPost[], updatedAt: string | null, nowMs = Date.now()): DraftView {
    const { list, applied } = overlay(drafts, reqs, posts, updatedAt);
    const sorted = splitByTime(list.map(x => ({ ...x, date: x.p.date, time: x.p.time })), "0000-00-00 00:00").upcoming;
    const mine = reqs.filter(r => isDraftRequest(r) && r.status !== "cancelled").sort(newest);
    /** 요청이 바탕으로 삼은 초안들 */
    const from = (r: EditRequest): Raw[] => { const d = reserveOf(r) || addOf(r); return d ? [d] : changesOf(r).map(c => c.before); };
    /** 거절된 새 글이나 예약을 시각만 바꿔 다시 맡긴 것인지 */
    const again = (r: EditRequest, x: EditRequest) => { const a = addOf(r) || reserveOf(r), b = addOf(x) || reserveOf(x); return !!a && !!b && a.body === b.body; };
    const touches = (r: EditRequest, x: { p: ThreadPost; ids: string[] }) => (applied.includes(r.id) ? x.ids.includes(r.id)
        : addOf(r) ? r.status === "done" && sameDraft(addOf(r) as Raw, x.p)
        : reserveOf(r) ? (r.status === "done" ? isReserving([r], x.p, updatedAt) : from(r).some(b => sameDraft(b, x.p)))
            : r.status === "done" ? changesOf(r).some(c => same(pickDraft(c.after), pickDraft(x.p)))
                : from(r).some(b => sameDraft(b, x.p)));
    const seen = new Map<string, number>();
    const rows = sorted.map(x => {
        const f = pickDraft(x.p), k = draftKey(f), n = (seen.get(k) || 0) + 1;
        seen.set(k, n);
        // 등록 중이면 그 요청을 먼저 보인다. 뒤에 온 고치기가 상태와 «요청 취소»를 가리지 않게
        return { p: x.p, key: draftKey(f, n), req: mine.find(r => isReserving([r], x.p, updatedAt)) || mine.find(r => touches(r, x)) || null };
    });
    const lost = mine.filter(r => r.status === "failed" && isRecent(r, nowMs) && !sorted.some(x => touches(r, x))
        // 같은 초안이 이미 예약됐으면 예약 실패는 알리지 않는다(두 기기에서 누른 때, 예약은 됐는데 뒤처리만 실패한 때)
        && !(reserveOf(r) && (posts.some(p => sameDraft(p, reserveOf(r) as Raw)) || mine.some(x => x.status === "done" && reserveOf(x) && sameDraft(reserveOf(x) as Raw, reserveOf(r) as Raw))))
        // 뒤에 같은 초안을 다시 고치거나 예약했으면 알리지 않는다. 다만 새로 적은 글이 있는 고치기의 실패는, 뒤에 글을 다시 고친 때만 그친다(순서 바꾸기·예약에는 그 글이 들어 있지 않다)
        && !mine.some(x => x.status !== "failed" && newest(x, r) < 0 && (changesOf(r).length !== 1 || changesOf(x).length === 1) && (again(r, x) || (!addOf(r) && from(x).some(a => from(r).some(b => sameDraft(a, b)))))));
    const stray = mine.filter(r => { const d = isActive(r) ? reserveOf(r) : null; return !!d && !sorted.some(x => sameDraft(d, x.p)) && !posts.some(p => sameDraft(p, d)); });
    return { rows, lost, stray };
}

/** 이 요청을 취소하면 저장되거나 예약되지 못할 뒤 요청의 수. 뒤에 이어서 고치거나 예약한 것이 있으면 앞 것만 뺄 수 없다 */
export function dependents(drafts: ThreadPost[], reqs: EditRequest[], posts: ThreadPost[], updatedAt: string | null, id: string): number {
    const kept = overlay(drafts, reqs.filter(r => r.id !== id), posts, updatedAt), all = overlay(drafts, reqs, posts, updatedAt);
    const has = (o: typeof all, d: Raw) => o.list.some(x => same(pickDraft(x.p), d));
    return all.applied.filter(x => x !== id && !kept.applied.includes(x)).length
        + reqs.filter(r => r.id !== id && isActive(r)).filter(r => { const d = reserveOf(r); return !!d && has(all, d) && !has(kept, d); }).length;
}

/** 올라갔는지: posted 기록이 있으면 «업로드됨», 예약 시각이 지났는데 기록이 없으면 «확인 전», 아직이면 null */
export function uploadState(p: ThreadPost, now: string): { kind: "posted"; at: string; url: string } | { kind: "unconfirmed" } | null {
    if (p.posted && (p.posted.at || p.posted.url)) return { kind: "posted", at: p.posted.at || "", url: p.posted.url || "" };
    if (/^\d{4}-\d{2}-\d{2}$/.test(p.date || "") && p.time && `${p.date} ${p.time.slice(0, 5)}` <= now) return { kind: "unconfirmed" };
    return null;
}

/** 요청 줄 제목: «Threads 12/25 19:00», «Threads 초안 1/2 20:00», «Threads 순서 12/25 19:00 ↔ 12/26 19:00» */
export function editTitle(f: { date: string | null; time: string }): string {
    if (!DATE.test(f.date || "")) return "Threads 날짜 미정";
    const [, m, d] = (f.date as string).split("-").map(Number);
    return `Threads ${m}/${d} ${f.time}`;
}
export const reserveTitle = (f: { date: string | null; time: string }) => editTitle(f).replace("Threads", "Threads 예약");
export const addTitle = (f: { date: string | null; time: string }) => editTitle(f).replace("Threads", "Threads 새 글");
export const draftTitle = (f: { date: string | null; time: string }) => editTitle(f).replace("Threads", "Threads 초안");
export const swapTitle = (a: { date: string | null; time: string }, b: { date: string | null; time: string }, draft = false) =>
    `Threads ${draft ? "초안 " : ""}순서 ${editTitle(a).slice(8)} ↔ ${editTitle(b).slice(8)}`;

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
