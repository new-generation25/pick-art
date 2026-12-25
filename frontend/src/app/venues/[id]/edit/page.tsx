import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SpaceGate } from "@/components/space-edit/SpaceGate";
import { cachedVenuePage } from "@/lib/publicCache";
import { readSpace } from "@/lib/venueProfileServer";

/** 공간이 자기 페이지를 고치는 화면 /venues/<id>/edit (specs/036). 지금 보이는 값을 캐시 없이 읽어 채운다. 권한은 화면이 DB 에 묻는다 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "내 공간 고치기 | 피카 pica", robots: { index: false, follow: false } };

export default async function SpaceEditPage({ params }: { params: Promise<{ id: string }> }) {
    const id = (await params).id;
    const page = await cachedVenuePage(id);
    if (!page) notFound();
    const { profile, rev } = await readSpace(id);
    return <SpaceGate venue={{ id: page.venue.id, name: page.venue.name, closedDays: page.venue.closed_days ?? null, region: page.venue.region ?? null, district: page.venue.district ?? null }} profile={profile} rev={rev} />;
}
