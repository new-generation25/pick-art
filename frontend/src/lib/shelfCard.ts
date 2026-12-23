// 선반 칸 하나(ShelfCard)를 DB 행사 행에서 만든다 (specs/014): 날짜·장소·짧은 관람료·피카가 본 이유(사람이 쓴 값만).
// 홈 목록(HomeFeed)과 지도 시트가 누를 때 받는 자료(/api/map-cards)가 같은 모양을 쓰도록 한곳에 둔다(2026-12-23).
import type { ShelfCard } from "@/components/ui/Shelf";
import { isEndingSoon } from "./eventDetails";

/* eslint-disable @typescript-eslint/no-explicit-any -- 공개 목록 행(LIST_COLUMNS)은 타입이 없다(HomeFeed 와 같음) */
export const shortPrice = (e: any): string | null =>
    e.is_free ? "무료" : (typeof e.price_info === "string" && e.price_info.trim().length <= 18 ? e.price_info.trim() : null);

export function toShelfCard(e: any, today: string, kidMark: boolean): ShelfCard {
    return {
        id: e.id,
        title: e.title,
        category: e.category,
        subcategory: e.subcategory,
        start: e.event_date_start,
        end: e.event_date_end,
        venue: e.venue || e.region,
        imageUrl: e.poster_image_url,
        thumbUrl: e.poster_thumb_url,
        posterPlaceholder: e.poster_placeholder,
        source: e.source,
        price: shortPrice(e),
        note: typeof e.pica_note === "string" && e.pica_note.trim() ? e.pica_note.trim() : null,
        kidMark,
        endingSoon: isEndingSoon(e, today),
        isEnded: !!e.event_date_end && e.event_date_end < today,
    };
}
