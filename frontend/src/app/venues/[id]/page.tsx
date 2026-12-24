import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VenueProfilePage } from "@/components/venue/VenueProfilePage";
import { cachedSpace, cachedVenuePage as getVenuePage } from "@/lib/publicCache";
import { DEFAULT_OG_IMAGE } from "@/lib/site";
import { hasContent } from "@/lib/venuePublic";

/** 공간(장소) 페이지 /venues/<id> (specs/012, 디자인 계획 D4 → 2026-12-23 공간 페이지 시안). 좌표가 확인된 공개 장소만 */
interface Props { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const id = (await params).id;
    const page = await getVenuePage(id);
    if (!page) return { title: "찾을 수 없는 페이지 | 피카 pica", robots: { index: false } };
    const read = (await cachedSpace(id)).profile, profile = hasContent(read) ? read : null;   // 칸을 모두 비운 공간은 알려 준 것이 없는 공간과 같다
    const { venue, upcoming } = page;
    const where = [venue.region, venue.district].filter(Boolean).join(" ");
    const title = upcoming.length || !profile ? `${venue.name} 공연·전시 일정 ${upcoming.length}건 | 피카 pica` : `${venue.name} 찾아가는 길·처음 오시는 분께 | 피카 pica`;
    // 공간이 직접 쓴 소개(싣는 데 동의한 것)가 있으면 그것을 설명으로
    const about = (profile?.intro || profile?.oneline || "").replace(/\s+/g, " ").trim();
    const description = about ? (about.length > 150 ? `${about.slice(0, 149)}…` : about)
        : `${where ? `${where} ` : ""}${venue.name}에서 열리는 공연·전시·행사 ${upcoming.length}건과 지난 행사를 모았습니다.`;
    const url = `/venues/${venue.id}`;
    return {
        title, description, alternates: { canonical: url },
        // 다가오는 행사가 없어도 공간이 알려 준 정보가 있으면 검색에 나오게 한다
        ...(upcoming.length === 0 && !profile && { robots: { index: false, follow: true } }),
        openGraph: { title, description, url, type: "website", siteName: "피카 pica", locale: "ko_KR", images: [DEFAULT_OG_IMAGE.url] },
    };
}

export default async function VenuePage({ params }: Props) {
    const id = (await params).id;
    const page = await getVenuePage(id);
    if (!page) notFound();
    const { profile, open } = await cachedSpace(id);
    return <VenueProfilePage venue={page.venue} profile={profile} canEdit={open} upcoming={page.upcoming} past={page.past} hosts={page.hosts} />;
}
