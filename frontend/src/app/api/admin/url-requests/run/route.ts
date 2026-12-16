// «새 행사» 맡긴 주소를 지금 처리한다(specs/026, 운영자 2026-11-29 «바로실행 누르면 API로 처리 하라니까»).
// 관리자 화면의 «바로 실행»이 요청 하나씩 부른다. 판단 순서는 lib/urlIntake.ts 머리 주석과 같다:
//   ① 피카 DB(같은 원본 주소 → 이미 있음) ② 주소(SNS·쉬는 사이트·내부 주소·열리는지) ③ Claude 원문 읽기(원문에 적힌 대로만, 헌장 I·IV)
//   ④ 포스터(받아서 크기·안내 그림 지문 확인 → 우리 저장소에 올림) ⑤ 다시 DB 중복 ⑥ 공개(+ 제보 닫기)
// DB 는 부른 관리자의 로그인 토큰으로 쓴다(RLS: 관리자만 읽고 쓴다). 서버 비밀값은 ANTHROPIC_API_KEY 하나뿐이고 출력·기록하지 않는다.

import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CATEGORIES, REGIONS, checkExtract, hostOf, htmlToText, imageCandidates, imageSize, isHeld, isPrivateUrl, isSns, looksLikeIcon, sameEvent, type Extract } from "@/lib/urlIntake";

export const runtime = "nodejs";
export const maxDuration = 120;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MODEL = "claude-opus-5-5";
const MIN_SIDE = 200;      // 포스터로 볼 가장 짧은 변(수집기 2b10bf2 와 같음)
const MIN_BYTES = 8000;

const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

const ExtractSchema = z.object({
    decision: z.enum(["event", "not_covered", "hold"]),
    reason: z.string(),
    title: z.string(), category: z.string(), region: z.string(), venue: z.string(),
    start: z.string(), end: z.string(), poster_url: z.string(),
    price: z.string(), time: z.string(), description: z.string(), source_name: z.string(), evidence: z.string(),
});

const SYSTEM = `너는 피카(부산·경남 공연·전시·축제 안내 서비스)의 행사 등록 담당이다. 운영자가 맡긴 원문 페이지 한 장을 읽고, 원문에 적힌 사실만 행사 칸으로 옮긴다.
지어내지 않는다: 원문에 인쇄·게시되지 않은 연도·종료일·요금·시각·주소는 쓰지 않는다. 확정할 수 없으면 decision 을 "hold" 로 하고 reason 에 무엇이 없는지 운영자 말로 적는다.
decision:
- "not_covered": 행사 안내가 아니다 — 행사 모음(여러 행사 소개), 모집·공모(입주작가·단원·강사·봉사자 모집, 공모전), 홍보·기념·경품 이벤트, 도서관의 책·독서 이벤트(독서퀴즈·챌린지·필사·책 소개), 후기·사진 모음, 상품 판매·채용. reason 에 어느 것인지.
- "hold": 부산·경남 밖, 온라인만, 이미 끝남, 극장 영화(일반 개봉 상영), 한 페이지에 여러 행사가 섞여 하나로 못 정함, 칸 하나라도 원문으로 확정 못 함, 포스터가 없음.
- "event": 위에 해당하지 않고 아래 칸을 모두 원문으로 채울 수 있다.
칸(모르면 빈 문자열):
- title: 원문의 행사 이름 그대로. category: ${CATEGORIES.join("·")} 중 하나(강연·북토크·상영회·마켓은 행사, 워크숍·교육·강좌는 체험).
- region: ${REGIONS.join("·")} 중 하나(장소 주소로). venue: 원문의 장소 이름(관·홀 이름까지).
- start·end: YYYY-MM-DD. 하루 행사는 같게. 연도가 안 보이면 게시일·요일로 확정될 때만.
- poster_url: 아래 «그림 후보» 목록에 있는 주소 중 이 행사의 포스터(행사 이름·날짜가 든 홍보 그림)인 것 하나. 현장 사진·로고·아이콘·«이미지 준비 중» 그림은 포스터가 아니다. 판단이 안 서면 og 그림(목록 첫 줄)이 행사 그림일 때만 고른다.
- price·time: 원문에 있으면 그대로. description: 원문 요약 2~4줄(전화번호 빼고, 추천·감상 문구 쓰지 않음). source_name: 원문을 올린 기관·단체 이름.
- evidence: 무엇을 보고 채웠는지 한 줄(예: «공연 안내 본문: 2026.12.5(금) 19:30 누리홀 · 포스터 그림»).`;

