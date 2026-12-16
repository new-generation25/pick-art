// «공개 승인»을 누르면 그 자리에서 공개한다(specs/031 A, 운영자 2026-12-05 «공개 승인하면 바로 승인하면 되지, 다음 회차에 공개 하도록
// 하지 말고», «실시간 처리를 해야하면 api를 사용해», «먼저 중복 확인하고 승인하도록»).
// 관리자 화면이 승인(content.publish_approved_at)을 적은 뒤 이 경로를 부른다: POST { ids: [...] } → 글마다 결과.
// 검사는 정기 실행 collector/tools/publish_verified.py 와 같은 기준(lib/publishRules.ts): 승인·허락 → 날짜 → 중복(공개 행사, 그다음
// 공개 전 수집분·다른 승인 글) → 같은 장소·같은 기간 → 포스터 → 원문 링크 → 공개. 걸리면 공개하지 않고 이유를 돌려준다.
// 서버가 못 한 것(지역 없음·공개 범위 밖 등)은 승인을 그대로 두어 PC 정기 실행의 승인 공개(publish_approved)가 보충한다.
// DB 는 부른 관리자의 로그인 토큰으로 쓴다(RLS: 관리자만). 부산 공공 누리집·다봄에는 접속하지 않는다(HELD_HOSTS·쉬는 출처).

import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { PUBLIC_TAG } from "@/lib/publicCache";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { hostOf, imageSize, isHeld, isPrivateUrl, isSns } from "@/lib/urlIntake";
import { sameEvent } from "@/lib/dupRules";
import { approved, buildEvent, checkApproved, findDup, triageDup, type Ev, type RawRow } from "@/lib/publishRules";

export const runtime = "nodejs";
export const maxDuration = 120;

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MIN_SIDE = 200, MIN_BYTES = 8000, MAX_IDS = 20;
const COLS = "id,status,source,source_url,content,image_urls";
const DABOM = ["부산문화포털 다봄", "공공데이터(부산 문화)"];
const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
type C = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : "");

export type AskEvent = { id: string; title: string; start: string | null; end: string | null; venue: string | null };
export type PublishResult = { id: string; title: string; state: "published" | "duplicate" | "held" | "skipped" | "ask"; reason: string; event_id?: string; ask?: AskEvent };
type Answers = { same_as?: Record<string, string>; not_same?: Record<string, string[]> };

function admin(token: string) {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", {
        global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false },
    });
}

async function sha256(b: Uint8Array): Promise<string> {
    const d = await crypto.subtle.digest("SHA-256", new Uint8Array(b));
    return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, "0")).join("");
}

const isStorage = (u: string) => hostOf(u).endsWith(".supabase.co") && u.includes("/storage/v1/object/public/");

/** 포스터: 저장해 둔 그림 → poster_url. 받아서 그림·크기·안내 그림 지문을 본다. 쉬는 출처 그림은 받지 않는다 */
async function pickPoster(sb: SupabaseClient, r: RawRow, held: string[], placeholders: Set<string>): Promise<{ url?: string; upload?: boolean; why: string }> {
    const a = (r.content?.ai_suggestion || {}) as C;
    const urls = [...(r.image_urls || []), s(a.poster_url)].filter(u => /^https?:\/\//.test(u))
        .map(u => u.replace(/^http:\/\/(www\.)?kopis\.or\.kr\//, "https://kopis.or.kr/"));
    let why = "포스터 없음";
    for (const u of urls) {
        if (isHeld(u, held)) { why = "포스터가 접속하지 않는 사이트에만 있음 — 저장소에 올린 그림이 필요"; continue; }
        if (isPrivateUrl(u)) continue;
        let res: Response;
        try { res = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) }); } catch { why = "포스터를 받지 못함"; continue; }
        if (!res.ok) { why = `포스터를 받지 못함(HTTP ${res.status})`; continue; }
        const ct = (res.headers.get("content-type") || "").split(";")[0];
        const b = new Uint8Array(await res.arrayBuffer());
        if (!ct.startsWith("image/")) { why = "포스터 주소가 그림이 아님"; continue; }
        if (b.length < MIN_BYTES) { why = "포스터가 너무 작은 그림"; continue; }
        const size = imageSize(b);
        if (size && Math.min(size.w, size.h) < MIN_SIDE) { why = `포스터가 너무 작은 그림(${size.w}×${size.h})`; continue; }
        if (placeholders.has(await sha256(b))) { why = "안내 그림(«이미지 준비 중» 등)뿐"; continue; }
        // 인스타 그림 주소는 오래 가지 않는다 — 저장소에 없는 것은 올려서 쓴다(publish_verified 와 같다)
        if (!isStorage(u) && (r.source === "인스타그램" || /instagram|fbcdn/.test(hostOf(u)))) {
            const ext = ct === "image/png" ? "png" : ct === "image/webp" ? "webp" : "jpg";
            const path = `approved/${r.id}-${Date.now()}.${ext}`;
            const up = await sb.storage.from("event-images").upload(path, b, { contentType: ct, cacheControl: "86400" });
            if (up.error) { why = `포스터를 저장하지 못함: ${up.error.message}`; continue; }
            return { url: sb.storage.from("event-images").getPublicUrl(path).data.publicUrl, upload: true, why: "" };
        }
        return { url: u, why: "" };
    }
    return { why };
}

