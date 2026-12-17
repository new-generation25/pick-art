import type { Metadata } from "next";
import { SurveyApp } from "@/components/venue-survey/SurveyApp";
import { surveyStats } from "../stats";

// 공간별 설문 링크 (specs/033). 토큰으로 공간 이름·유형을 미리 채우고, 같은 링크로 이어서 답하거나 고친다.
// 토큰은 주소에만 있고 서버 렌더링에서 DB 를 읽지 않는다(읽기는 브라우저에서 get_venue_survey 함수로).
export const metadata: Metadata = {
    title: "공간 안내 설문 | 피카 pica",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
};
export const revalidate = 600;

export default async function VenueSurveyTokenPage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const ok = /^[A-Za-z0-9_-]{22,64}$/.test(token);
    return <SurveyApp token={ok ? token : "invalid"} stats={await surveyStats()} />;
}
