// 수집 글 «판별»을 서버의 Claude API 로 한다(specs/031 B, 운영자 2026-12-05 «py로 잘 걸러지지 않는 부분이 있고 … api를 사용해»).
// 정기 수집이 넣은 새 대기함 글은 «판별 대기»(review_bucket=screen)에 있다. 지금까지는 PC 의 Claude 예약 회차가
// collector/tools/screen_review.py 로 판별해 회차가 늦거나 토큰이 없으면 멈췄다. 이 경로는 관리자 화면이 부른다:
//   list  — 판별 대기 글 id(오래된 것부터 30건)와 전체 수
//   judge — 글 하나를 Claude 가 본문·포스터를 읽고 event·reject·duplicate 로 정해 저장한다
// 판별 기준은 collector/prompts/screen_review.md, 저장 검사·반영은 lib/publishRules.ts(= screen_review.py validate·apply_one).
// 운영자가 대기함에서 반려하며 남긴 사유(최근 것)를 함께 준다 — 규칙을 코드에 한 줄씩 더하지 않고 판단에 쌓인다.
// DB 는 부른 관리자의 로그인 토큰으로 쓴다(RLS). 서버 비밀값은 ANTHROPIC_API_KEY 하나뿐이고 출력·기록하지 않는다.
// 부산 공공 누리집·다봄에는 접속하지 않는다(포스터 주소가 그쪽이면 받지 않는다).

import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
import { isHeld, isPrivateUrl, titleSimilarity } from "@/lib/urlIntake";
import { loose, operatorNotes, similar, todayKST } from "@/lib/autoJudge";
import { applyScreen, type Ev, type RawRow } from "@/lib/publishRules";
import { askScreen, claudeError } from "@/lib/screenJudge";

export const runtime = "nodejs";
export const maxDuration = 180;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MAX_IMAGE = 3_700_000;
const LIST = 30;
const COLS = "id,status,source,source_url,content,image_urls,collected_at";
const place = (v: string) => v.replace(/\([^)]*\)|@\S+/g, "").replace(/[^0-9a-zA-Z가-힣]/g, "").toLowerCase().slice(0, 6);
type C = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : "");

function admin(token: string) {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", {
        global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false },
    });
}

async function screenRows(sb: SupabaseClient): Promise<{ id: string; collected_at: string | null }[]> {
    const out: { id: string; collected_at: string | null }[] = [];
    for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from("raw_posts").select("id,collected_at").eq("status", "REVIEW").eq("content->>review_bucket", "screen").order("id").range(from, from + 999);
        if (error) throw new Error(`판별 대기 글을 읽지 못함: ${error.message}`);
        out.push(...((data || []) as { id: string; collected_at: string | null }[]));
        if (!data || data.length < 1000) return out.sort((a, b) => s(a.collected_at).localeCompare(s(b.collected_at)));
    }
}

/** 운영자가 반려하며 남긴 사유(최근 60개) — 세션·Claude·수집기 반려는 뺀다 */
async function operatorRejects(sb: SupabaseClient): Promise<{ title: string; reason: string }[]> {
    const { data } = await sb.from("raw_posts").select("content->title,content->rejected_reason,content->rejected_comment,content->rejected_by,content->rejected_at")
        .eq("status", "REJECTED").not("content->rejected_at", "is", null).order("collected_at", { ascending: false }).limit(1500);
    return ((data || []) as C[])
        .filter(r => s(r.rejected_by) && !/^(claude|collector|세션|session)/i.test(s(r.rejected_by)) && (s(r.rejected_comment) || s(r.rejected_reason)))
        .sort((a, b) => s(b.rejected_at).localeCompare(s(a.rejected_at))).slice(0, 60)
        .map(r => ({ title: s(r.title).slice(0, 60), reason: (s(r.rejected_comment) || s(r.rejected_reason)).slice(0, 160) }));
}

