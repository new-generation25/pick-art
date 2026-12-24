// 공간 페이지의 «공간이 직접 알려 준 정보»를 서버에서 읽는다 (2026-12-23). 이 파일은 서버(페이지·라우트)에서만 부른다.
// 설문 표는 RLS 로 관리자만 읽는다. 공개해도 되는 칸만 돌려주는 DB 함수 public_venue_profile 을 익명 키로 부른다
// (운영자 12/23 «DB 함수로 바꿔» — 모든 권한을 가진 서비스 키를 웹 서버에 두지 않는다. 함수: supabase/migrations/20261224000000).
// 함수가 이미 공개 문항·동의·사진 동의(사진은 토큰 없는 공개 사본 이름만)·기타 public 으로 거르고, lib/venuePublic(순수 함수)이 한 번 더 고른다. 초대 토큰·연락처는 오지 않는다.
// 캐시: lib/publicCache.ts 의 cachedSpace(1시간, 태그 public-events 와 공간마다 venue:<id>).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import sentences from "@/content/venue_page_sentences.json";
import { SURVEY_V2 } from "./venueSurveyDefV2";
import { sameAddress } from "./venueSurveyReport";
import { applyEdits, buildVenueProfile, pickSurvey, type DisplayText, type InviteRow, type SentenceTable, type SpaceEdits, type SurveyRow, type VenueProfile } from "./venuePublic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let client: SupabaseClient | null | undefined;
function anonClient(): SupabaseClient | null {
    if (client !== undefined) return client;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    client = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
    return client;
}

/** 공간 페이지에 싣는 내용과, 공간이 직접 고칠 수 있는 페이지인지(open — 페이지를 원하지 않는 공간은 아니다, specs/036) */
export type SpaceInfo = { profile: VenueProfile | null; open: boolean; /** 고친 값의 판 번호. 저장할 때 같이 보내 그 사이 바뀌었는지 가린다 */ rev: number };
export async function readVenueProfile(venueId: string): Promise<VenueProfile | null> {
    return (await readSpace(venueId)).profile;
}

/** 그 장소에 이어진 설문 답에 공간이 고친 값을 얹은 공개용 내용. 없으면 null, 읽지 못하면 오류를 던진다(«설문 없음»이 1시간 캐시에 남지 않게, 2026-12-24) */
export async function readSpace(venueId: string): Promise<SpaceInfo> {
    if (!UUID.test(venueId)) return { profile: null, open: false, rev: 0 };
    const sb = anonClient();
    if (!sb) return { profile: null, open: false, rev: 0 };
    const [{ data, error }, ed] = await Promise.all([sb.rpc("public_venue_profile", { p_venue: venueId }), sb.rpc("public_space_edits", { p_venue: venueId })]);
    if (error || ed.error) throw new Error(`venue profile: ${(error || ed.error)?.message}`);
    const edit = (ed.data || {}) as { open?: boolean; rev?: number; data?: SpaceEdits };
    const d = (data || {}) as { invites?: InviteRow[]; surveys?: SurveyRow[]; venue_address?: string | null; display?: DisplayText | null; display_at?: string | null };
    const pick = pickSurvey(d.invites || [], d.surveys || []);
    const told = pick ? buildVenueProfile(SURVEY_V2, sentences as unknown as SentenceTable, pick.invite, pick.survey, d.display || null, d.display_at) : null;
    const prof = applyEdits(told, edit.data);
    const open = edit.open === true, rev = edit.rev || 0;
    if (!prof) return { profile: null, open, rev };
    // 공간이 적은 주소가 피카 좌표의 주소와 다르면(창원 블레이홀 12/23) 확인될 때까지 길찾기를 숨긴다 — 글 주소와 길찾기가 다른 곳을 가리키지 않게
    // 주소 칸을 비운 때는 비우기 전 주소로 본다(비웠다고 확인되지 않은 길찾기가 다시 나오지 않게)
    const addr = (p: VenueProfile | null) => p?.facts.find(f => f.label === "주소")?.value;
    const said = addr(prof) ?? addr(told);
    if (said && d.venue_address && !sameAddress(said, d.venue_address)) prof.hideRoute = true;
    return { profile: prof, open, rev };
}
