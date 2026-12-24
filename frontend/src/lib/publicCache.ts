// 공개 화면(홈·지역·행사 상세·장소·단체)이 서버에서 읽는 행사 자료를 5분 동안 재사용한다(Next.js 데이터 캐시).
// 왜: 2026-12-16 Supabase 무료 한도(데이터 전송량) 초과 메일. 접속 로그(12/16)를 보니 사이트 서버가 화면을 그릴 때마다
// Supabase 를 다시 읽어 하루 약 4.8만 건 — 새벽 검색 로봇 방문이 몰리면 «부산 진행 중 행사 전체(약 580KB)»만 하루 2,984번 읽었다.
// 운영자 2026-12-17 «1~4 진행», «내가 관리하는데에 문제가 생기지는 않지? 업데이트가 느린다던지»:
//   관리자 화면(/admin)은 이 캐시를 쓰지 않고 늘 DB 를 바로 읽는다. 공개 화면에서 관리자가 고치면(행사 상세의 관리자 칸)
//   /api/revalidate-public 이 이 캐시를 바로 비운다. 수집기·공개 판단으로 새로 공개된 행사는 공개 화면에 최대 5분 뒤 보인다.
// 이 파일은 서버(페이지·라우트)에서만 부른다. 브라우저 쪽 코드는 lib/supabase.ts 를 그대로 쓴다.

import { unstable_cache } from "next/cache";
import { getDistrictVenueIds, getEventById, getPublishedEvents, getVenueInfo, supabase } from "./supabase";
import { readAll } from "./readAll";
import { STAMP_EVENT_COLUMNS, toStampEvent, type EventRow } from "./stampEvent";
import { getEventOrgs, getOrgPage, getVenuePage } from "./places";
import { readSpace, type SpaceInfo } from "./venueProfileServer";
import { filterPublished, type PublicListFilters } from "./publicListFilter";
import { todayKST } from "./utils";

/** 공개 행사 캐시의 표시 — /api/revalidate-public 이 이것으로 비운다 */
export const PUBLIC_TAG = "public-events";
/** 재사용 시간(초) */
export const PUBLIC_TTL = 300;

// 공개 목록(홈·지역·상세의 같은 지역 행사)은 1시간(2026-12-22 전송량, 운영자 «고쳐»): 로봇이 쉬지 않고 들어와 5분 캐시로는
// «부산 진행 중 행사 전체»를 하루 247번(한도 288번) 다시 읽었다. 관리자가 고치면 /api/revalidate-public 이 바로 비운다.
// 수집기·공개 판단으로 새로 공개된 행사는 목록에 최대 1시간 뒤 보인다
const listOpts = { revalidate: 3600, tags: [PUBLIC_TAG] };
// 2026-12-23 전송량: 지역·분야·기간마다 따로 캐시하던 것을 «공개 중 행사 전체» 하나(하루·종료 포함 여부로만 나눔)로 캐시하고
// 조건은 메모리에서 건다(lib/publicListFilter). 예전에는 열쇠 20가지 넘게 따로 DB 를 읽어 11시간에 192번(약 28MB)이었다.
// 열쇠에 오늘 날짜를 넣어 자정이 지나면 새로 읽는다(예전에는 자정 뒤 최대 1시간 어제 기준 목록)
const publishedAll = unstable_cache(
    async (_today: string, ended: "0" | "1") => getPublishedEvents(ended === "1" ? { ended: "1" } : undefined),
    ["published-events-all"], listOpts);
