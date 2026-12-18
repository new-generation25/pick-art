import type { Metadata } from "next";
import { SurveyApp } from "@/components/venue-survey/SurveyApp";
import type { TypeId } from "@/lib/venueSurvey";

// 공간 설문 운영자 미리보기 (2026-12-18 운영자 «2부화면 어디 있냐고», «링크주소로 열으라고»).
// /venue-survey/preview?part=1|2&type=theater|gallery|music|special — 로그인 없이 열리지만 DB 를 읽지도 쓰지도 않는다
// (보내기는 필수 칸 검사만 하고 저장하지 않는다. 초대 링크의 opened_at·통계에도 잡히지 않는다).
export const metadata: Metadata = {
    title: "공간 안내 설문 미리보기 | 피카 pica",
    robots: { index: false, follow: false },
};

const TYPES: TypeId[] = ["theater", "gallery", "music", "special"];

export default async function VenueSurveyPreviewPage({ searchParams }: { searchParams: Promise<{ part?: string; type?: string }> }) {
    const sp = await searchParams;
    const part = sp.part === "2" ? 2 : 1;
    const type = TYPES.includes(sp.type as TypeId) ? (sp.type as TypeId) : "theater";
    return <SurveyApp preview part={part} previewType={type} stats={null} />;
}