type Req = { id: string; url: string; note: string | null; report_id: string | null; tip_credit: string | null; status: string };
type Outcome = { status: "done" | "held"; result: Record<string, unknown> };

async function fetchText(url: string): Promise<{ ok: boolean; status: number; html: string; finalUrl: string }> {
    // 기관 누리집이 서버(해외·데이터센터 회선)에서 가끔 늦게 열린다 — 25초씩 두 번까지(2026-11-29 창원문화재단 시험에서 첫 번은 시간 초과, 둘째는 열림)
    let r: Response | null = null, last: unknown = null;
    for (let i = 0; i < 2 && !r; i++) {
        try { r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9" }, redirect: "follow", signal: AbortSignal.timeout(25000) }); }
        catch (e) { last = e; }
    }
    if (!r) throw last;
    if (!r.ok) return { ok: false, status: r.status, html: "", finalUrl: r.url };
    const buf = new Uint8Array(await r.arrayBuffer()).slice(0, 3_000_000);
    const ct = r.headers.get("content-type") || "";
    let enc = /charset=([\w-]+)/i.exec(ct)?.[1] || "";
    if (!enc) { const head = new TextDecoder("latin1").decode(buf.slice(0, 4000)); enc = /charset=["']?([\w-]+)/i.exec(head)?.[1] || "utf-8"; }
    let html: string;
    try { html = new TextDecoder(enc.toLowerCase()).decode(buf); } catch { html = new TextDecoder("utf-8").decode(buf); }
    return { ok: true, status: r.status, html, finalUrl: r.url };
}

async function sha256(b: Uint8Array): Promise<string> {
    const d = await crypto.subtle.digest("SHA-256", new Uint8Array(b));
    return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, "0")).join("");
}

/** 포스터를 받아 보고 우리 저장소에 올린다. 못 쓰면 이유 한 줄 */
async function storePoster(sb: SupabaseClient, url: string, key: string, placeholders: Set<string>): Promise<{ url?: string; why?: string }> {
    if (isPrivateUrl(url)) return { why: "포스터 주소를 열 수 없음" };
    if (looksLikeIcon(url)) return { why: "포스터 대신 아이콘·로고 그림뿐" };
    let r: Response;
    try { r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) }); } catch { return { why: "포스터를 받지 못함" }; }
    if (!r.ok) return { why: `포스터를 받지 못함(HTTP ${r.status})` };
    const ct = (r.headers.get("content-type") || "").split(";")[0];
    if (!ct.startsWith("image/")) return { why: "포스터 주소가 그림이 아님" };
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length < MIN_BYTES) return { why: "포스터가 너무 작은 그림(아이콘으로 보임)" };
    const size = imageSize(b);
    if (size && Math.min(size.w, size.h) < MIN_SIDE) return { why: `포스터가 너무 작은 그림(${size.w}×${size.h})` };
    if (placeholders.has(await sha256(b))) return { why: "안내 그림(«이미지 준비 중» 등)뿐" };
    const ext = ct === "image/png" ? "png" : ct === "image/webp" ? "webp" : ct === "image/gif" ? "gif" : "jpg";
    const path = `url-requests/${key}-${Date.now()}.${ext}`;
    const up = await sb.storage.from("event-images").upload(path, b, { contentType: ct, cacheControl: "86400" });
    if (up.error) return { why: `포스터를 저장하지 못함: ${up.error.message}` };
    return { url: sb.storage.from("event-images").getPublicUrl(path).data.publicUrl };
}

