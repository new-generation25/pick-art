import type { Metadata } from "next";
import { StampBook } from "@/components/stamps/StampBook";
import { cachedPublishedEvents } from "@/lib/publicCache";
import { toStampEvent } from "@/lib/stampEvent";
import { todayKST } from "@/lib/utils";

// 우표첩 (specs/035). 사람마다 다른 화면이라 검색에 올리지 않는다. 서버는 «요즘 끝난 무대»만 넣어 주고 우표는 브라우저가 읽는다
export const metadata: Metadata = { title: "우표첩 | 피카 pica", description: "본 공연과 전시를 우표로 모아요.", robots: { index: false }, alternates: { canonical: "/stamps" } };
export const dynamic = "force-dynamic";

export default async function StampsPage() {
    const today = todayKST(), seen = new Set<string>();
    // 끝난 지 얼마 안 된 공연·전시부터, 같은 곳은 한 번만
    const recent = (await cachedPublishedEvents({ ended: "1" }))
        .filter(e => (e.category === "공연" || e.category === "전시") && e.event_date_end && e.event_date_end < today)
        .sort((a, b) => b.event_date_end.localeCompare(a.event_date_end) || a.id.localeCompare(b.id))
        .filter(e => { const v = e.venue || e.id; if (seen.has(v)) return false; seen.add(v); return true; })
        .slice(0, 6).map(toStampEvent);
    return <StampBook recent={recent} />;
}
