// 수집 직후 자동 판별 — PC 정기 수집이 판별 대기 글을 보내면 Claude 판정만 돌려준다(specs/031 remote_screen.md).
// 운영자 2026-12-05 «수집 단계에서 충분히 검증하고 피카데이터로 가져와야지», 방식 «PC가 부르는 방식»(service role 키를 Vercel 에 두지 않음).
// 인증: 요청 머리 x-pica-secret == 환경 변수 SCREEN_SHARED_SECRET(없으면 503, 틀리면 401). 이 경로는 DB 에 쓰지 않는다 —
// 저장은 PC 가 collector/tools/screen_review.py 의 저장 검사로 한다. 공개 행사(events)만 공개 키로 읽는다(find_events 도구).
// 판별 지시문·모델은 관리자 화면 경로(/api/admin/screen)와 같다(lib/screenJudge). 서버 비밀값은 출력·기록하지 않는다.

import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type Anthropic from "@anthropic-ai/sdk";
import { checkSecret } from "@/lib/sharedSecret";
import { askScreen, claudeError } from "@/lib/screenJudge";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_ITEMS = 5;
const MAX_B64 = 6_800_000;   // base64 로 약 5MB
type C = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : "");
const KEYS = ["decision", "reason", "code", "dup_of", "title", "date_start", "date_end", "venue", "region", "category", "evidence"] as const;

function publicDb() {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", {
        auth: { persistSession: false, autoRefreshToken: false },
    });
}

function imageOf(b64: unknown): Anthropic.ImageBlockParam | null {
    const d = s(b64).replace(/^data:image\/\w+;base64,/, "").trim();
    if (!d || d.length > MAX_B64 || !/^[A-Za-z0-9+/=\s]+$/.test(d)) return null;
    const media = d.startsWith("iVBOR") ? "image/png" : d.startsWith("UklGR") ? "image/webp" : d.startsWith("R0lGOD") ? "image/gif" : "image/jpeg";
    return { type: "image", source: { type: "base64", media_type: media, data: d.replace(/\s/g, "") } };
}

export async function POST(request: Request) {
    const auth = checkSecret(request.headers.get("x-pica-secret"), process.env.SCREEN_SHARED_SECRET);
    if (auth === 503) return NextResponse.json({ error: "서버에 SCREEN_SHARED_SECRET 이 설정되지 않음" }, { status: 503 });
    if (auth === 401) return NextResponse.json({ error: "비밀값이 맞지 않음" }, { status: 401 });

    const body = await request.json().catch(() => null) as { today?: unknown; reject_examples?: unknown; items?: unknown } | null;
    const items = Array.isArray(body?.items) ? (body!.items as C[]) : [];
    if (!items.length) return NextResponse.json({ error: "items 가 없습니다" }, { status: 400 });
    if (items.length > MAX_ITEMS) return NextResponse.json({ error: `한 번에 ${MAX_ITEMS}건까지` }, { status: 400 });
    const today = /^20\d\d-\d\d-\d\d$/.test(s(body?.today)) ? s(body?.today) : new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const examples = (Array.isArray(body?.reject_examples) ? (body!.reject_examples as C[]) : []).slice(0, 80)
        .map(x => `- «${s(x.title).slice(0, 60)}»: ${s(x.text).slice(0, 200)}`).join("\n");

    const db = publicDb();
    const find = async (query: string) => {
        const q = query.replace(/[%_,()]/g, " ").trim().slice(0, 40);
        if (q.length < 2) return [];
        const { data } = await db.from("events").select("id,title,event_date_start,event_date_end,venue,region").eq("status", "PUBLISHED").ilike("title", `%${q}%`).limit(10);
        return data || [];
    };

    const results: C[] = [], errors: { id: string; error: string }[] = [];
    await Promise.all(items.map(async (it) => {
        const id = s(it.id);
        if (!id) { errors.push({ id: "", error: "id 가 없음" }); return; }
        const { poster_b64, ...item } = it;
        const image = imageOf(poster_b64);
        const intro = `오늘(한국 시각): ${today}\n\n운영자가 다른 글을 반려하며 남긴 사유(최근 것부터, 판별 기준):\n${examples || "(없음)"}\n\n판별할 글(JSON):\n${JSON.stringify(item, null, 1)}\n\n${image ? "포스터 그림을 함께 붙인다." : "포스터 그림 없음(받지 못했거나 없음)."}`;
        try {
            const d = await askScreen(intro, image, find);
            const out: C = { id };
            for (const k of KEYS) if (s(d[k]).trim()) out[k] = s(d[k]).trim();
            results.push(out);
        } catch (e) {
            errors.push({ id, error: claudeError(e) });
        }
    }));
    return NextResponse.json({ results, errors });
}
