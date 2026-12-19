import type { Metadata } from "next";
import { SurveyLiveV2 } from "@/components/venue-survey/SurveyLiveV2";
import { surveyStats } from "./stats";

// 공간 안내 설문 랜딩 (specs/033). 로그인 없이 연다. 메뉴·사이트맵에 넣지 않고 검색 로봇도 막는다(robots.ts).
export const metadata: Metadata = {
    title: "공간 안내 설문 | 피카 pica",
    description: "부산·경남의 작은 극장·갤러리·음악 공간·문화공간에 묻는 이용 안내 설문이에요.",
    robots: { index: false, follow: false },
};
export const revalidate = 600;

export default async function VenueSurveyPage() {
    return <SurveyLiveV2 stats={await surveyStats()} />;   // 2026-12-19 v2 공개 전환(«우리 공간도 답하기»도 v2 로)
}
