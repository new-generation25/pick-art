/**
 * 공개 목록 거르기 — getPublishedEvents 가 DB 에 거는 조건(지역·분야·제목 검색·기간)을 같은 뜻으로 메모리에서 건다.
 * 왜(2026-12-23 Supabase 전송량): 지역·분야·기간마다 따로 캐시해 DB 를 따로 읽었다. 열쇠가 20가지가 넘고, 공개 승인 때마다
 * 캐시가 한꺼번에 비워져 공개 목록만 11시간에 192번(약 28MB) 읽었다. 이제 «공개 중 행사 전체»를 하루·종료 포함 여부로만
 * 캐시하고(lib/publicCache), 나머지 조건은 여기서 건다. 날짜 칸은 text(YYYY-MM-DD…)라 DB 와 같은 문자열 비교다.
 * 순서는 전체 목록의 순서(시작일·id 오름차순)를 그대로 둔다.
 */
// 시험(node --experimental-strip-types)에서 바로 불러오도록 다른 모듈을 import 하지 않는다 — feedOrder.addDays 와 같은 계산
function addDays(day: string, n: number): string {
    return new Date(Date.parse(day.slice(0, 10) + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
}

export type PublicListFilters = { region?: string; regions?: string[]; category?: string; categories?: string[]; search?: string; date?: string; ended?: string };

type Row = { region?: string | null; category?: string | null; title?: string | null; event_date_start?: string | null; event_date_end?: string | null };

export function filterPublished<T extends Row>(rows: T[], filters: PublicListFilters | undefined, today: string): T[] {
    const f = filters || {};
    const regions = f.regions?.length ? new Set(f.regions) : f.region && f.region !== "전체" ? new Set([f.region]) : null;
    const cats = f.categories?.length ? new Set(f.categories) : f.category && f.category !== "전체" ? new Set([f.category]) : null;
    const q = (f.search || "").toLowerCase();
    const last = f.date === "today" ? today : f.date === "week" ? addDays(today, 7) : f.date === "month" ? addDays(today, 30) : null;
    return rows.filter(e => {
        if (regions && !regions.has(e.region || "")) return false;
        if (cats && !cats.has(e.category || "")) return false;
        if (q && !(e.title || "").toLowerCase().includes(q)) return false;
        if (last) {
            // DB: event_date_end >= today AND event_date_start <= last (NULL 이면 걸러진다)
            if (e.event_date_end == null || e.event_date_end < today) return false;
            if (e.event_date_start == null || e.event_date_start > last) return false;
        }
        return true;
    });
}
