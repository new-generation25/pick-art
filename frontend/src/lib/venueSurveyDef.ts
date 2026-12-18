// 공간 안내 설문 v1 문항 정의 (specs/033) — 지금 공개된 /venue-survey 가 쓴다.
// 2026-12-19 v2(판 2026-12-19, 7유형)가 src/content/venue_survey_items.json 을 차지해서 v1 은 그 앞 판을 따로 둔다:
// src/content/venue_survey_items_v1.json (판 2026-12-17b, DB 검사표 venue_survey_items 94문항과 같다).
// v2 가 공개되면 v1 화면과 이 파일을 함께 걷어 낸다. v2 정의는 ./venueSurveyDefV2.ts
import raw from "@/content/venue_survey_items_v1.json";
import type { SurveyDef } from "./venueSurvey";

export const SURVEY = raw as unknown as SurveyDef;