async function processRequest(sb: SupabaseClient, req: Req): Promise<Outcome> {
    const url = req.url.trim();
    // ① 피카 DB: 같은 원본 주소
    const { data: ev } = await sb.from("events").select("id,title").eq("original_url", url).eq("status", "PUBLISHED").limit(1);
    if (ev?.length) return { status: "done", result: { already: true, event_id: ev[0].id, title: ev[0].title, reason: "같은 원본 주소의 행사가 이미 공개돼 있음" } };
    const { data: raw } = await sb.from("raw_posts").select("id,status,content").eq("source_url", url).in("status", ["REVIEW", "COLLECTED", "PENDING"]).limit(1);
    if (raw?.length) return { status: "done", result: { already: true, raw_id: raw[0].id, title: (raw[0].content as { title?: string } | null)?.title, reason: "같은 주소가 이미 수집돼 «공개 판단»에 있음 — 거기서 처리" } };

    // ② 주소
    if (isSns(url)) return { status: "held", result: { reason: "인스타그램·스레드·페이스북 주소는 읽지 않음 — 기관·단체 누리집이나 예매처 주소로 맡겨 주세요" } };
    const { data: paused } = await sb.from("whitelist").select("value").not("paused_reason", "is", null).neq("type", "instagram");
    if (isHeld(url, (paused || []).map(p => hostOf(String(p.value))))) return { status: "held", result: { reason: `접속하지 않는 사이트(${hostOf(url)}) — 다른 공식 주소로 맡겨 주세요` } };
    if (isPrivateUrl(url)) return { status: "held", result: { reason: "열 수 없는 주소" } };
    let page: Awaited<ReturnType<typeof fetchText>>;
    try { page = await fetchText(url); } catch { return { status: "held", result: { reason: "원문 주소가 열리지 않음(응답 없음)" } }; }
    if (!page.ok) return { status: "held", result: { reason: `원문 주소가 열리지 않음(HTTP ${page.status})` } };

    // ③ Claude 원문 읽기
    const today = todayKST();
    const pageTitle = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(page.html)?.[1]?.trim() || "";
    const images = imageCandidates(page.html, page.finalUrl || url);
    const text = htmlToText(page.html);
    const client = new Anthropic();
    let extract: Extract;
    try {
        const msg = await client.messages.parse({
            model: MODEL,
            max_tokens: 16000,
            output_config: { effort: "low", format: zodOutputFormat(ExtractSchema) },
            system: SYSTEM,
            messages: [{
                role: "user",
                content: `오늘(한국 시각): ${today}\n원문 주소: ${page.finalUrl || url}\n페이지 제목: ${pageTitle}\n${req.note ? `운영자 참고(단서일 뿐 근거가 아님): ${req.note}\n` : ""}\n그림 후보:\n${images.map((u, i) => `${i + 1}. ${u}`).join("\n") || "(없음)"}\n\n원문 글:\n${text}`,
            }],
        });
        if (msg.stop_reason === "refusal") return { status: "held", result: { reason: "Claude 가 이 원문을 처리하지 않음 — 운영자 확인 필요" } };
        if (!msg.parsed_output) return { status: "held", result: { reason: "원문을 읽은 결과를 해석하지 못함 — 다시 시도" } };
        extract = msg.parsed_output as Extract;
    } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) return { status: "held", result: { reason: "서버의 Claude API 키가 없거나 맞지 않음(ANTHROPIC_API_KEY)" } };
        if (e instanceof Anthropic.RateLimitError) return { status: "held", result: { reason: "Claude API 사용량 한도 — 잠시 뒤 다시 시도" } };
        if (e instanceof Anthropic.APIError) return { status: "held", result: { reason: `Claude API 오류(${e.status ?? "?"}) — 다시 시도` } };
        if (e instanceof Error && /api.?key|apiKey|ANTHROPIC/i.test(e.message)) return { status: "held", result: { reason: "서버에 Claude API 키(ANTHROPIC_API_KEY)가 없음" } };
        throw e;
    }
    const base = { title: extract.title || undefined, claude_reason: extract.reason, evidence: extract.evidence };
    if (extract.decision === "not_covered") return { status: "held", result: { ...base, reason: `다루지 않음: ${extract.reason}` } };
    if (extract.decision === "hold") return { status: "held", result: { ...base, reason: extract.reason || "원문으로 확정하지 못함" } };
    if (extract.poster_url && !images.includes(extract.poster_url)) extract.poster_url = "";   // 후보에 없는 주소는 쓰지 않는다(지어낸 주소 막기)
    const bad = checkExtract(extract, today);
    if (bad) return { status: "held", result: { ...base, reason: bad } };

    // ⑤ 중복(같은 시작일 또는 기간이 겹치는 공개 행사)
    const { data: near } = await sb.from("events").select("id,title,event_date_start,event_date_end")
        .eq("status", "PUBLISHED").lte("event_date_start", extract.end).gte("event_date_end", extract.start).limit(1000);
    const dup = (near || []).find(e => sameEvent(extract, e));
    if (dup) return { status: "done", result: { ...base, already: true, event_id: dup.id, title: dup.title, reason: "같은 행사가 이미 공개돼 있음(제목·날짜)" } };

    // ④ 포스터
    const { data: ph } = await sb.from("placeholder_images").select("sha256");
    const poster = await storePoster(sb, extract.poster_url, req.id, new Set((ph || []).map(p => String(p.sha256))));
    if (!poster.url) return { status: "held", result: { ...base, reason: poster.why || "포스터 없음" } };

    // ⑥ 공개
    const { data: ins, error } = await sb.from("events").insert({
        title: extract.title.trim(), category: extract.category, region: extract.region, venue: extract.venue.trim(),
        event_date_start: extract.start, event_date_end: extract.end, price_info: extract.price.trim() || null,
        is_free: /무료/.test(extract.price), original_url: page.finalUrl || url, description: extract.description.trim() || null,
        poster_image_url: poster.url, source: extract.source_name.trim() || hostOf(url), status: "PUBLISHED", published_at: new Date().toISOString(),
        ...(req.tip_credit ? { tip_credit: req.tip_credit } : {}),
    }).select("id,title").single();
    if (error || !ins) return { status: "held", result: { ...base, reason: `행사로 저장하지 못함: ${error?.message || "권한 확인"}` } };
    if (req.report_id) {
        await sb.from("reports").update({ status: "done", handled_at: new Date().toISOString(), event_id: ins.id, admin_note: `주소 요청으로 등록 ${ins.id.slice(0, 8)}` })
            .eq("id", req.report_id).eq("status", "new");
    }
    return { status: "done", result: { ...base, event_id: ins.id, title: ins.title } };
}

