/**
 * 공간 목록 /venues · 홈의 공간 줄 · 공간 이름 찾기 (2026-12-24 운영자 «설문에 응답한 공간 페이지는 어디서 확인해?», «만들어 줘»).
 * 순수 함수만 둔다. 읽는 쪽은 lib/spaceListServer.ts. 공간이 쓴 글(oneline)은 따옴표 없이 그대로 보인다.
 */
export type SpaceBase = { id: string; name: string; region: string | null; district: string | null };
export type Space = SpaceBase & { kind: string | null; oneline: string | null; /** 설문으로 직접 알려 줬나 */ told: boolean; /** 끝나지 않은 공개 행사 수 */ upcoming: number };

export type Area = "부산" | "경남";
export const readArea = (v: unknown): Area | null => (v === "부산" || v === "경남" ? v : null);
export const areaOf = (s: { region: string | null }): Area | null => (!s.region ? null : s.region === "부산" ? "부산" : "경남");

export function buildSpaces(venues: SpaceBase[], told: Map<string, { kind: string | null; oneline: string | null }>, events: { venue_id?: string | null }[]): Space[] {
    const n = new Map<string, number>();
    for (const e of events) if (e.venue_id) n.set(e.venue_id, (n.get(e.venue_id) || 0) + 1);
    return venues.map(v => {
        const t = told.get(v.id);
        return { id: v.id, name: v.name, region: v.region, district: v.district, kind: t?.kind ?? null, oneline: t?.oneline?.trim() || null, told: !!t, upcoming: n.get(v.id) || 0 };
    });
}

const byName = (a: Space, b: Space) => a.name.localeCompare(b.name, "ko");
/** 목록 두 묶음. 순위가 아니라 가나다순이다 */
export function spaceGroups(list: Space[], area: Area | null): { told: Space[]; hosting: Space[] } {
    const rows = list.filter(s => !area || areaOf(s) === area);
    return { told: rows.filter(s => s.told).sort(byName), hosting: rows.filter(s => !s.told && s.upcoming > 0).sort(byName) };
}

/** 홈에 보일 몇 곳: 날마다 다음 차례로 넘어가 모든 공간이 돌아가며 나온다(가나다순 앞쪽만 늘 보이지 않게). day 는 YYYY-MM-DD */
export function todaySpaces(told: Space[], day: string, n = 6): Space[] {
    if (told.length <= n) return told;
    const start = (Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000) * n) % told.length;
    return Array.from({ length: n }, (_, i) => told[(start + i) % told.length]);
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** 이름으로 찾기: 띄어쓰기·기호·대소문자를 무시한다. 볼 것이 있는 공간(직접 알려 줬거나 행사가 있는 곳)만, 두 글자부터 */
export function searchSpaces(list: Space[], q: string | null | undefined, regions: string[] = [], gus: string[] = []): Space[] {
    const k = norm(q || "");
    if (k.length < 2) return [];
    return list.filter(s => (s.told || s.upcoming > 0) && norm(s.name).includes(k) && (!regions.length || regions.includes(s.region || ""))
        && (!gus.length || s.region !== "부산" || gus.includes(s.district || "")))
        .sort((a, b) => Number(b.told) - Number(a.told) || byName(a, b));
}
export const placeLine = (s: SpaceBase) => [s.region, s.district].filter(Boolean).join(" ");

export type PageState = "open" | "declined" | "unlinked" | "unchecked" | "unknown";
/** 관리자 «공간 설문»에서 그 공간의 페이지가 어떤 상태인지: 열림 / 만들지 않기로 함 / 장소에 이어지지 않음 / 장소 좌표가 확인되지 않음 / 장소를 읽지 못해 모름(geo 가 undefined) */
export function pageState(x: { venueId: string | null; geo: string | null | undefined; declined: boolean }): PageState {
    if (x.declined) return "declined";
    if (!x.venueId) return "unlinked";
    if (x.geo === undefined) return "unknown";
    return x.geo === "confirmed" ? "open" : "unchecked";
}
export const PAGE_STATE_KO: Record<Exclude<PageState, "open">, string> = { declined: "만들지 않기로 함", unlinked: "페이지 없음 · 장소 등록 전", unchecked: "페이지 없음 · 장소 좌표 확인 전", unknown: "장소를 읽지 못함" };
