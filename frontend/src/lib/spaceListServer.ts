// 공간 목록을 서버에서 읽는다 (2026-12-24). 이 파일은 서버(페이지·사이트맵)에서만 부른다.
// 전송량: 장소 목록 한 번, 설문에 답한 공간의 답을 공간마다 한 번 읽어 1시간 캐시한다. 행사는 홈과 같은 «공개 중 행사 전체» 캐시를 쓴다.
// 캐시 안에서는 읽지 못하면 오류를 던져 빠진 목록이 1시간 남지 않게 하고(그래서 오류를 삼키는 cachedSpace 를 부르지 않는다),
// 부르는 쪽은 null(목록 전체)·빈 목록(직접 알려 준 공간)을 받아 그 자리만 숨긴다.
import { unstable_cache } from "next/cache";
import { supabase } from "./supabase";
import { PUBLIC_TAG, cachedPublishedEvents } from "./publicCache";
import { readVenueProfile } from "./venueProfileServer";
import { hasContent } from "./venuePublic";
import { buildSpaces, type Space, type SpaceBase } from "./spaceList";

const opts = { revalidate: 3600, tags: [PUBLIC_TAG] };
/** DB 함수 public_space_list: 좌표가 확인된 장소. 페이지를 원하지 않는 공간은 빠져 있다 */
const allVenues = unstable_cache(async (): Promise<(SpaceBase & { told: boolean })[]> => {
    const { data, error } = await supabase.rpc("public_space_list");
    if (error) throw new Error(`space list: ${error.message}`);
    return (data || []) as (SpaceBase & { told: boolean })[];
}, ["space-list-venues"], opts);

type Told = { id: string; kind: string | null; oneline: string | null };
/** 설문 답이 페이지에 실제로 실리는 공간. 한 묶음으로 캐시한다(홈을 그릴 때마다 공간 수만큼 캐시를 읽지 않게) */
const toldRows = unstable_cache(async (): Promise<Told[]> => {
    const { data, error } = await supabase.rpc("public_space_list");
    if (error) throw new Error(`space list: ${error.message}`);
    const ids = ((data || []) as { id: string; told: boolean }[]).filter(v => v.told).map(v => v.id);
    const rows = await Promise.all(ids.map(async id => ({ id, p: await readVenueProfile(id) })));
    return rows.flatMap(({ id, p }) => (hasContent(p) && !p.byPica ? [{ id, kind: p.kind, oneline: p.oneline }] : []));
}, ["space-list-told"], opts);
/** 읽지 못하면 빈 목록 — 행사가 있는 공간은 그대로 보인다 */
export async function toldVenues(): Promise<Told[]> {
    try { return await toldRows(); } catch (e) { console.error("설문 공간", e instanceof Error ? e.message : e); return []; }
}

export async function loadSpaces(): Promise<Space[] | null> {
    try {
        const [venues, told, events] = await Promise.all([allVenues(), toldVenues(), cachedPublishedEvents()]);
        return buildSpaces(venues, new Map(told.map(t => [t.id, t])), events as { venue_id?: string | null }[]);
    } catch (e) {
        console.error("공간 목록", e instanceof Error ? e.message : e);
        return null;
    }
}
