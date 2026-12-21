// 인스타 업로드 대기열(specs/032) 화면 계산 — 날짜 칸, 경고, 순서 바꾸기. DB·화면과 떼어 두어 테스트한다.
// 규칙 숫자: 피드 하루 8건(운영자 2026-12-02), 스토리 하루 5건(규격 032), 같은 출처 계정 피드 7일에 1건(2026-12-05).

export const FEED_CAP = 8;
export const STORY_CAP = 5;
export const SAME_SOURCE_DAYS = 7;

export type QStatus = "queued" | "approved" | "hold" | "rejected" | "posted" | "skipped";
export type QRow = {
    id: string; event_id: string | null; kind: "feed" | "story";
    title: string | null; region: string | null; source_account: string | null; mentions: string[] | null;
    caption: string | null; card_urls: string[] | null; why: string | null; consent_basis: string | null;
    status: QStatus; planned_date: string | null; slot: number | null; assigned_by: string; note: string | null;
    skipped_reason: string | null; posted_url: string | null; posted_at: string | null;
    created_by: string | null; created_at: string; updated_at: string; updated_by: string | null;
    consent_type: ConsentType | null; origin: string | null; venue: string | null;
    event_start: string | null; event_end: string | null; scale: string | null; urgency: string | null;
    /** 올릴 시각 HH:MM(한국 시각). 있으면 게시 회차가 Business Suite 예약으로 건다(운영자 2026-12-09). 없으면 회차가 바로 */
    planned_time?: string | null;
    /** Business Suite 예약을 건 때(그 뒤 status=posted, posted_at=예약 시각) */
    scheduled_at?: string | null;
};
export type ConsentType = "standing" | "temporary" | "operator_pick" | "manual";
export const CONSENT_LABEL: Record<ConsentType, string> = { standing: "상시 동의", temporary: "임시 동의", operator_pick: "운영자 선택", manual: "운영자 등록" };
export type QEvent = { id: string; title: string | null; event_date_start: string | null; event_date_end: string | null; region: string | null; venue: string | null; raw_post_id?: string | null };
/** raw_posts.content.consent_ask — 허락 DM·댓글 기록(at = 허락 받은 때, first_at = 처음 물은 때) */
export type Consent = { status?: string; at?: string; first_at?: string; channel?: string; account?: string };

/** 게시한 날(한국 날짜). posted_at 이 없으면 배정일 */
export function postedDay(r: Pick<QRow, "posted_at" | "planned_date">): string {
    return r.posted_at ? new Date(Date.parse(r.posted_at) + 9 * 3600e3).toISOString().slice(0, 10) : (r.planned_date || "");
}

/** 게시함: 최근 날부터, 같은 날 안에서는 올린 순서대로 */
export function postedGroups(rows: QRow[]): { day: string; rows: QRow[] }[] {
    const by = new Map<string, QRow[]>();
    for (const r of rows) { const d = postedDay(r); by.set(d, [...(by.get(d) || []), r]); }
    return [...by.entries()].sort((a, b) => b[0].localeCompare(a[0]))
        .map(([day, list]) => ({ day, rows: list.sort((a, b) => (a.posted_at || "").localeCompare(b.posted_at || "") || (a.slot ?? 0) - (b.slot ?? 0)) }));
}

/** 날짜 칸에 자리를 차지하는 상태(게시 예정·게시함) */
export const OCCUPIES: QStatus[] = ["queued", "approved", "posted"];
/** 아직 올리지 않은 배정 */
export const PENDING: QStatus[] = ["queued", "approved"];

const DAY = 86400000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);
/** 2026-12-06 → 12/6 */
export const mdOf = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY);

/** 오늘부터 n일 */
export function nextDays(today: string, n = 7): string[] {
    return Array.from({ length: n }, (_, i) => addDays(today, i));
}

/** events 의 날짜 글(2026-12-05, 2026.12.05, 2026-12-05T…)에서 YYYY-MM-DD 만 */
export function ymd(s: string | null | undefined): string | null {
    const m = String(s || "").match(/(20\d\d)[-./](\d{1,2})[-./](\d{1,2})/);
    return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : null;
}

