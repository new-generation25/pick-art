import { needsTextPoster, posterSrc } from "@/lib/posters";
import type { StampEvent } from "@/lib/stamps";

/** 행사 한 줄에서 우표에 쓸 것만 (specs/035). 안내 그림이나 포스터 없는 행사는 thumb 이 null → 글자 우표 */
export const STAMP_EVENT_COLUMNS = "id,title,venue,region,category,event_date_start,event_date_end,poster_image_url,poster_thumb_url,poster_placeholder,venue_id";

export interface EventRow {
    id: string; title: string; venue?: string | null; region?: string | null; category?: string | null;
    event_date_start?: string | null; event_date_end?: string | null;
    poster_image_url?: string | null; poster_thumb_url?: string | null; poster_placeholder?: boolean | null; venue_id?: string | null;
}
export const stampThumb = (e: Pick<EventRow, "poster_image_url" | "poster_thumb_url" | "poster_placeholder">) =>
    needsTextPoster(e) ? null : posterSrc(e.poster_thumb_url || e.poster_image_url);

export function toStampEvent(e: EventRow): StampEvent {
    return {
        id: e.id, title: e.title, venue: e.venue || e.region || null, category: e.category ?? null,
        start: e.event_date_start ?? null, end: e.event_date_end ?? null, thumb: stampThumb(e), venueId: e.venue_id ?? null,
    };
}
