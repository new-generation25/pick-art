// 공간 페이지의 «공간이 직접 알려 준 정보»를 서버에서 읽는다 (2026-12-23). 이 파일은 서버(페이지·라우트)에서만 부른다.
// venue_survey_invites·venue_surveys 는 RLS 로 관리자만 읽으므로 익명 키로는 못 읽는다 → 서버 전용 비밀값 SUPABASE_SERVICE_ROLE_KEY 로 읽고,
// 공개해도 되는 칸만 lib/venuePublic(순수 함수)이 골라 화면에 넘긴다. 비공개 칸(contact_private·respondent)은 select 하지 않는다.
// 비밀값이 없으면(로컬·미설정) 설문 내용 없이 지금처럼 행사만 보인다.
// 캐시: lib/publicCache.ts 의 cachedVenueProfile(1시간, 태그 public-events). 쓰는 칸만 select 한다(전송량).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import sentences from "@/content/venue_page_sentences.json";
import { SURVEY_V2 } from "./venueSurveyDefV2";
import { sameAddress } from "./venueSurveyReport";
import { buildVenueProfile, pickSurvey, type InviteRow, type SentenceTable, type SurveyRow, type VenueProfile } from "./venuePublic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const VENUE_PHOTO_BUCKET = "venue-survey-photos";

let client: SupabaseClient | null | undefined;
function serviceClient(): SupabaseClient | null {
    if (typeof window !== "undefined") return null;
    if (client !== undefined) return client;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    client = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
    return client;
}

/** 그 장소에 이어진 설문 답 → 공개용 내용. 없거나 읽지 못하면 null */
export async function getVenueProfile(venueId: string): Promise<VenueProfile | null> {
    if (!UUID.test(venueId)) return null;
    const sb = serviceClient();
    if (!sb) return null;
    const inv = await sb.from("venue_survey_invites").select("token,handle,source,target_name,prefill,no_page_note,revoked").eq("venue_id", venueId).limit(20);
    if (inv.error) { console.error("venue profile invites", inv.error.message); return null; }
    const invites = (inv.data || []) as InviteRow[];
    const toks = invites.map(i => i.token).filter(t => /^[A-Za-z0-9_-]{1,64}$/.test(t));
    let q = sb.from("venue_surveys").select("invite_token,venue_id,type,answers,confirm,photos,photo_consent,photo_meta,extra,self_name,self_insta,part1_at,part2_at").not("part1_at", "is", null);
    // 초대 링크로 답한 응답은 venue_surveys.venue_id 가 비어 있을 수 있다(제이작업실·봄날의책방) — 초대 토큰으로도 찾는다
    q = toks.length ? q.or(`venue_id.eq.${venueId},invite_token.in.(${toks.join(",")})`) : q.eq("venue_id", venueId);
    const sv = await q.order("part1_at", { ascending: false }).limit(10);
    if (sv.error) { console.error("venue profile surveys", sv.error.message); return null; }
    const pick = pickSurvey(invites, (sv.data || []) as SurveyRow[]);
    const prof = pick ? buildVenueProfile(SURVEY_V2, sentences as unknown as SentenceTable, pick.invite, pick.survey) : null;
    if (!prof) return null;
    // 공간이 적은 주소가 피카 좌표의 주소와 다르면(창원 블레이홀 12/23) 확인될 때까지 길찾기를 숨긴다 — 글 주소와 길찾기가 다른 곳을 가리키지 않게
    const said = prof.facts.find(f => f.label === "주소")?.value;
    if (said) {
        const { data: v } = await sb.from("venues").select("address").eq("id", venueId).maybeSingle();
        const known = (v as { address?: string | null } | null)?.address;
        if (known && !sameAddress(said, known)) prof.hideRoute = true;
    }
    return prof;
}

/** 비공개 저장소 사진의 짧은 서명 주소 */
export async function signVenuePhoto(path: string, seconds: number): Promise<string | null> {
    const sb = serviceClient();
    if (!sb) return null;
    const { data, error } = await sb.storage.from(VENUE_PHOTO_BUCKET).createSignedUrl(path, seconds);
    if (error) { console.error("venue photo sign", error.message); return null; }
    return data?.signedUrl ?? null;
}