export const normAccount = (a: string | null | undefined) => String(a || "").trim().replace(/^@/, "").toLowerCase();

/** 한 날·한 kind 의 줄을 순서대로(slot, 없으면 만든 순) */
export function dayRows(rows: QRow[], date: string, kind: QRow["kind"]): QRow[] {
    return rows.filter(r => r.planned_date === date && r.kind === kind && OCCUPIES.includes(r.status))
        .sort((a, b) => (a.slot ?? 1e9) - (b.slot ?? 1e9) || a.created_at.localeCompare(b.created_at));
}

export type Warn = { code: "same_source" | "over_cap" | "after_end" | "no_consent" | "past_date"; text: string };

/** 한 줄의 경고. rows 는 대기열 전체(같은 출처·하루 건수를 세는 데 쓴다) */
export function warningsOf(r: QRow, rows: QRow[], ev: QEvent | undefined, today: string): Warn[] {
    const out: Warn[] = [];
    const live = PENDING.includes(r.status);
    if (!live && r.status !== "hold") return out;
    if (!String(r.consent_basis || "").trim()) out.push({ code: "no_consent", text: "올려도 되는 근거가 없습니다" });
    if (!r.planned_date || !live) return out;
    if (r.planned_date < today) out.push({ code: "past_date", text: "배정한 날이 지났는데 아직 올리지 않았습니다" });
    const end = ymd(ev?.event_date_end) || ymd(ev?.event_date_start);
    if (end && r.planned_date > end) out.push({ code: "after_end", text: `행사가 ${end.slice(5).replace("-", "/")}에 끝납니다` });
    const cap = r.kind === "feed" ? FEED_CAP : STORY_CAP;
    const same = dayRows(rows, r.planned_date, r.kind);
    const rank = same.findIndex(x => x.id === r.id);
    if (same.length > cap && rank >= cap) out.push({ code: "over_cap", text: `그날 ${r.kind === "feed" ? "피드" : "스토리"} ${same.length}건 — ${cap}건을 넘습니다` });
    if (r.kind === "feed") {
        const acc = normAccount(r.source_account);
        if (acc) {
            // 게시한 줄은 올린 날(posted_at)로 센다. rows 에 지난날 게시한 줄까지 넣어야 걸린다
            // (12/7: 12/6 게시한 같은 출처 줄을 빼고 세어 경고 없이 승인됐고, 게시 단계가 «같은 출처 주 1건»으로 건너뜀)
            const dayOf = (x: QRow) => x.status === "posted" ? postedDay(x) : x.planned_date;
            const clash = rows.find(x => x.id !== r.id && x.kind === "feed" && OCCUPIES.includes(x.status) && dayOf(x)
                && normAccount(x.source_account) === acc && Math.abs(daysBetween(dayOf(x)!, r.planned_date!)) < SAME_SOURCE_DAYS);
            if (clash) out.push({ code: "same_source", text: `같은 출처 @${acc} 피드가 ${mdOf(dayOf(clash)!)}에 ${clash.status === "posted" ? "올라갔습니다" : "잡혀 있습니다"}(7일에 1건) — ${mdOf(addDays(dayOf(clash)!, SAME_SOURCE_DAYS))}부터 올릴 수 있습니다` });
        }
    }
    return out;
}

/** 같은 날·같은 kind 안에서 위(-1)·아래(+1)로 옮길 때 바꿀 slot 들. 1부터 다시 매긴다 */
export function moveSlot(rows: QRow[], id: string, dir: -1 | 1): { id: string; slot: number }[] {
    const r = rows.find(x => x.id === id);
    if (!r?.planned_date) return [];
    const list = dayRows(rows, r.planned_date, r.kind).filter(x => PENDING.includes(x.status) || x.id === id);
    const i = list.findIndex(x => x.id === id), j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return [];
    [list[i], list[j]] = [list[j], list[i]];
    return list.map((x, k) => ({ id: x.id, slot: k + 1 })).filter(u => rows.find(x => x.id === u.id)?.slot !== u.slot);
}

/** 다른 날로 옮길 때 그날 맨 뒤 slot */
export function nextSlot(rows: QRow[], date: string, kind: QRow["kind"], exceptId?: string): number {
    return dayRows(rows, date, kind).filter(x => x.id !== exceptId).reduce((m, x) => Math.max(m, x.slot ?? 0), 0) + 1;
}

