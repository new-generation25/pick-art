/**
 * 우표첩 규칙 (specs/035). 순수 함수만 둔다(시험: src/lib/__tests__/stamps.test.mjs). 저장은 lib/stampStore.
 * 우표 = 내가 본 행사 한 번의 기록. 제목·장소·본 날을 복사해 두므로 행사가 숨김·삭제되어도 남는다.
 */

export type Who = "solo" | "together";
export interface Stamp {
    /** 기기에서 만든 번호(uuid). 계정으로 옮겨도 그대로라 두 번 보내도 한 줄이다 */
    id: string;
    /** 직접 적은 것·지워진 행사는 null */
    eventId: string | null;
    title: string;
    venue: string | null;
    /** 본 날 YYYY-MM-DD */
    day: string;
    who: Who | null;
    note: string;
    /** 붙인 때(ms) */
    at: number;
    /** 작은 포스터 주소 사본. 지금 공개 중인 행사일 때만 그린다(pictureOf) */
    thumb: string | null;
    /** 장소 새 소식 받기에 쓰는 장소 번호 */
    venueId: string | null;
    /** 행사 기간. 본 날을 고칠 때 이 안에서만 고른다. 모르면 날은 고치지 못한다 */
    start: string | null;
    end: string | null;
    /** 기기 우표에만: 로그인한 채 붙였으면 그 회원 번호. 같은 브라우저를 쓰는 다른 회원에게 보이거나 옮겨지지 않게(visibleTo) */
    by?: string | null;
}
/** 우표를 붙일 수 있는 행사(행사 화면·찾기 결과) */
export interface StampEvent {
    id: string; title: string; venue: string | null; category?: string | null;
    start: string | null; end: string | null; thumb: string | null; venueId: string | null;
}

export const WHO_LABEL: Record<Who, string> = { solo: "혼자", together: "같이" };
export const NOTE_MAX = 80;
export const TITLE_MAX = 200;
/** 로그인 전에 붙일 수 있는 장 수(시행일부터) */
export const FREE_STAMPS = 3;
/** 날짜를 단추로 보이는 최대 날 수. 더 길면 달력 */
export const DAY_BUTTONS = 5;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** 진짜 있는 날짜인가(2월 30일은 아님) */
export function isDay(d: unknown): d is string {
    if (typeof d !== "string" || !DAY.test(d)) return false;
    const t = Date.parse(d + "T00:00:00Z");
    return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d;
}

/** 붙일 수 있는 첫날과 마지막 날. 시작 전이거나 날짜를 모르면 null */
export function stampRange(e: { start: string | null; end: string | null }, today: string): { first: string; last: string } | null {
    const first = isDay(e.start) ? e.start : isDay(e.end) ? e.end : null;
    if (!first || first > today) return null;
    const end = isDay(e.end) && e.end >= first ? e.end : first;
    return { first, last: end < today ? end : today };
}

/** 고를 수 있는 날. 다섯 날보다 길면 null(달력) */
export function dayButtons(r: { first: string; last: string }): string[] | null {
    const out: string[] = [];
    for (let t = Date.parse(r.first + "T00:00:00Z"); ; t += 86400000) {
        const d = new Date(t).toISOString().slice(0, 10);
        if (d > r.last) return out;
        if (out.length === DAY_BUTTONS) return null;
        out.push(d);
    }
}

const flat = (s: string | null | undefined) => (s || "").trim().replace(/\s+/g, " ").toLowerCase();
/** 같은 우표인지 가르는 열쇠: 행사면 행사+날, 직접 적은 것은 이름+장소+날 */
export function stampKey(s: Pick<Stamp, "eventId" | "title" | "venue" | "day">): string {
    return s.eventId ? `e|${s.eventId}|${s.day}` : `o|${flat(s.title)}|${flat(s.venue)}|${s.day}`;
}

export const cleanNote = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
export const cleanName = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX);

/** 한 장 더하기. 이미 있으면 목록은 그대로고 있던 우표를 돌려준다 */
export function addStamp(list: Stamp[], s: Stamp): { list: Stamp[]; stamp: Stamp; added: boolean } {
    const had = list.find(x => x.id === s.id || stampKey(x) === stampKey(s));
    return had ? { list, stamp: had, added: false } : { list: [...list, s], stamp: s, added: true };
}

/** 고치기. 고친 결과가 다른 우표와 같아지면 null */
export function editStamp(list: Stamp[], id: string, patch: Partial<Pick<Stamp, "title" | "venue" | "day" | "who" | "note">>): Stamp[] | null {
    const cur = list.find(x => x.id === id);
    if (!cur) return null;
    const next = { ...cur, ...patch };
    if (list.some(x => x.id !== id && stampKey(x) === stampKey(next))) return null;
    return list.map(x => (x.id === id ? next : x));
}

/** 최근에 본 것부터 */
export const byNewest = (a: Stamp, b: Stamp) => b.day.localeCompare(a.day) || b.at - a.at;