/** 원문 링크가 열리는가. 인스타·쉬는 출처·다봄 API 글·원문 없는 공공데이터는 열지 않는다(운영자가 보고 승인했다) */
async function linkOk(r: RawRow, held: string[]): Promise<string> {
    const u = s(r.source_url);
    const a = (r.content?.ai_suggestion || {}) as C;
    if (!u || a.no_page || isSns(u) || isHeld(u, held) || (DABOM.includes(s(r.source)) && a.link_ok_at)) return "";
    if (isPrivateUrl(u)) return "원문 주소를 열 수 없음";
    for (let i = 0; i < 2; i++) {
        try {
            const res = await fetch(u, { headers: { "User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9" }, redirect: "follow", signal: AbortSignal.timeout(20000) });
            if (res.status < 400) return "";
            if (i === 1) return `원문 링크 열리지 않음(HTTP ${res.status})`;
        } catch { if (i === 1) return "원문 링크 열리지 않음(응답 없음)"; }
    }
    return "";
}

async function latest(sb: SupabaseClient, id: string): Promise<RawRow | null> {
    const { data } = await sb.from("raw_posts").select(COLS).eq("id", id).maybeSingle();
    return (data as RawRow) || null;
}

/** 공개하지 못한 이유를 남긴다. 운영자가 다시 봐야 하는 것(fail)은 승인 후보에 «검증 실패»로(mark_review_failed 와 같다) */
async function hold(sb: SupabaseClient, r: RawRow, reason: string, fail: boolean, now: string) {
    const cur = await latest(sb, r.id);
    if (!cur) return;
    const c: C = { ...(cur.content || {}), publish_now: { at: now, result: "held", reason, by: "api" } };
    if (cur.status === "REVIEW" && fail) { c.review_reason = `publish_failed: ${reason}`; c.publish_failed_at = now; }
    if (cur.status !== "REVIEW") c.publish_hold = { reason: "publish_now_held", detail: reason, at: now };
    await sb.from("raw_posts").update({ content: c }).eq("id", r.id).eq("status", cur.status);
}