/** 남은 날(시작 D-n · 진행 중 · 종료 D-n · 오늘 끝남 · 끝남). 이틀 안에 시작하거나 끝나면 urgent. key 는 급한 순 정렬값(작을수록 급함) */
export function remain(start: string | null, end: string | null, today: string): { text: string; urgent: boolean; key: number } | null {
    const st = ymd(start), en = ymd(end) || st;
    if (!st || !en) return null;
    if (en < today) return { text: "끝남", urgent: false, key: 1e6 };
    if (st > today) { const d = daysBetween(today, st); return { text: `시작 D-${d}`, urgent: d <= 2, key: d }; }
    const left = daysBetween(today, en);
    return left === 0 ? { text: "오늘 끝남", urgent: true, key: 0 } : { text: `진행 중 · 종료 D-${left}`, urgent: left <= 2, key: left };
}

/** 같은 출처 계정의 마지막 피드 게시일(대기열에 게시함으로 적힌 줄 기준) */
export function lastFeedPost(rows: QRow[], account: string | null, exceptId?: string): string | null {
    const acc = normAccount(account);
    if (!acc) return null;
    let best: string | null = null;
    for (const x of rows) {
        if (x.id === exceptId || x.kind !== "feed" || x.status !== "posted" || normAccount(x.source_account) !== acc) continue;
        const d = x.posted_at ? new Date(Date.parse(x.posted_at) + 9 * 3600e3).toISOString().slice(0, 10) : x.planned_date;
        if (d && (!best || d > best)) best = d;
    }
    return best;
}

/** 같은 출처 피드를 다시 올릴 수 있는 첫날(마지막 피드 게시일 + 7일). 게시 기록이 없으면 null */
export function sameSourceFreeFrom(rows: QRow[], account: string | null, exceptId?: string): string | null {
    const last = lastFeedPost(rows, account, exceptId);
    return last ? addDays(last, SAME_SOURCE_DAYS) : null;
}

/** 건너뛴(skipped)·자동 배정 못 한(hold) 이유를 운영자가 알아볼 말로. 게시 단계가 남긴 짧은 사유(«같은 출처 주 1건»)에
 *  무엇 때문에, 언제부터 올릴 수 있는지를 붙인다(운영자 2026-12-07 «이 건은 왜 보류 건너띤건지 알수가 없음») */
export function skipText(r: QRow, rows: QRow[], today: string): string {
    const raw = String(r.skipped_reason || "").trim();
    if (r.kind === "feed" && /같은 출처/.test(raw)) {
        const acc = normAccount(r.source_account);
        const prev = rows.filter(x => x.id !== r.id && x.kind === "feed" && x.status === "posted" && normAccount(x.source_account) === acc)
            .sort((a, b) => postedDay(b).localeCompare(postedDay(a)))[0];
        if (prev) {
            const free = addDays(postedDay(prev), SAME_SOURCE_DAYS);
            return `같은 출처 @${acc}의 〈${prev.title || "다른 행사"}〉가 ${mdOf(postedDay(prev))}에 피드로 올라가, 같은 출처 피드는 7일에 1건이라는 규칙으로 게시 단계가 건너뛰었습니다. `
                + (free <= today ? "지금은 올릴 수 있습니다 — 날짜를 다시 정하고 승인하세요." : `${mdOf(free)}부터 올릴 수 있습니다 — 그날 이후로 날짜를 정하고 승인하세요.`);
        }
    }
    if (!raw) return r.status === "skipped" ? "게시 단계가 올리지 못했습니다(사유 기록 없음)." : "";
    return r.status === "skipped" ? `게시 단계가 건너뜀: ${raw}. 날짜를 다시 정하고 승인하면 올라갑니다.` : raw;
}

/** 자동 시간 배분에 쓰는 시각(시). 10시 이전에는 올리지 않는다(운영자 12/15), 지난 2주 게시도 10~21시였다 */
export const SPREAD_FROM = 10, SPREAD_TO = 21;
/** 오늘 첫 시각은 지금부터 이만큼 뒤 — PC가 요청을 집는 데 10분 + Business Suite 예약 여유 20분 */
const SPREAD_LEAD_MIN = 30;
export type SpreadUpdate = { id: string; planned_date: string; planned_time: string; slot: number };

