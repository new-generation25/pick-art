// 리플렛 제출 화면의 «이미지 자동인식» (운영자 2026-12-02 «'이미지 자동인식' 버튼 api로 연결해», «넣자마자 인식하도록»).
// 로그인한 사람이 고른 이미지(브라우저가 줄인 JPEG, base64)를 Claude 로 읽어 인쇄된 글자를 칸별로 돌려준다.
// 저장하지 않는다(이미지·읽은 글자 모두). 부른 기록만 leaflet_reads 에 남겨 한 사람 하루 20번으로 막는다.
// 제출 뒤 관리자 화면의 읽기(ai_result)는 지금처럼 예약 작업(collector/prompts/leaflet_read.md)이 한다.

import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
import { READ_DAILY_LIMIT, READ_SYSTEM, READ_TOOL, normalizeReading } from "@/lib/leafletRead";

export const maxDuration = 60;

const MODEL = "claude-opus-5-5";
const MAX_IMAGE = 3_700_000;   // base64 글자 수(5MB 를 넘지 않게)
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function userClient(token: string) {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", {
        global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false },
    });
}

function claudeError(e: unknown): string {
    if (e instanceof Anthropic.RateLimitError) return "지금 읽는 사람이 많아요. 잠시 뒤 다시 눌러 주세요.";
    return "이미지를 읽지 못했어요. 칸을 직접 적어 주셔도 됩니다.";
}

export async function POST(request: Request) {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const sb = userClient(token);
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });

    const body = await request.json().catch(() => ({})) as { image?: string; media_type?: string };
    const image = typeof body.image === "string" ? body.image.replace(/^data:[^,]+,/, "") : "";
    const mediaType = TYPES.has(body.media_type || "") ? body.media_type as "image/jpeg" | "image/png" | "image/webp" : "image/jpeg";
    if (!image || !/^[A-Za-z0-9+/=]+$/.test(image)) return NextResponse.json({ error: "이미지가 없어요" }, { status: 400 });
    if (image.length > MAX_IMAGE) return NextResponse.json({ error: "이미지가 너무 커요" }, { status: 413 });

    // 하루 횟수: 지난 24시간 안에 부른 수(본인 줄만 보인다)
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await sb.from("leaflet_reads").select("id", { count: "exact", head: true }).gte("created_at", since);
    if ((count ?? 0) >= READ_DAILY_LIMIT) return NextResponse.json({ error: `자동인식은 하루 ${READ_DAILY_LIMIT}번까지예요. 칸을 직접 적어 주세요.` }, { status: 429 });
    const { error: logErr } = await sb.from("leaflet_reads").insert({ user_id: user.id });
    if (logErr) return NextResponse.json({ error: "지금은 자동인식을 쓸 수 없어요. 칸을 직접 적어 주세요." }, { status: 503 });

    try {
        const client = new Anthropic({ timeout: 50_000, maxRetries: 1 });
        // Opus 5.5 는 도구를 강제(tool_choice tool·any)하면 400 이라 auto + 지시문으로 부른다(strict 로 모양은 보장)
        const messages: Anthropic.MessageParam[] = [{
            role: "user", content: [
                { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
                { type: "text", text: "이 리플렛·포스터에 인쇄된 글자를 칸별로 옮겨 submit_reading 도구로 내 주세요." },
            ],
        }];
        let call: Anthropic.ToolUseBlock | undefined;
        for (let turn = 0; turn < 2 && !call; turn++) {
            const msg = await client.messages.create({
                model: MODEL, max_tokens: 4000, system: READ_SYSTEM, output_config: { effort: "low" }, tools: [READ_TOOL], messages,
            });
            call = msg.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === READ_TOOL.name);
            if (call || msg.stop_reason === "refusal") break;
            messages.push({ role: "assistant", content: msg.content }, { role: "user", content: "결과를 submit_reading 도구로 내 주세요." });
        }
        const reading = normalizeReading(call?.input);
        if (!reading) return NextResponse.json({ error: "이미지를 읽지 못했어요. 칸을 직접 적어 주셔도 됩니다." }, { status: 502 });
        return NextResponse.json({ reading });
    } catch (e) {
        return NextResponse.json({ error: claudeError(e) }, { status: 502 });
    }
}
