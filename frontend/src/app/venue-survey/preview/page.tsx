import type { Metadata } from "next";
import { PreviewV2 } from "@/components/venue-survey/PreviewV2";

// 공간 안내 설문 v2 운영자 미리보기 (2026-12-19 운영자 «실제 페이지로 만들고 내가 볼수 있게만 권한을 주면되잖아 임시적으로»,
// «그래야 실제 화면처럼 볼 수 있지»). 관리자 로그인일 때만 열린다 — 12/18 판(v1 미리보기)은 로그인 없이 열렸다.
// /venue-survey/preview?type=<7유형>&part=1|2&link=venue|public
//  - 유형마다 표본 공간 하나의 사전조사 값(venue_survey_invites.prefill, 관리자만 읽음)으로 «개요 한 장»을 채운다
//  - 보내기는 검사만 하고 저장하지 않는다
export const metadata: Metadata = {
    title: "공간 안내 설문 미리보기 | 피카 pica",
    robots: { index: false, follow: false },
};

export default async function VenueSurveyPreviewPage({ searchParams }: { searchParams: Promise<{ part?: string; type?: string; link?: string }> }) {
    const sp = await searchParams;
    return <PreviewV2 part={sp.part === "2" ? 2 : 1} type={sp.type || ""} link={sp.link === "public" ? "public" : "venue"} />;
}
