"use client";

import { useEffect, useSyncExternalStore } from "react";
import { HIDDEN_CATEGORIES } from "@/lib/categories";
import { localStore } from "@/lib/loginFlow";
import { stampsAccountOpen } from "@/lib/privacyVersion";
import { readAll } from "@/lib/readAll";
import { STAMP_EVENT_COLUMNS, stampThumb, toStampEvent, type EventRow } from "@/lib/stampEvent";
import { FIND_MAX, STAMPS_KEY, addStamp, editStamp, mixFound, moveStamps, needsLogin, parseLive, readStamps, searchWords, stampKey, visibleTo, type Stamp, type StampDb, type StampEvent } from "@/lib/stamps";
import { supabase } from "@/lib/supabase";
import { sendTrack } from "@/lib/track";
import { todayKST } from "@/lib/utils";

/**
 * 우표를 어디에 두는지 정하는 곳 (specs/035). 화면은 useStamps() 로만 읽는다.
 *   시행일(lib/privacyVersion STAMPS_EFFECTIVE) 전, 또는 로그인 전 → 이 기기(localStorage). 서버로 아무것도 보내지 않는다
 *   시행일부터 로그인한 회원 → stamps 표. 기기에 있던 우표는 옮기고, 계정에 있는 것을 확인한 것만 기기에서 지운다
 * 계정에 넣지 못하면 기기에 붙여 두고 다음에 열 때 다시 옮긴다(잃어버리지 않게).
 * 로그인한 채 기기에 붙인 우표에는 회원 번호를 함께 적어, 같은 브라우저의 다른 회원에게 보이거나 옮겨지지 않게 한다.
 * 계정을 읽고 쓰는 일은 한 줄로 세운다(inLine). 옮기는 사이에 고치거나 뗀 것이 되돌아가지 않는다.
 */
export interface StampState {
    /** 기기와 로그인 상태를 다 읽었는가 */
    ready: boolean;
    /** 계정에 저장해도 되는 날인가 */
    open: boolean;
    loggedIn: boolean;
    list: Stamp[];
    /** 회원인데 계정을 읽지 못했다. 이때 list 는 기기에 있는 것뿐이라 장 수를 보이지 않는다 */
    failed: boolean;
    /** 로그인하면 보이는 우표가 이 기기에 있다 */
    hidden: boolean;
    /** 회원인데 아직 계정으로 옮기지 못한 장 수 */
    waiting: number;
    /** 이번에 계정으로 옮긴 장 수 */
    moved: number;
    /** 지금 공개 중인 행사(번호 앞 8자리). null 이면 확인 전 */
    live: Set<string> | null;
}
const EMPTY: StampState = { ready: false, open: false, loggedIn: false, list: [], failed: false, hidden: false, waiting: 0, moved: 0, live: null };
let state = EMPTY;
let account: Stamp[] | null = null;   // null: 계정을 쓰지 않거나 읽지 못함
let uid: string | null = null;
let begun: Promise<void> | null = null;
let liveAsked = false;
let serverOpen = false;               // DB 도 시행일이 됐다고 답했다(기기 시계가 앞서면 내용이 먼저 나가므로 물어본다)
const subs = new Set<() => void>();
const COUNT_KEY = "pica-stamps-n";   // 상단 단추의 숫자: 화면마다 DB 를 읽지 않으려고 계정의 장 수만 적어 둔다

