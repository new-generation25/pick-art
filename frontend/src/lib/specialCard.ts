// 공개 목록 행 → 특집·골라 줘 화면이 쓰는 작은 모양 (specs/034). 설명 글은 넘기지 않는다(화면 자료를 가볍게).
import { kidsInfo } from "./kids";
import { shortPrice } from "./shelfCard";
import { areaOf, dayCell, period, placeName, type Area, type SpecialRow } from "./specials";

export type SpecialCard = {
    id: string; title: string; category: string; area: Area | null; place: string; period: string; day: string; sub: string;
    start: string | null; end: string | null; venue: string | null; source: string | null;
    imageUrl: string | null; thumbUrl: string | null; placeholder: boolean;
    price: string | null; free: boolean; kid: boolean; note: string | null;
};

/* eslint-disable @typescript-eslint/no-explicit-any -- 공개 목록 행(LIST_COLUMNS)은 타입이 없다(shelfCard 와 같음) */
export function toSpecialCard(e: any, today: string): SpecialCard {
    const venue = placeName(e.venue);
    return {
        id: e.id, title: e.title, category: e.category, area: areaOf(e.region),
        place: [e.region, venue].filter(Boolean).join(" · "), period: period(e as SpecialRow), ...dayCell(e as SpecialRow, today),
        start: e.event_date_start, end: e.event_date_end, venue: venue || e.region || null, source: e.source || null,
        imageUrl: e.poster_image_url || null, thumbUrl: e.poster_thumb_url || null, placeholder: !!e.poster_placeholder,
        price: shortPrice(e) || null, free: !!e.is_free, kid: kidsInfo(e).group === "target",
        note: (e.pica_note || "").trim() || null,
    };
}