async function publishOne(sb: SupabaseClient, id: string, ctx: { held: string[]; placeholders: Set<string>; today: string }, ans: Answers = {}): Promise<PublishResult> {
    const now = new Date().toISOString();
    const r = await latest(sb, id);
    if (!r) return { id, title: "", state: "skipped", reason: "글이 없음" };
    const c = r.content || {};
    const title = s(c.title);
    if (r.status === "PUBLISHED") return { id, title, state: "skipped", reason: "이미 공개됨" };
    if (!approved(r)) return { id, title, state: "skipped", reason: "공개 승인 기록이 없음(또는 이미 처리됨)" };
    const out = (state: PublishResult["state"], reason: string, extra: Partial<PublishResult> = {}): PublishResult => ({ id, title, state, reason, ...extra });

    // 0) 운영자가 «같은 장소·같은 기간 행사와 같은 행사입니까?»에 답한 것(아래 4)
    const sameAs = ans.same_as?.[id];
    if (sameAs) {
        const { data: ev } = await sb.from("events").select("id,title").eq("id", sameAs).maybeSingle();
        if (ev) {
            const nc: C = { ...c, dup_of: ev.id, review_note: `운영자 확인: 이미 공개된 «${ev.title}»과 같은 행사`, publish_now: { at: now, result: "duplicate", event_id: ev.id, by: "api" } };
            await sb.from("raw_posts").update({ status: "DUPLICATE", content: nc }).eq("id", id).eq("status", r.status);
            return out("duplicate", `운영자 확인: 이미 공개된 행사와 같음 — ${ev.title}`, { event_id: ev.id });
        }
    }
    const answeredNot = ans.not_same?.[id] || [];
    if (answeredNot.length) {
        const prev = ((c.dup_checked_by_admin || {}) as C);
        c.dup_checked_by_admin = { ...prev, at: now, not_same_as: [...new Set([...((prev.not_same_as as string[]) || []), ...answeredNot])] };
        await sb.from("raw_posts").update({ content: c }).eq("id", id).eq("status", r.status);
    }

    // 1) 승인·허락·날짜·지역
    const chk = checkApproved(r, ctx.today);
    if (!chk.ok) {
        if (chk.expired) {
            await sb.from("raw_posts").update({ status: "EXPIRED" }).eq("id", id).eq("status", r.status);
            return out("held", "이미 끝난 행사 — 만료로 옮김");
        }
        const pcCan = !!chk.waitDate || /지역/.test(chk.reason);   // 정기 실행이 해결하는 것은 «검증 실패»로 돌려보내지 않는다
        await hold(sb, r, chk.reason, !pcCan, now);
        return out("held", chk.reason);
    }
    const a = (c.ai_suggestion || {}) as C;
    const start = s(a.date_start), end = s(a.date_end), region = s(a.region).trim();

    // 2) 중복: 공개·숨김 행사(같은 시작일 + 같은 행사 제목). 운영자가 다른 행사로 본 것은 뺀다
    const { data: evs, error: evErr } = await sb.from("events").select("id,title,event_date_start,event_date_end,venue,region,original_url,insta_post_url,status")
        .lte("event_date_start", end).gte("event_date_end", start).limit(2000);
    if (evErr) return out("held", `공개 행사를 읽지 못함: ${evErr.message}`);
    const notSame = (((c.dup_checked_by_admin || {}) as C).not_same_as as string[] | undefined) || [];
    const events = ((evs || []) as Ev[]).filter(e => !notSame.includes(e.id));
    const dup = findDup(title, start, region, events, sameEvent) || triageDup(r, events)[0];
    if (dup) {
        const cur = await latest(sb, id);
        const nc: C = { ...(cur?.content || c), dup_of: dup.id, review_note: `공개 승인 즉시 공개: 이미 공개된 «${dup.title}»과 같은 행사`, publish_now: { at: now, result: "duplicate", event_id: dup.id, by: "api" } };
        await sb.from("raw_posts").update({ status: "DUPLICATE", content: nc }).eq("id", id).eq("status", r.status);
        return out("duplicate", `이미 공개된 행사와 같음: ${dup.title} (${dup.event_date_start})`, { event_id: dup.id });
    }
    // 3) 공개 전 수집분·다른 승인 글과 같은 행사: 어느 쪽을 공개할지 운영자가 정한다(dup_check 와 같은 범위)
    const { data: pend } = await sb.from("raw_posts").select("id,status,source,content->title,content->publish_approved_at")
        .in("status", ["COLLECTED", "PENDING", "REVIEW"]).eq("content->ai_suggestion->>date_start", start).neq("id", id).limit(500);
    const twin = ((pend || []) as { id: string; status: string; source?: string; title?: unknown; publish_approved_at?: unknown }[])
        .filter(p => p.status !== "REVIEW" || p.publish_approved_at)
        .find(p => sameEvent(title, s(p.title)));
    if (twin) {
        const why = `공개 전 ${twin.status === "REVIEW" ? "다른 승인 글" : `수집분(${twin.source || "출처"})`}에 같은 행사가 있음: ${s(twin.title)} — 한쪽만 공개`;
        await hold(sb, r, why, true, now);
        return out("held", why);
    }
    // 4) 같은 장소·같은 기간 공개 행사(이름이 글에 없음): 사람 판단으로 돌려보내지 않고, 승인한 운영자에게 그 자리에서 묻는다
    //    (운영자 2026-12-05 «종복검사를 먼저 하지 않고 사람확인으로 계속 올리지 않나»). 아무것도 바꾸지 않고 물음만 돌려준다
    const spot = triageDup(r, events)[1];
    if (spot) {
        return out("ask", `같은 장소·같은 기간에 공개된 행사가 있음: ${spot.title}`,
            { ask: { id: spot.id, title: spot.title, start: spot.event_date_start, end: spot.event_date_end, venue: spot.venue || null } });
    }

    // 5) 포스터 → 6) 원문 링크
    const poster = await pickPoster(sb, r, ctx.held, ctx.placeholders);
    if (!poster.url) { await hold(sb, r, poster.why, true, now); return out("held", poster.why); }
    const bad = await linkOk(r, ctx.held);
    if (bad) { await hold(sb, r, bad, true, now); return out("held", bad); }

    // 7) 공개
    const { data: ins, error } = await sb.from("events").insert(buildEvent(r, poster.url, now)).select("id").single();
    if (error || !ins) { await hold(sb, r, `행사로 저장하지 못함: ${error?.message || "권한 확인"}`, true, now); return out("held", `행사로 저장하지 못함: ${error?.message || "권한 확인"}`); }
    const cur = await latest(sb, id);
    const nc: C = { ...(cur?.content || c), publish_now: { at: now, result: "published", event_id: ins.id, by: "api" } };
    delete nc.publish_hold;
    const upd: C = { status: "PUBLISHED", content: nc };
    if (poster.upload) upd.image_urls = [poster.url];
    await sb.from("raw_posts").update(upd).eq("id", id);
    return out("published", "공개함", { event_id: ins.id });
}