async function posterImage(r: RawRow): Promise<Anthropic.ImageBlockParam | null> {
    const a = (r.content?.ai_suggestion || {}) as C;
    for (const u of [...(r.image_urls || []), s(a.poster_url)]) {
        if (!/^https?:\/\//.test(u) || isHeld(u) || isPrivateUrl(u)) continue;
        try {
            const res = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
            if (!res.ok) continue;
            const type = (res.headers.get("content-type") || "").split(";")[0].trim();
            const b = new Uint8Array(await res.arrayBuffer());
            if (b.length < 1000 || !["image/jpeg", "image/png", "image/gif", "image/webp"].includes(type)) continue;
            if (b.length > MAX_IMAGE) return { type: "image", source: { type: "url", url: u } };
            return { type: "image", source: { type: "base64", media_type: type as "image/jpeg", data: Buffer.from(b).toString("base64") } };
        } catch { continue; }
    }
    return null;
}

async function findEvents(sb: SupabaseClient, query: string) {
    const q = query.replace(/[%_,()]/g, " ").trim().slice(0, 40);
    if (q.length < 2) return [];
    const { data } = await sb.from("events").select("id,title,event_date_start,event_date_end,venue,region,status").ilike("title", `%${q}%`).limit(10);
    return data || [];
}

async function standing(sb: SupabaseClient): Promise<Set<string>> {
    // 상시 동의 계정만 받는다(12/23: 전체를 .limit(3000) 으로 읽어 1,000행에서 끊겼다 — 1,390곳)
    const { data } = await sb.from("whitelist").select("value,score_detail,consent").or("consent.eq.standing,score_detail.ilike.%상시동의:%").limit(1000);
    const out = new Set<string>();
    for (const w of (data || []) as C[]) {
        const consent = s(w.consent) || "none";
        if (consent === "standing" || (consent === "none" && s(w.score_detail).includes("상시동의:"))) {
            const m = /instagram\.com\/([A-Za-z0-9._]+)/i.exec(s(w.value));
            if (m) out.add("@" + m[1].toLowerCase());
        }
    }
    return out;
}

async function judge(sb: SupabaseClient, id: string) {
    const { data: cur } = await sb.from("raw_posts").select(COLS).eq("id", id).maybeSingle();
    const row = cur as (RawRow & { collected_at?: string }) | null;
    if (!row || row.status !== "REVIEW" || row.content?.review_bucket !== "screen") return { result: "skipped", note: "판별 대기가 아님(그사이 옮겨짐)" };
    const c = row.content || {};
    const a = (c.ai_suggestion || {}) as C;
    const today = todayKST();
    const start = s(a.date_start), end = s(a.date_end) || start;
    const iso = (v: string) => /^20\d\d-\d\d-\d\d$/.test(v);
    let dups: C[] = [];
    if (iso(start)) {
        const { data: ev } = await sb.from("events").select("id,title,event_date_start,event_date_end,venue").lte("event_date_start", end).gte("event_date_end", start).limit(1000);
        const t = loose(s(c.title));
        const pick = (e: C, why?: string) => ({ id: e.id, title: e.title, start: e.event_date_start, end: e.event_date_end, venue: e.venue, ...(why ? { why } : {}) });
        dups = (ev || []).filter(e => similar(t, loose(s(e.title))) || titleSimilarity(s(c.title), s(e.title)) >= 0.8).slice(0, 5).map(e => pick(e));
        // 같은 장소에서 기간이 겹치는 공개 행사(why «같은 장소·기간», auto_judge.dup_candidates 0d5f1ad): 사람 판단으로 보내지 않고 여기서 견준다
        const pl = place(s(a.venue));
        if (pl.length >= 3) {
            const seen = new Set(dups.map(x => x.id));
            dups.push(...(ev || []).filter(e => !seen.has(e.id) && place(s(e.venue)) === pl).slice(0, 3).map(e => pick(e, "같은 장소·기간")));
        }
    }
    const keep = ["date_start", "date_end", "region", "venue", "time", "price", "category", "account", "author", "role", "posted_at"];
    const item = {
        id: row.id, title: s(c.title), text: s(c.description).slice(0, 3000), source: row.source, source_url: row.source_url,
        ai_suggestion: Object.fromEntries(keep.filter(k => a[k]).map(k => [k, a[k]])),
        review_note: c.review_note ?? null, operator_comments: operatorNotes(c),
        checks: { ended: iso(end) && end < today, has_dates: iso(start) && iso(s(a.date_end)), dup_candidates: dups },
    };
    const [rejects, image] = await Promise.all([operatorRejects(sb), posterImage(row)]);
    const intro = `오늘(한국 시각): ${today}\n\n운영자가 다른 글을 반려하며 남긴 사유(최근 것부터, 판별 기준):\n${rejects.map(x => `- «${x.title}»: ${x.reason}`).join("\n") || "(없음)"}\n\n판별할 글(JSON):\n${JSON.stringify(item, null, 1)}\n\n${image ? "포스터 그림을 함께 붙인다." : "포스터 그림 없음(받지 못했거나 없음)."}`;
    const d = await askScreen(intro, image, q => findEvents(sb, q));

    // 저장 직전에 최신 줄과 공개 행사를 다시 읽어 반영한다
    const { data: fresh } = await sb.from("raw_posts").select(COLS).eq("id", id).maybeSingle();
    const st = d.date_start || start;
    const { data: evs } = await sb.from("events").select("id,title,event_date_start,event_date_end,venue,region,original_url,insta_post_url")
        .gte("event_date_end", iso(st) && st < today ? st : today).limit(3000);
    // 대기함의 다른 글(판별 대기 아님)과 같은 행사인지(queue_dups) — 같은 시작일 근처 글만 읽는다
    const { data: queue } = await sb.from("raw_posts").select("id,status,source,source_url,content").eq("status", "REVIEW").neq("id", id)
        .neq("content->>review_bucket", "screen").limit(3000);
    const out = applyScreen(d, fresh as RawRow | null, new Date().toISOString(), today, (evs || []) as Ev[], await standing(sb), (queue || []) as RawRow[]);
    if (!out.status) return { result: "skipped", note: out.result };
    const up = await sb.from("raw_posts").update({ status: out.status, content: out.content }).eq("id", id).eq("status", "REVIEW").select("id");
    if (up.error || !up.data?.length) return { result: "skipped", note: up.error ? `저장하지 못함: ${up.error.message}` : "쓰는 사이 상태가 바뀜" };
    return { result: out.result, title: s(c.title), reason: d.reason, decision: d.decision };
}

export async function POST(request: Request) {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const sb = admin(token);
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const { data: prof } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (prof?.role !== "admin") return NextResponse.json({ error: "관리자만 쓸 수 있습니다" }, { status: 403 });

    const body = await request.json().catch(() => ({})) as { action?: string; id?: string };
    try {
        if (body.action === "list") {
            const rows = await screenRows(sb);
            return NextResponse.json({ ids: rows.slice(0, LIST).map(r => r.id), total: rows.length });
        }
        if (body.action === "judge") {
            if (!body.id) return NextResponse.json({ error: "id 가 없습니다" }, { status: 400 });
            try { return NextResponse.json(await judge(sb, body.id)); }
            catch (e) { return NextResponse.json({ result: "failed", note: claudeError(e) }); }   // 글 하나가 실패해도 나머지는 계속
        }
        return NextResponse.json({ error: "action 은 list·judge" }, { status: 400 });
    } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 300) : "알 수 없는 오류" }, { status: 500 });
    }
}