export async function cachedPublishedEvents(filters?: PublicListFilters) {
    const today = todayKST();
    return filterPublished(await publishedAll(today, filters?.ended === "1" ? "1" : "0"), filters, today);
}
// 행사 상세(행사 한 건·장소 정보·단체)도 1시간(2026-12-23 전송량, 운영자 «고쳐»): 12/23 04~10시 KST 로봇이 상세 526곳을
// 6시간에 걸쳐 평균 9번씩 돌아, 5분 캐시가 매번 지나 있어 행사 단건 4,741번·단체 4,643번·장소 4,018번을 다시 읽었다.
// 관리자가 고치면 /api/revalidate-public 이 바로 비운다. 관리자 화면을 거치지 않은 변경은 상세에 최대 1시간 뒤 보인다
const detailOpts = { revalidate: 3600, tags: [PUBLIC_TAG] };
export const cachedEventById = unstable_cache(getEventById, ["event-by-id"], detailOpts);
export const cachedVenueInfo = unstable_cache(getVenueInfo, ["venue-info"], detailOpts);
export const cachedEventOrgs = unstable_cache(getEventOrgs, ["event-orgs"], detailOpts);
// 장소·단체 페이지는 1시간(2026-12-19 전송량): 로봇이 장소 176곳을 하루 수십 번씩 돌아 5분 캐시로도 하루 4천 번 넘게 DB 를 읽었다.
// 관리자가 고치면 /api/revalidate-public 이 바로 비운다. 수집기가 새로 공개한 행사는 장소·단체 페이지에 최대 1시간 뒤 보인다
const placeOpts = { revalidate: 3600, tags: [PUBLIC_TAG] };
export const cachedVenuePage = unstable_cache(getVenuePage, ["venue-page"], placeOpts);
export const cachedOrgPage = unstable_cache(getOrgPage, ["org-page"], placeOpts);
// 공간 페이지의 «공간이 직접 알려 준 정보»(설문 답, 2026-12-23)도 같은 1시간·같은 태그
// 읽지 못한 때는 캐시에 담지 않고 그 요청에서만 null(행사만 보임)로 바꾼다(2026-12-24)
// 공간마다 표시를 하나 더 달아, 공간이 고쳤을 때 그 공간만 비운다(/api/space/refresh, specs/036)
export const venueTag = (id: string) => `venue:${id.toLowerCase()}`;
export async function cachedSpace(id: string): Promise<SpaceInfo> {
    try { return await unstable_cache(readSpace, ["venue-space"], { ...placeOpts, tags: [PUBLIC_TAG, venueTag(id)] })(id); }
    catch (e) { console.error("공간 안내", e instanceof Error ? e.message : e); return { profile: null, open: false, rev: 0 }; }
}

// 우표첩(specs/035): 공개 중인 행사 번호 앞 8자리(한 벌, 1시간), 같은 장소에서 끝난 행사(장소마다, 1시간). 못 읽으면 캐시에 담지 않는다
export const cachedLivePrefixes = unstable_cache(async () => {
    const { data, error } = await readAll<{ id: string }>((a, b) => supabase.from("events").select("id").eq("status", "PUBLISHED").order("id").range(a, b));
    if (error) throw new Error(error);
    return data.map(e => e.id.slice(0, 8)).join("");
}, ["stamps-live"], detailOpts);
const pastAt = unstable_cache(async (venueId: string, today: string) => {
    const { data, error } = await supabase.from("events").select(STAMP_EVENT_COLUMNS).eq("status", "PUBLISHED").eq("venue_id", venueId).lt("event_date_end", today).order("event_date_end", { ascending: false }).order("id").limit(4);
    if (error) throw new Error(error.message);
    return (data as EventRow[]).map(toStampEvent);
}, ["stamps-past-at"], placeOpts);
export async function cachedPastAt(venueId: string) {
    try { return await pastAt(venueId, todayKST()); } catch { return []; }
}

// Set 은 캐시에 그대로 담기지 않아 목록으로 담고 꺼낼 때 Set 으로 바꾼다
const districtIds = unstable_cache(async (district: string) => [...(await getDistrictVenueIds(district))], ["district-venue-ids"], listOpts);
export async function cachedDistrictVenueIds(district: string): Promise<Set<string>> {
    return new Set(await districtIds(district));
}
