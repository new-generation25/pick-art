// 공간 안내 설문 v2 문항 정의 (판 2026-12-19). 원본은 docs/partner/venue_survey_items.json(콘텐츠 질 세션이 관리) —
// 고칠 때는 원본을 고친 뒤 이 복사본에 덮어쓴다(시험 src/lib/__tests__/venueSurveyV2.test.mjs 가 두 파일이 같은지 본다).
import raw from "@/content/venue_survey_items.json";
import type { SurveyDef } from "./venueSurveyV2";

export const SURVEY_V2 = raw as unknown as SurveyDef;
