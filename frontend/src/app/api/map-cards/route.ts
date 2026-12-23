// 홈 «지도로 보기»를 누를 때만 지도 시트의 행사 칸 자료를 준다 (2026-12-23 홈 무게, 운영자 «이번 주 묶음 1~4번 고쳐»).
// 예전에는 홈 HTML 에 지도용 행사 칸(300건 안팎)을 미리 실어 보냈다. 이제 홈은 {id, 장소, 오늘} 만 싣고, 누르면 여기서 받는다.
// DB 를 새로 읽지 않는다: 홈이 쓴 것과 같은 조건(filters)으로 공개 목록 캐시(1시간)를 부르므로 같은 캐시를 쓴다.
// 공개된 행사 정보만 돌려준다(홈 화면과 같은 내용).
import { NextResponse } from "next/server";
import { cachedPublishedEvents } from "@/lib/publicCache";
import { kidsInfo } from "@/lib/kids";
import { todayKST } from "@/lib/utils";
import { toShelfCard } from "@/lib/shelfCard";

const MAX_IDS = 600;
type Filters = Parameters<typeof cachedPublishedEvents>[0];

export async function POST(req: Request) {
    let body: { filters?: Record<string, unknown>; ids?: unknown };
    try { body = await req.json(); } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }); }
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, MAX_IDS) : [];
    if (!ids.length) return NextResponse.json({ cards: [] });
    // 홈이 만든 filters 와 같은 키만 받는다(캐시 키가 같아야 DB 를 다시 읽지 않는다)
    const f = (body.filters && typeof body.filters === "object" ? body.filters : {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined);
    const filters = {
        region: str(f.region), regions: list(f.regions), category: str(f.category), categories: list(f.categories),
        search: str(f.search), date: str(f.date), ended: str(f.ended),
    } as Filters;
    const rows = await cachedPublishedEvents(filters);
    const want = new Set(ids);
    const today = todayKST();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 공개 목록 행은 타입이 없다
    const cards = (rows as any[]).filter(e => want.has(e.id)).map(e => toShelfCard(e, today, kidsInfo(e).group === "target"));
    return NextResponse.json({ cards });
}
