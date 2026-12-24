/**
 * 특집 페이지 /special/<slug> 의 규칙 (specs/034): 주소·제목·기간과, 공개 목록에서 행사를 고르는 낱말·날짜 묶음.
 * 행사를 따로 적어 두지 않는다 — 공개 목록에서 그때그때 고르므로 지난 행사는 저절로 빠지고 새 행사는 저절로 들어온다.
 * 순위·점수·AI 를 쓰지 않는다(헌장 II·IV). 순서는 날짜순이다.
 * 다음 해에 다시 열 때는 runs 에 한 줄을 더한다(주소는 그대로).
 */

export type SpecialRow = {
    id: string; title?: string | null; region?: string | null; venue?: string | null; pica_note?: string | null; is_free?: boolean | null;
    event_date_start?: string | null; event_date_end?: string | null;
};
/** open: 보이기 시작하는 날, from~to: 행사를 고르는 기간. to 가 없으면 계속 연다 */
export type SpecialRun = { open: string; from: string; to: string | null };
export type Special = { slug: string; title: string; lines: [string, string]; description: string; og: string; runs: SpecialRun[] };

export const SPECIALS: Special[] = [
    {
        slug: "year-end",
        title: "크리스마스부터 제야까지",
        lines: ["크리스마스부터", "제야까지"],
        description: "12월 24일부터 31일까지 부산과 김해·창원·진주 곳곳에서 볼 수 있는 크리스마스 공연과 송년음악회, 연말 행사를 날짜순으로 모았어요.",
        og: "/og/special-year-end.png",
        runs: [{ open: "2026-12-24", from: "2026-12-24", to: "2026-12-31" }],
    },
];

export const specialPath = (slug: string) => `/special/${slug}`;
export const specialBySlug = (slug: string): Special | null => SPECIALS.find(s => s.slug === slug) ?? null;

/** 오늘 하는 중인 기간. 없으면 null */
export function liveRun(s: Special, today: string): SpecialRun | null {
    return s.runs.find(r => r.open <= today && (!r.to || today <= r.to)) ?? null;
}
/** 가장 최근에 끝난 기간. 아직 한 번도 열지 않았으면 null */
export function lastRun(s: Special, today: string): SpecialRun | null {
    return s.runs.filter(r => r.to && r.to < today).sort((a, b) => String(b.to).localeCompare(String(a.to)))[0] ?? null;
}
export function liveSpecials(today: string): Special[] {
    return SPECIALS.filter(s => liveRun(s, today));
}

/** 부산 / 경남(부산을 뺀 서비스 지역). 거르기와 골라 줘의 보기에만 쓴다 */
export type Area = "부산" | "경남";
export function areaOf(region: string | null | undefined): Area | null {
    const r = (region || "").trim();
    return r ? (r === "부산" ? "부산" : "경남") : null;
}

/** 장소 이름 끝의 괄호 가운데 주소·층·같은 이름을 되풀이한 것만 뗀다 */
export function placeName(venue: string | null | undefined): string {
    const v = (venue || "").replace(/\s+/g, " ").trim();
    const m = v.match(/^(.+?)\s*\((.*)\)$/);
    if (!m) return v;
    const inner = m[2].trim();
    return /^(부산|경남|경상남도)/.test(inner) || /층/.test(inner) || inner.startsWith(m[1].trim()) ? m[1].trim() : v;
}

/* ── 연말 특집 ─────────────────────────────────────────────── */

/** «부산타워»의 산타, «이제야»의 제야는 연말 말이 아니다(앞 글자로 막는다. 옛 사파리가 못 읽는 뒤돌아보기 식은 쓰지 않는다) */
export const YEAR_END_WORDS = /크리스마스|성탄|(?:^|[^부울])산타|캐[럴롤]|christmas|x-?mas|indie-?mas|호두까기|송년|(?:^|[^가-힣])제야|연말|카운트다운|countdown/i;

