"use client";

import "./stamps.css";
import { useState } from "react";
import { inkOf, monthDay, shortVenue } from "@/lib/stamps";

/**
 * 우표 한 장 (specs/035). picture 가 없거나 불러오지 못하면 제목·장소를 적은 글자 우표.
 * 이름은 둘레의 단추나 글이 읽어 주므로 그림은 읽지 않게 한다
 */
export function StampArt({ title, venue, day, picture, big = false, mark = true }: {
    title: string; venue: string | null; day: string; picture: string | null; big?: boolean; mark?: boolean;
}) {
    const [broken, setBroken] = useState<string | null>(null);
    return (
        <span className="pica-stamp" data-big={big} style={{ "--st-ink": inkOf(title) } as React.CSSProperties} aria-hidden>
            <span className="st-p"><span className="st-a">
                {picture && picture !== broken
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={picture} alt="" loading="lazy" decoding="async" onError={() => setBroken(picture)} />
                    : <span className="st-x"><b>{title}</b><span>{shortVenue(venue)}</span></span>}
            </span></span>
            {mark && (
                <svg className="st-m pica-num" viewBox="0 0 100 100">
                    <circle cx="50" cy="50" r="46" fill="#F4EFE6" fillOpacity=".93" stroke="#1E1A15" strokeWidth="3" />
                    <circle cx="50" cy="50" r="37" fill="none" stroke="#1E1A15" strokeWidth="1.5" />
                    <g textAnchor="middle" fill="#1E1A15" fontWeight="700">
                        <text x="50" y="36" fontSize="14">pica</text>
                        <text x="50" y="59" fontSize="24" letterSpacing="-.5">{monthDay(day)}</text>
                        <text x="50" y="75" fontSize="13" fontWeight="600">{day.slice(0, 4)}</text>
                    </g>
                </svg>
            )}
        </span>
    );
}
