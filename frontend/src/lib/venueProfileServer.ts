// 공간 페이지의 «공간이 직접 알려 준 정보»를 서버에서 읽는다 (2026-12-23). 이 파일은 서버(페이지·라우트)에서만 부른다.
// 설문 표는 RLS 로 관리자만 읽는다. 공개해도 되는 칸만 돌려주는 DB 함수 public_venue_profile 을 익명 키로 부른다
// (운영자 12/23 «DB 함수로 바꿔» — 모든 권한을 가진 서비스 키를 웹 서버에 두지 않는다. 함수: supabase/migrations/20261224000000).
// 함수가 이미 공개 문항·동의·사진 동의·기타 public 으로 거르고, lib/venuePublic(순수 함수)이 한 번 더 고른다. 초대 토큰·연락처는 오지 않는다.
// 캐시: lib/publicCache.ts 의 cachedVenueProfile(1시간, 태그 public-events).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import sentences from "@/content/venue_page_sentences.json";
import { SURVEY_V2 } from "./venueSurveyDefV2";
import { sameAddress } from "./venueSurveyReport";
import { buildVenueProfile, pickSurvey, type InviteRow, type SentenceTable, type SurveyRow, type VenueProfile } from "./venuePublic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const VENUE_PHOTO_BUCKET = "venue-survey-photos";

let client: SupabaseClient | null | undefined;
function anonClient(): SupabaseClient | null {
    if (client !== undefined) return client;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    client = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
    return client;
}

/** 그 장소에 이어진 설문 답 → 공개용 내용. 없거나 읽지 못하면 null */
export async function getVenueProfile(venueId: string): Promise<VenueProfile | null> {
    if (!UUID.test(venueId)) return null;
    const sb = anonClient();
    if (!sb) return null;
    const { data, error } = await sb.rpc("public_venue_profile", { p_venue: venueId });
    if (error) { console.error("venue profile", error.message); return null; }
    const d = (data || {}) as { invites?: InviteRow[]; surveys?: SurveyRow[]; venue_address?: string | null };
    const pick = pickSurvey(d.invites || [], d.surveys || []);
    const prof = pick ? buildVenueProfile(SURVEY_V2, sentences as unknown as SentenceTable, pick.invite, pick.survey) : null;
    if (!prof) return null;
    // 공간이 적은 주소가 피카 좌표의 주소와 다르면(창원 블레이홀 12/23) 확인될 때까지 길찾기를 숨긴다 — 글 주소와 길찾기가 다른 곳을 가리키지 않게
    const said = prof.facts.find(f => f.label === "주소")?.value;
    if (said && d.venue_address && !sameAddress(said, d.venue_address)) prof.hideRoute = true;
    return prof;
}

/** 비공개 저장소 사진의 짧은 서명 주소 */
export async function signVenuePhoto(path: string, seconds: number): Promise<string | null> {
    const sb = anonClient();
    if (!sb) return null;
    // 사용 동의한 사진만 익명으로 서명할 수 있다(저장소 정책 venue_survey_photos_public_read)
    const { data, error } = await sb.storage.from(VENUE_PHOTO_BUCKET).createSignedUrl(path, seconds);
    if (error) { console.error("venue photo sign", error.message); return null; }
    return data?.signedUrl ?? null;
}