const device = () => { try { return readStamps(localStore()?.getItem(STAMPS_KEY) ?? null); } catch { return []; } };
/** 다른 탭이 고친 것을 덮지 않게 늘 다시 읽고 쓴다 */
function writeDevice(change: (l: Stamp[]) => Stamp[]): boolean {
    try {
        const s = localStore();
        if (!s) return false;
        const next = change(device());
        if (next.length) s.setItem(STAMPS_KEY, JSON.stringify(next)); else s.removeItem(STAMPS_KEY);
        return true;
    } catch { return false; }
}
function publish(patch: Partial<StampState> = {}) {
    const all = device(), mine = visibleTo(all, uid), have = new Set(account?.flatMap(s => [s.id, stampKey(s)]) ?? []);
    const left = account ? mine.filter(s => !have.has(s.id) && !have.has(stampKey(s))) : mine;
    const next = { ...state, ...patch };
    state = { ...next, list: [...(account ?? []), ...left], hidden: !uid && all.length > mine.length, waiting: next.open && uid && !next.failed ? left.length : 0 };
    // 상단 숫자는 이 값 + 주인 없는 기기 우표. 계정을 읽지 못했으면 전에 적은 값을 둔다
    if (uid && (account || !state.open)) try { localStore()?.setItem(COUNT_KEY, String((account?.length ?? 0) + left.filter(s => s.by).length)); } catch { /* 숫자가 안 보일 뿐이다 */ }
    subs.forEach(f => f());
}
/** 계정 일은 앞의 것이 끝난 뒤에 */
let lane: Promise<unknown> = Promise.resolve();
function inLine<T>(f: () => Promise<T>): Promise<T> {
    const r = lane.then(f);
    lane = r.catch(() => undefined);
    return r;
}

/* ── 계정(stamps 표) ── */
type Row = { id: string; event_id: string | null; title: string; venue: string | null; seen_on: string; who: string | null; note: string; made_at: string; events: (EventRow & { status: string }) | null };
const COLUMNS = "id,event_id,title,venue,seen_on,who,note,made_at,events(status,poster_image_url,poster_thumb_url,poster_placeholder,venue_id,event_date_start,event_date_end)";
const seen = new Set<string>();   // 공개 중인 것을 확인한 행사(계정에서 읽었거나, 방금 공개 화면에서 붙인 것)
const fromRow = (r: Row): Stamp => {
    const e = r.events?.status === "PUBLISHED" ? r.events : null;   // 관리자는 숨긴 행사도 읽히므로 상태를 본다
    if (e && r.event_id) seen.add(r.event_id.slice(0, 8));
    return { id: r.id, eventId: r.event_id, title: r.title, venue: r.venue, day: r.seen_on, who: r.who === "solo" || r.who === "together" ? r.who : null, note: r.note, at: Date.parse(r.made_at) || 0, thumb: e ? stampThumb(e) : null, venueId: e?.venue_id ?? null, start: e?.event_date_start ?? null, end: e?.event_date_end ?? null };
};
const toRow = (s: Stamp) => ({ id: s.id, event_id: s.eventId, title: s.title, venue: s.venue, seen_on: s.day, who: s.who, note: s.note, made_at: new Date(s.at || Date.now()).toISOString() });
const db: StampDb = {
    async list() {
        const { data, error } = await readAll<Row>((a, b) => supabase.from("stamps").select(COLUMNS).order("id").range(a, b));
        return error ? null : data.map(fromRow);
    },
    async insert(rows) {
        for (const [part, conflict] of [[rows.filter(r => r.eventId), "user_id,event_id,seen_on"], [rows.filter(r => !r.eventId), "user_id,id"]] as const) {
            if (!part.length) continue;
            const { error } = await supabase.from("stamps").upsert(part.map(toRow), { onConflict: conflict, ignoreDuplicates: true });
            if (error) return error.code === "23503" ? "noEvent" : "fail";
        }
        return "ok";
    },
    async fill(id, patch) { return !(await supabase.from("stamps").update(patch).eq("id", id)).error; },
};

/** 한 장 넣기. had: 다른 탭·기기에서 같은 행사 같은 날을 이미 붙였다(그때는 넣은 줄이 돌아오지 않는다) */
async function insertOne(s: Stamp): Promise<"ok" | "had" | "noEvent" | "fail"> {
    const { data, error } = await supabase.from("stamps").upsert([toRow(s)], { onConflict: s.eventId ? "user_id,event_id,seen_on" : "user_id,id", ignoreDuplicates: true }).select("id");
    if (error) return error.code === "23503" ? "noEvent" : "fail";
    return data?.length ? "ok" : "had";
}

