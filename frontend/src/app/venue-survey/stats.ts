import { cachedPublishedEvents } from "@/lib/publicCache";

/** 랜딩의 «지금 피카에 실린 행사 n건 · 공간 n곳» — 공개 중인 행사와 그 행사가 열리는 공간 수 (캐시된 목록에서 센다) */
export async function surveyStats(): Promise<{ events: number; venues: number } | null> {
    try {
        const events = await cachedPublishedEvents();
        const venues = new Set(events.map((e: { venue_id?: string | null }) => e.venue_id).filter(Boolean));
        return { events: events.length, venues: venues.size };
    } catch {
        return null;
    }
}