/** 우표가 있는 해(최근부터) */
export function stampYears(list: Stamp[]): string[] {
    return [...new Set(list.map(s => s.day.slice(0, 4)))].sort().reverse();
}
/** 처음 보일 해: 올해 우표가 있으면 올해, 없으면 가장 최근 해 */
export function firstYear(list: Stamp[], today: string): string {
    const years = stampYears(list), now = today.slice(0, 4);
    return years.includes(now) ? now : years[0] ?? now;
}

export interface Album { count: number; solo: number; months: { month: number; stamps: Stamp[] }[] }
export function albumOf(list: Stamp[], year: string): Album {
    const mine = list.filter(s => s.day.startsWith(year)).sort(byNewest);
    const months: Album["months"] = [];
    for (const s of mine) {
        const m = Number(s.day.slice(5, 7));
        const last = months[months.length - 1];
        if (last?.month === m) last.stamps.push(s);
        else months.push({ month: m, stamps: [s] });
    }
    return { count: mine.length, solo: mine.filter(s => s.who === "solo").length, months };
}

/* ── 그림 ─────────────────────────────────────────────── */

/** 글자 우표 색(시안). 제목으로 정해 같은 행사는 늘 같은 색 */
export const INK = ["#2E6B4E", "#4F7D8C", "#8A5A2B", "#7A3B32", "#5B6B7A", "#3E4A3A"] as const;
export const inkOf = (title: string) => INK[[...title].reduce((a, c) => a + c.charCodeAt(0), 0) % INK.length];
/** «2026-12-09» → «12.9» */
export const monthDay = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;
/** 장소 이름에서 앞의 «(재)» 와 뒤에 붙은 괄호 설명을 뺀다. 다 없어지면 원래 이름 */
export const shortVenue = (v: string | null) => (v || "").trim().replace(/^\([재사주]\)\s*/, "").replace(/\s*\(.*$/, "").trim() || (v || "").trim();

/** 지금 공개 중인 행사 목록(번호 앞 8자리를 이어 붙인 글) 읽기. 모양이 틀리면 null */
export function parseLive(text: string): Set<string> | null {
    const t = text.trim();
    if (t.length % 8 || !/^[0-9a-f]*$/.test(t)) return null;
    const out = new Set<string>();
    for (let i = 0; i < t.length; i += 8) out.add(t.slice(i, i + 8));
    return out;
}
/** 우표에 그릴 포스터. 공개 중인 것을 확인한 행사만(숨긴 행사·직접 적은 것·확인하지 못한 때는 글자 우표) */
export function pictureOf(s: Stamp, live: Set<string> | null): string | null {
    return s.eventId && s.thumb && live?.has(s.eventId.slice(0, 8)) ? s.thumb : null;
}

/** 올해 한 장에 넘기는 값의 전부. 이름·장소·한 줄·포스터는 넣지 않는다(FR-009) */
export interface YearCard { year: string; count: number; solo: number; together: number; columns: number; cells: { text: string; ink: string }[] }
export const YEAR_CARD_MAX = 35;
export function yearCard(list: Stamp[], year: string): YearCard {
    const mine = list.filter(s => s.day.startsWith(year)).sort((a, b) => a.day.localeCompare(b.day) || a.at - b.at);
    const n = mine.length;
    return {
        year, count: n,
        solo: mine.filter(s => s.who === "solo").length,
        together: mine.filter(s => s.who === "together").length,
        columns: n > 24 ? 7 : n > 15 ? 6 : n > 8 ? 5 : 4,
        // 바탕이 짙은 초록이라 초록 우표는 먹색으로 바꾼다
        cells: mine.slice(-YEAR_CARD_MAX).map(s => ({ text: monthDay(s.day), ink: inkOf(s.title) === INK[0] ? "#1E1A15" : inkOf(s.title) })),
    };
}

/* ── 기기 저장 ─────────────────────────────────────────── */

export const STAMPS_KEY = "pica-stamps-v1";

function readOne(v: unknown): Stamp | null {
    if (!v || typeof v !== "object") return null;
    const o = v as Record<string, unknown>;
    const text = (x: unknown) => (typeof x === "string" && x.trim() ? x : null);
    const id = text(o.id), title = text(o.title);
    if (!id || !title || !isDay(o.day)) return null;
    return {
        id, title: title.slice(0, TITLE_MAX), day: o.day,
        eventId: text(o.eventId), venue: text(o.venue), thumb: text(o.thumb), venueId: text(o.venueId),
        start: isDay(o.start) ? o.start : null, end: isDay(o.end) ? o.end : null,
        who: o.who === "solo" || o.who === "together" ? o.who : null,
        note: typeof o.note === "string" ? o.note.slice(0, NOTE_MAX) : "",
        at: typeof o.at === "number" && Number.isFinite(o.at) ? o.at : 0,
        ...(text(o.by) ? { by: text(o.by) } : {}),
    };
}
/** 기기에 적어 둔 우표. 깨진 줄만 버린다 */
export function readStamps(raw: string | null): Stamp[] {
    if (!raw) return [];
    try {
        const v = JSON.parse(raw);
        return Array.isArray(v) ? v.map(readOne).filter((s): s is Stamp => !!s) : [];
    } catch { return []; }
}

/** 이 사람에게 보일 기기 우표: 로그인 전에 붙인 것과 본인이 붙인 것 */
export const visibleTo = (list: Stamp[], uid: string | null) => list.filter(s => !s.by || s.by === uid);

/** 로그인을 권할 때인가: 시행일부터, 로그인 전, 기기에 세 장이 있을 때(네 번째) */
export const needsLogin = (open: boolean, loggedIn: boolean, count: number) => open && !loggedIn && count >= FREE_STAMPS;

/** «첫 우표», «4번째 우표» */
export const ordinal = (n: number) => (n === 1 ? "첫" : `${n}번째`);
/** 찾기 결과 한 번에 보일 수 */
export const FIND_MAX = 20;
/** 끝난 행사를 앞에, 진행 중인 것은 다섯 줄까지 자리를 남겨 뒤에. more: 다 보이지 못했다 */
export function mixFound<T>(ended: T[], running: T[]): { rows: T[]; more: boolean } {
    const first = ended.slice(0, FIND_MAX - Math.min(running.length, 5));
    const rows = [...first, ...running.slice(0, FIND_MAX - first.length)];
    return { rows, more: rows.length < ended.length + running.length };
}
/** «세 장», «12장» */
export const sheets = (n: number) => (["", "한 장", "두 장", "세 장"][n] ?? `${n}장`);

/** 행사 화면의 물음. 분야를 모르면 «행사» */
export function askTitle(category?: string | null): string {
    const noun = category === "공연" || category === "전시" || category === "축제" ? category : "행사";
    return `이 ${noun}, 보고 왔어요?`;
}

/** 찾기 낱말: PostgREST 거르기 글자를 빼고 네 낱말까지 */
export function searchWords(q: string): string[] {
    return q.replace(/[%_*,()"'\\:.]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 4).map(w => w.slice(0, 40));
}

/* ── 계정으로 옮기기 ───────────────────────────────────── */

/**
 * 기기 우표를 계정으로 옮기기 (specs/035 FR-007). DB 를 부르는 부분은 밖에서 넣는다(시험: __tests__/stampSync.test.mjs, 가짜 DB).
 * 넣기 → 계정을 다시 읽기 → 있는 것을 확인한 우표만 «기기에서 지워도 되는 것»으로 돌려준다. 도중에 끊기면 기기에 남고, 다시 하면 이어진다.
 */
export interface StampDb {
    /** 계정의 우표 전부. 읽지 못하면 null */
    list(): Promise<Stamp[] | null>;
    /** 넣기. 같은 번호·같은 행사 같은 날이면 그냥 지나간다. noEvent: 그 행사가 지워져 이을 수 없다 */
    insert(rows: Stamp[]): Promise<"ok" | "noEvent" | "fail">;
    /** 누구랑·한 줄 채우기 */
    fill(id: string, patch: Partial<Pick<Stamp, "who" | "note">>): Promise<boolean>;
}
export interface Moved { account: Stamp[] | null; done: string[] }

export async function moveStamps(device: Stamp[], db: StampDb): Promise<Moved> {
    const before = await db.list();
    if (!before || !device.length) return { account: before, done: [] };
    const has = (list: Stamp[], s: Stamp) => list.find(x => x.id === s.id || stampKey(x) === stampKey(s));
    const fresh: Stamp[] = [];
    for (const s of device) if (!has(before, s) && !has(fresh, s)) fresh.push(s);

    if (fresh.length) {
        const all = await db.insert(fresh);
        // 한 줄 때문에 전부 거절될 수 있다(지워진 행사). 그때는 한 장씩, 지워진 행사면 행사 없이
        if (all !== "ok") for (const s of fresh) if (await db.insert([s]) === "noEvent") await db.insert([{ ...s, eventId: null }]);
    }
    let after = await db.list();
    if (!after) return { account: null, done: [] };

    const done: string[] = [];
    let filled = false;
    for (const s of device) {
        const there = has(after, s);
        if (!there) continue;
        const patch: Partial<Pick<Stamp, "who" | "note">> = {};
        if (!there.who && s.who) patch.who = s.who;
        if (!there.note && s.note) patch.note = s.note;
        if (Object.keys(patch).length) {
            if (!(await db.fill(there.id, patch))) continue;   // 채우지 못하면 기기에 남겨 두고 다음에 다시
            Object.assign(there, patch);
            filled = true;
        }
        done.push(s.id);
    }
    if (filled) after = [...after];
    return { account: after, done };
}
