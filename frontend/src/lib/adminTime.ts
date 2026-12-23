/** 관리자 화면의 날짜·시각 표기 한 벌(2026-12-24 관리자 화면 통일). 모두 한국 시각·24시간제.
 *  화면마다 «12.24 10:00» · «12. 24. 10:00» · «12/24 10:00»으로 달랐다. 여기 한 모양만 쓴다. */

const KST: Intl.DateTimeFormatOptions = { timeZone: "Asia/Seoul", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" };

function parts(iso?: string | null): Record<string, string> | null {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return Object.fromEntries(new Intl.DateTimeFormat("en-US", KST).formatToParts(d).map(p => [p.type, p.value]));
}

const isYmd = (s?: string | null): s is string => /^\d{4}-\d{2}-\d{2}/.test(s || "");

/** 시각이 든 값 → «12/24 10:00». 비었거나 잘못된 값은 빈 글자 */
export function dayTime(iso?: string | null): string {
    const p = parts(iso);
    return p ? `${p.month}/${p.day} ${p.hour}:${p.minute}` : "";
}

/** 시각이 든 값 → 한국 날짜 «2026-12-24» */
export function kstDay(iso?: string | null): string {
    const p = parts(iso);
    return p ? `${p.year}-${p.month.padStart(2, "0")}-${p.day.padStart(2, "0")}` : "";
}

/** 날짜(YYYY-MM-DD…) → «12/24» */
export function md(ymd?: string | null): string {
    return isYmd(ymd) ? `${+ymd.slice(5, 7)}/${+ymd.slice(8, 10)}` : "";
}

/** 날짜(YYYY-MM-DD…) → «목» */
export function weekday(ymd?: string | null): string {
    if (!isYmd(ymd)) return "";
    return "일월화수목금토"[new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10))).getUTCDay()];
}

/** 날짜(YYYY-MM-DD…) → «12/24 (목)» */
export function mdw(ymd?: string | null): string {
    return isYmd(ymd) ? `${md(ymd)} (${weekday(ymd)})` : "";
}
