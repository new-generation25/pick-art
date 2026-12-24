"use client";

import Link from "next/link";
import { Check, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { PosterOrText } from "@/components/ui/PosterOrText";
import { shareUrl } from "@/lib/shareUrl";
import type { SpecialCard } from "@/lib/specialCard";
import { sendTrack } from "@/lib/track";
import type { SiteKind } from "@/lib/usageRules";

/** 특집·골라 줘(specs/034)가 함께 쓰는 조각: 숫자 세기, 행사로 가는 링크, 포스터, 공유 단추 */

/** 창 하나에 한 번만 센다 */
export function countSiteKindOnce(kind: SiteKind) {
    try {
        const key = `pica-site-${kind}`;
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
    } catch { /* 저장소를 못 쓰면 그냥 센다 */ }
    sendTrack({ t: "site", k: kind });
}

/** 화면을 열면 센다. 아무것도 그리지 않는다 */
export function SiteKindCounter({ kind }: { kind: SiteKind }) {
    useEffect(() => { countSiteKindOnce(kind); }, [kind]);
    return null;
}

/** 행사 상세로 가는 링크 + 들어간 수 */
export function EventLink({ id, kind, className, children }: { id: string; kind: SiteKind; className?: string; children: React.ReactNode }) {
    return (
        <Link href={`/events/${id}`} prefetch={false} onClick={() => sendTrack({ t: "site", k: kind })} className={`text-ink no-underline ${className || ""}`}>
            {children}
        </Link>
    );
}

export function CardPoster({ c, size = "shelf", priority = false }: { c: SpecialCard; size?: "shelf" | "row"; priority?: boolean }) {
    return (
        <PosterOrText size={size} priority={priority} event={{
            title: c.title, event_date_start: c.start, event_date_end: c.end, poster_image_url: c.imageUrl, poster_thumb_url: c.thumbUrl,
            poster_placeholder: c.placeholder, venue: c.venue, source: c.source,
        }} />
    );
}

/** 공유 단추. 주소에는 공유 이름표(share/link)와 어느 화면인지(campaign)를 붙인다 */
export function SharePill({ title, campaign, label = "공유하기", className }: { title: string; campaign: string; label?: string; className: string }) {
    const [state, setState] = useState<"" | "copied" | "manual">("");
    const [url, setUrl] = useState("");
    const share = async () => {
        const u = new URL(shareUrl(window.location.href));
        u.searchParams.set("utm_campaign", campaign);
        const href = u.toString();
        if (navigator.share) {
            try { await navigator.share({ title: `${title} | 피카`, url: href }); return; }
            catch (err) { if ((err as { name?: string } | null)?.name === "AbortError") return; }   // 공유 창을 닫은 것이면 끝낸다
        }
        try {
            await navigator.clipboard.writeText(href);
            setState("copied");
            setTimeout(() => setState(""), 2500);
        } catch { setUrl(href); setState("manual"); }
    };
    return (
        <>
            <button type="button" onClick={share} className={className}>
                {state === "copied" ? <Check size={17} aria-hidden /> : <Share2 size={17} aria-hidden />}
                <span aria-live="polite">{state === "copied" ? "링크를 복사했어요" : label}</span>
            </button>
            {state === "manual" && (
                <input readOnly value={url} aria-label="공유 주소" onFocus={e => e.currentTarget.select()} className="w-full rounded-xl border border-line bg-card px-3 py-2 text-[14px] text-ink" />
            )}
        </>
    );
}