export async function POST(request: Request) {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const sb = admin(token);
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const { data: prof } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (prof?.role !== "admin") return NextResponse.json({ error: "관리자만 쓸 수 있습니다" }, { status: 403 });

    const body = await request.json().catch(() => ({})) as { ids?: unknown; same_as?: Answers["same_as"]; not_same?: Answers["not_same"] };
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((x): x is string => typeof x === "string"))].slice(0, MAX_IDS) : [];
    if (!ids.length) return NextResponse.json({ error: "ids 가 없습니다" }, { status: 400 });
    const [{ data: paused }, { data: ph }] = await Promise.all([
        sb.from("whitelist").select("value").not("paused_reason", "is", null).neq("type", "instagram"),
        sb.from("placeholder_images").select("sha256"),
    ]);
    const ctx = { held: (paused || []).map(p => hostOf(String(p.value))).filter(Boolean), placeholders: new Set((ph || []).map(p => String(p.sha256))), today: todayKST() };
    const results: PublishResult[] = [];
    for (const id of ids) {   // 하나씩: 앞에서 공개한 행사가 뒤 글의 중복 검사에 들어가게
        try { results.push(await publishOne(sb, id, ctx, { same_as: body.same_as, not_same: body.not_same })); }
        catch (e) { results.push({ id, title: "", state: "held", reason: `처리 중 오류: ${e instanceof Error ? e.message.slice(0, 200) : "알 수 없음"}` }); }
    }
    revalidateTag(PUBLIC_TAG, { expire: 0 });   // 관리자가 공개한 행사는 공개 화면 캐시(5분)를 기다리지 않고 바로 보이게
    return NextResponse.json({ results });
}