export async function POST(request: Request) {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", {
        global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const { data: prof } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (prof?.role !== "admin") return NextResponse.json({ error: "관리자만 쓸 수 있습니다" }, { status: 403 });

    const body = await request.json().catch(() => ({})) as { id?: string };
    if (!body.id) return NextResponse.json({ error: "요청 id 가 없습니다" }, { status: 400 });
    // 대기·보류·실패한 요청만 집는다(그사이 다른 쪽이 처리 중이면 건너뜀)
    const { data: picked } = await sb.from("event_url_requests").update({ status: "running", started_at: new Date().toISOString(), error: null })
        .eq("id", body.id).in("status", ["queued", "held", "failed"]).select("id,url,note,report_id,tip_credit,status");
    if (!picked?.length) return NextResponse.json({ error: "처리할 수 있는 상태가 아닙니다(이미 처리 중이거나 끝남)" }, { status: 409 });
    const req = picked[0] as Req;

    let out: Outcome;
    try {
        out = await processRequest(sb, req);
    } catch (e) {
        const msg = e instanceof Error ? e.message.slice(0, 300) : "알 수 없는 오류";
        await sb.from("event_url_requests").update({ status: "failed", finished_at: new Date().toISOString(), error: msg }).eq("id", req.id);
        return NextResponse.json({ status: "failed", error: msg }, { status: 500 });
    }
    await sb.from("event_url_requests").update({ status: out.status, finished_at: new Date().toISOString(), result: { ...out.result, by: "api" } }).eq("id", req.id);
    return NextResponse.json(out);
}
