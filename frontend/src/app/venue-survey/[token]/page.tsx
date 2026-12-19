import type { Metadata } from "next";
import { SurveyLiveV2 } from "@/components/venue-survey/SurveyLiveV2";
import { surveyStats } from "../stats";

// 공간별 설문 링크 (specs/033). 토큰으로 공간 이름·유형을 미리 채우고, 같은 링크로 이어서 답하거나 고친다.
// 토큰은 주소에만 있고 서버 렌더링에서 DB 를 읽지 않는다(읽기는 브라우저에서 get_venue_survey 함수로).
export const metadata: Metadata = {
    title: "공간 안내 설문 | 피카 pica",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
};
export const revalidate = 600;

// ?part=1 · ?part=2 로 그 부를 바로 연다(2부는 1부를 낸 뒤에만 — 안 냈으면 1부를 열고 안내). 2026-12-18 운영자 «링크주소로 열으라고»
export default async function VenueSurveyTokenPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ part?: string }> }) {
    const { token } = await params;
    const { part } = await searchParams;
    const ok = /^[A-Za-z0-9_-]{6,64}$/.test(token); // 2026-12-19 토큰 22자 → 6자(운영자 «6자로»)
    return <SurveyLiveV2 token={ok ? token : "invalid"} part={part === "2" ? 2 : part === "1" ? 1 : undefined} stats={await surveyStats()} />;
}