/** 오늘부터 처음 볼 수 있는 날(기간 시작 전이면 기간 첫날부터) */
export function firstDay(e: SpecialRow, run: SpecialRun, today: string): string {
    const base = today > run.from ? today : run.from;
    const s = e.event_date_start || "";
    return s > base ? s : base;
}

/** 연말 규칙에 맞고, 남은 기간 안에 볼 수 있는 행사 */
export function yearEndRows<T extends SpecialRow>(rows: T[], run: SpecialRun, today: string): T[] {
    return rows.filter(e => {
        if (!e.event_date_start || !e.event_date_end || !YEAR_END_WORDS.test(e.title || "")) return false;
        const base = today > run.from ? today : run.from;
        return e.event_date_end >= base && (!run.to || e.event_date_start <= run.to);
    });
}

/** 날짜순 열쇠: 이미 시작했으면 끝나는 날, 아니면 시작하는 날 */
export function dateOrder(e: SpecialRow, today: string): string {
    const s = e.event_date_start || "";
    return s < today ? e.event_date_end || s : s;
}

export type YearEndGroup<T> = { key: string; title: string; note: string; items: T[] };

export function yearEndGroups<T extends SpecialRow>(rows: T[], run: SpecialRun, today: string): YearEndGroup<T>[] {
    const y = run.from.slice(0, 4);
    const defs = [
        { key: "eve", title: "이브와 크리스마스", note: "12월 24일, 25일", to: `${y}-12-25` },
        { key: "after", title: "크리스마스가 지나도", note: "12월 26일부터 30일까지", to: `${y}-12-30` },
        { key: "last", title: "한 해 마지막 밤", note: "12월 31일", to: `${y}-12-31` },
    ];
    const picked = yearEndRows(rows, run, today);
    let prev = "";
    return defs.map(d => {
        const from = prev;
        prev = d.to;
        const items = picked
            .filter(e => { const f = firstDay(e, run, today); return f > from && f <= d.to; })
            .sort((a, b) => dateOrder(a, today).localeCompare(dateOrder(b, today)) || (a.event_date_end || "").localeCompare(b.event_date_end || "") || a.id.localeCompare(b.id));
        return { key: d.key, title: d.title, note: d.note, items };
    }).filter(g => g.items.length);
}

/** 피카가 이유를 적어 둔 행사(사람이 쓴 pica_note)만, 날짜순으로 앞의 몇 건 */
export function withNote<T extends SpecialRow>(rows: T[], today: string, max = 4): T[] {
    return rows.filter(e => (e.pica_note || "").trim())
        .sort((a, b) => dateOrder(a, today).localeCompare(dateOrder(b, today)) || a.id.localeCompare(b.id)).slice(0, max);
}

/* ── 날짜 글자 ─────────────────────────────────────────────── */

const WD = "일월화수목금토";
export const weekday = (day: string): string => WD[new Date(`${day.slice(0, 10)}T00:00:00Z`).getUTCDay()];
/** 12.24 */
export const md = (day: string): string => `${+day.slice(5, 7)}.${+day.slice(8, 10)}`;
/** 12.24(목) · 12.5–12.27 */
export function period(e: SpecialRow): string {
    const s = e.event_date_start || e.event_date_end, d = e.event_date_end || s;
    if (!s || !d) return "일정 미정";
    return s === d ? `${md(s)}(${weekday(s)})` : `${md(s)}–${md(d)}`;
}
/** 목록 왼쪽 날짜 칸: 진행 중이면 끝나는 날 «27 / 까지», 아니면 시작하는 날 «25 / 금요일»(여러 날 하면 «25 / 부터»). 12월이 아니면 달을 붙인다 */
export function dayCell(e: SpecialRow, today: string): { day: string; sub: string } {
    const s = e.event_date_start || "", running = s < today, d = running ? e.event_date_end || s : s;
    return { day: d.slice(5, 7) === "12" ? String(+d.slice(8, 10)) : md(d), sub: running ? "까지" : (e.event_date_end || s) > s ? "부터" : `${weekday(d)}요일` };
}