/** 계정을 읽고 기기의 우표를 옮긴다. inLine 안에서만 부른다 */
async function syncNow() {
    const who = uid;
    if (!state.open || !who) return;
    try {
        if (!serverOpen) {
            const { data, error } = await supabase.rpc("stamps_open");
            if (uid !== who) return;
            if (error) throw error;
            if (data !== true) { publish({ open: false, failed: false }); return; }
            serverOpen = true;
        }
        const mine = visibleTo(device(), who), r = await moveStamps(mine, db);
        if (uid !== who) return;   // 그 사이에 로그아웃했다
        if (r.done.length) {
            // 옮기는 사이에 다른 탭에서 고친 우표는 남긴다
            const sent = new Map(mine.filter(s => r.done.includes(s.id)).map(s => [s.id, JSON.stringify(s)]));
            writeDevice(l => l.filter(s => sent.get(s.id) !== JSON.stringify(s)));
        }
        account = r.account;
        publish({ moved: state.moved + r.done.length, failed: !r.account });
    } catch {
        if (uid !== who) return;
        account = null;
        publish({ failed: true });
    }
}

function begin(): Promise<void> {
    return (begun ??= (async () => {
        publish();   // 기기에 있는 것부터 바로 보인다
        window.addEventListener("storage", e => { if (e.key === STAMPS_KEY) publish(); });
        const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
        await enter(data.session?.user?.id ?? null);
        // 이 안에서 supabase 를 기다리면 멈추므로 밖으로 뺀다
        supabase.auth.onAuthStateChange((event, s) => {
            const next = s?.user?.id ?? null;
            if (event !== "INITIAL_SESSION" && next !== uid) setTimeout(() => void enter(next), 0);
        });
    })());
}
async function enter(next: string | null) {
    if (!next || (uid && uid !== next)) try { localStore()?.removeItem(COUNT_KEY); } catch { /* 없으면 그만 */ }
    uid = next;
    account = null;
    const open = stampsAccountOpen(todayKST());
    publish({ ready: false, open, loggedIn: !!next, moved: 0, failed: false });
    if (open && next) await inLine(syncNow);
    if (uid === next) publish({ ready: true });
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** 우표 전부. 행사 화면과 우표첩에서 쓴다 */
export function useStamps(): StampState {
    useEffect(() => { void begin(); }, []);
    return useSyncExternalStore(subscribe, () => state, () => EMPTY);
}
/** 상단 단추의 숫자. DB 를 읽지 않는다 */
const countNow = () => {
    if (state.ready && !state.failed) return state.list.length;
    let n = 0;
    try { n = Number(localStore()?.getItem(COUNT_KEY)) || 0; } catch { /* 못 읽으면 0 */ }
    return visibleTo(device(), null).length + n;
};
export const useStampCount = () => useSyncExternalStore(subscribe, countNow, () => 0);

/** 포스터를 그려도 되는 행사 목록. 누가 부르든 같은 답이라 무엇을 봤는지 드러나지 않는다 */
export async function askLive() {
    if (liveAsked) return;
    liveAsked = true;
    try {
        const r = await fetch("/api/stamps/live");
        const live = r.ok ? parseLive(await r.text()) : null;
        if (live) publish({ live }); else liveAsked = false;
    } catch { liveAsked = false; }   // 받지 못하면 글자 우표로 그리고 다음에 다시 묻는다
}
/** 그림을 그릴 때 보는 목록: 모두의 목록 + 계정에서 확인한 것 */
export const liveOf = (s: StampState) => (seen.size ? new Set([...(s.live ?? []), ...seen]) : s.live);

export const retryMove = () => inLine(syncNow);
/** «옮겼어요»를 알렸다. 우표첩을 다시 열 때 또 나오지 않게 */
export const toldMoved = () => publish({ moved: 0 });

/** n: 몇 번째인가. 계정을 읽지 못해 모르면 0 */
export type AddResult = { how: "added" | "had"; stamp: Stamp; n: number } | { how: "login" | "fail" };
export async function addToBook(draft: Omit<Stamp, "id" | "at">): Promise<AddResult> {
    await begin();
    return inLine(async () => {
        if (state.failed) await syncNow();   // 연결이 돌아왔을 수 있다
        const s: Stamp = { ...draft, id: newId(), at: Date.now(), by: uid }, who = uid;
        const had = addStamp(state.list, s);
        if (!had.added) return { how: "had", stamp: had.stamp, n: state.list.length };
        if (needsLogin(state.open, state.loggedIn, state.list.length)) return { how: "login" };
        let kept = false;
        if (account) {
            let r = await insertOne(s);
            if (r === "noEvent") { s.eventId = null; r = await insertOne(s); }
            if (r === "had") {
                await syncNow();
                const there = state.list.find(x => stampKey(x) === stampKey(s));
                if (there) return { how: "had", stamp: there, n: state.list.length };
            }
            if (r === "ok") { if (uid === who) account = [...(account ?? []), { ...s, by: null }]; kept = true; }
        }
        // 다른 회원이 같은 날 붙인 것과는 겹치지 않는다
        if (!kept && !writeDevice(l => (visibleTo(l, who).some(x => stampKey(x) === stampKey(s)) ? l : [...l, s]))) return { how: "fail" };
        if (s.eventId) seen.add(s.eventId.slice(0, 8));
        sendTrack({ t: "site", k: "stamp_added" });   // 붙인 횟수만. 무엇을 봤는지는 보내지 않는다
        publish();
        return { how: "added", stamp: s, n: state.failed ? 0 : state.list.length };
    });
}

/** 고치기. same: 그날 그 우표가 이미 있다 */
export function editInBook(id: string, patch: Partial<Pick<Stamp, "title" | "venue" | "day" | "who" | "note">>): Promise<"ok" | "same" | "fail"> {
    return inLine(async () => {
        if (!state.list.some(x => x.id === id)) return "fail";
        const next = editStamp(state.list, id, patch);
        if (!next) return "same";
        const s = next.find(x => x.id === id)!;
        if (account?.some(x => x.id === id)) {
            const { data, error } = await supabase.from("stamps").update({ title: s.title, venue: s.venue, seen_on: s.day, who: s.who, note: s.note }).eq("id", id).select("id");
            if (error) return error.code === "23505" ? "same" : "fail";
            if (!data?.length) { await syncNow(); return "fail"; }   // 다른 기기에서 뗐다
            account = account?.map(x => (x.id === id ? s : x)) ?? null;
        } else if (!writeDevice(l => l.map(x => (x.id === id ? s : x)))) return "fail";
        publish();
        return "ok";
    });
}
export function removeFromBook(id: string): Promise<boolean> {
    return inLine(async () => {
        if (account?.some(x => x.id === id)) {
            const { data, error } = await supabase.from("stamps").delete().eq("id", id).select("id");
            if (error) return false;
            if (!data?.length) { await syncNow(); return !state.failed && !state.list.some(x => x.id === id); }   // 이미 없거나 지우지 못했다
            account = account?.filter(x => x.id !== id) ?? null;
        } else if (!writeDevice(l => l.filter(x => x.id !== id))) return false;
        publish();
        return true;
    });
}

/** http 로 연 시험 화면이나 옛 브라우저에는 randomUUID 가 없다 */
function newId(): string {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** 이름·장소로 이미 시작한 공개 행사 찾기. 끝난 것부터. 못 읽으면 null */
export async function findSeenEvents(q: string): Promise<{ rows: StampEvent[]; more: boolean } | null> {
    const words = searchWords(q), today = todayKST();
    if (!words.length) return { rows: [], more: false };
    const ask = (ended: boolean) => {
        let query = supabase.from("events").select(STAMP_EVENT_COLUMNS).eq("status", "PUBLISHED").lte("event_date_start", today);
        query = ended ? query.lt("event_date_end", today) : query.or(`event_date_end.gte.${today},event_date_end.is.null`);
        for (const c of HIDDEN_CATEGORIES) query = query.neq("category", c);
        for (const w of words) query = query.or(`title.ilike.%${w}%,venue.ilike.%${w}%`);
        return query.order("event_date_end", { ascending: false }).order("id").limit(FIND_MAX + 1);
    };
    const [a, b] = await Promise.all([ask(true), ask(false)]);
    if (a.error || b.error) return null;
    const { rows, more } = mixFound(a.data as EventRow[], b.data as EventRow[]);
    return { rows: rows.map(toStampEvent), more };
}