/** «긴급순으로 시간 배치하기»(운영자 2026-12-21): 올릴 날은 그대로 두고, 같은 날 카드를 급한 순으로 10~21시에 고르게 나눈다.
 *  targets: 시각을 새로 매길 줄. busy: 그날 이미 시각이 잡힌 것(예약 완료·예약 요청 중). urgency: 작을수록 급함. now: HH:MM(한국 시각).
 *  빈 시각보다 카드가 많으면 같은 시각에 겹친다. 오늘 남은 시각이 없거나 지난 날로 잡힌 줄은 left 로 돌려준다(바꾸지 않음) */
export function spreadTimes(targets: QRow[], busy: { day: string; hour: number; kind: QRow["kind"] }[], urgency: (r: QRow) => number,
    today: string, now: string): { updates: SpreadUpdate[]; left: QRow[] } {
    const updates: SpreadUpdate[] = [], left: QRow[] = [];
    const by = new Map<string, QRow[]>();
    for (const r of targets) {
        if (!r.planned_date || r.planned_date < today) { left.push(r); continue; }
        const k = `${r.planned_date}|${r.kind}`;
        by.set(k, [...(by.get(k) || []), r]);
    }
    const first = Math.ceil((Number(now.slice(0, 2)) * 60 + Number(now.slice(3, 5)) + SPREAD_LEAD_MIN) / 60);
    for (const [k, list] of by) {
        const [day, kind] = k.split("|");
        const from = day === today ? Math.max(SPREAD_FROM, first) : SPREAD_FROM;
        const hours = Array.from({ length: Math.max(0, SPREAD_TO - from + 1) }, (_, i) => from + i);
        if (!hours.length) { left.push(...list); continue; }
        const free = hours.filter(h => !busy.some(b => b.day === day && b.kind === kind && b.hour === h));
        const use = free.length ? free : hours;
        const order = [...list].sort((a, b) => urgency(a) - urgency(b) || (a.slot ?? 1e9) - (b.slot ?? 1e9) || a.created_at.localeCompare(b.created_at));
        // «n번째»도 시각 순이 되게 이 카드들이 쓰던 번호를 순서대로 다시 나눠 준다(번호가 없던 줄은 뒤 번호)
        const slots = list.map(r => r.slot).filter((s): s is number => !!s).sort((a, b) => a - b);
        while (slots.length < order.length) slots.push((slots[slots.length - 1] ?? 0) + 1);
        order.forEach((r, i) => updates.push({ id: r.id, planned_date: day, slot: slots[i],
            planned_time: `${String(use[Math.floor(i * use.length / order.length)]).padStart(2, "0")}:00` }));
    }
    return { updates, left };
}

/** «행사일시로 배치»(운영자 2026-12-21): 보는 순서만 바꾼다. 이미 하고 있는 행사(끝나는 날 순) → 시작일별 → 끝났거나 날짜 없는 것.
 *  start·end 는 YYYY-MM-DD 나 null */
export function eventDayGroups<T>(items: T[], span: (x: T) => { start: string | null; end: string | null }, today: string): { key: string; items: T[] }[] {
    const keyOf = (x: T) => {
        const { start, end } = span(x), st = start || end, en = end || start;
        if (!st || !en) return "none";
        return en < today ? "ended" : st < today ? "ongoing" : st;
    };
    const rank = (k: string) => k === "ongoing" ? "0" : k === "ended" ? "8" : k === "none" ? "9" : `1${k}`;
    const by = new Map<string, T[]>();
    for (const x of items) { const k = keyOf(x); by.set(k, [...(by.get(k) || []), x]); }
    const endOf = (x: T) => { const { start, end } = span(x); return end || start || "9999"; };
    return [...by.entries()].sort((a, b) => rank(a[0]).localeCompare(rank(b[0])))
        .map(([key, list]) => ({ key, items: list.map((x, i) => ({ x, i })).sort((a, b) => endOf(a.x).localeCompare(endOf(b.x)) || a.i - b.i).map(o => o.x) }));
}
