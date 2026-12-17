// 공간 안내 설문 문항 정의 (specs/033). 원본은 docs/partner/venue_survey_items.json — 고칠 때는 원본을 고친 뒤 이 복사본에 덮어쓴다
// (시험 src/lib/__tests__/venueSurvey.test.mjs 가 두 파일이 같은지 본다). DB 검사표(venue_survey_items)도 collector/tools/venue_survey_seed.py items 로 맞춘다.
import raw from "@/content/venue_survey_items.json";
import type { SurveyDef } from "./venueSurvey";

export const SURVEY = raw as unknown as SurveyDef;
