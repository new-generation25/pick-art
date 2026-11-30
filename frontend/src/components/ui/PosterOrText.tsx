"use client";

import { useEffect, useState } from "react";
import { needsTextPoster, posterSourceName, posterSrc, shortPeriod } from "@/lib/posters";

export type PosterEvent = {
    title: string;
    event_date_start?: string | null;
    event_date_end?: string | null;
    poster_image_url?: string | null;
    /** 목록 카드용 작은 포스터(events.poster_thumb_url). 상세(size="detail")에서는 쓰지 않는다 */
    poster_thumb_url?: string | null;
    poster_placeholder?: boolean | null;
    venue?: string | null;
    source?: string | null;
};

/**
 * 포스터 칸 (specs/014). 포스터가 없거나 «안내 그림»이면, 또는 이미지를 불러오지 못하면 글자 포스터를 그린다.
 * 글자 포스터에는 DB 의 날짜·제목·출처만 넣는다(헌장 I). 포스터가 없는 행사는 «포스터 없음»을 함께 적는다.
 */
export function PosterOrText({ event, size = "shelf", className = "", priority = false }: {
    event: PosterEvent;
    size?: "shelf" | "detail" | "row";
    className?: string;
    priority?: boolean;
}) {
    // 목록 카드는 작은 사본을 먼저 쓰고(운영자 2026-11-30 «작은 포스터부터»), 사본을 못 불러오면 원본으로 바꿔 다시 그린다
    const full = posterSrc(event.poster_image_url);
    const thumb = size !== "detail" && event.poster_thumb_url ? posterSrc(event.poster_thumb_url) : "";
    const [useFull, setUseFull] = useState(false);
    const url = thumb && !useFull ? thumb : full;
    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); setUseFull(false); }, [full, thumb]);

    const text = failed || needsTextPoster(event);
    const src = posterSourceName(event);
    const noPoster = !url || failed;
    // 날짜 글자 수에 따라 선반 칸에서 글자 크기를 줄인다(globals.css): «11.20–27» s · «11.28–12.05» m · 해를 넘기는 기간 l
    const period = shortPeriod(event.event_date_start, event.event_date_end);

    return (
        <div className={`pica-poster ${className}`} data-size={size}>
            {text ? (
                <div className="pica-textposter" aria-label={`${event.title} (포스터 대신 글자로 보임)`}>
                    <span className="tp-date" data-len={period.length <= 8 ? "s" : period.length <= 11 ? "m" : "l"}>{period}</span>
                    <span className="tp-title pica-clamp-3">{event.title}</span>
                    {src && <span className="tp-src">정보: {src}</span>}
                    {noPoster && <span className="tp-none">포스터 없음</span>}
                </div>
            ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    src={url}
                    alt={`${event.title} 포스터`}
                    loading={priority ? "eager" : "lazy"}
                    decoding="async"
                    onError={() => (url !== full ? setUseFull(true) : setFailed(true))}
                />
            )}
        </div>
    );
}
