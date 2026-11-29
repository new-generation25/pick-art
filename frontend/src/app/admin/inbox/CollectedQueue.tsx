"use client";

// «자동 공개 대기»: 웹·블로그·KOPIS 수집분(raw_posts COLLECTED·PENDING) 가운데 정기 실행의 자동 공개에서 빠진 것 (specs/019 FR-017).
// 정기 실행(collector/tools/publish_verified.py)의 규칙과 같은 순서로 이유를 나눈다:
//   날짜 없음   — 시작일·끝나는 날이 YYYY-MM-DD 가 아님 → 여기서 날짜를 적으면 다음 실행이 검증(날짜·링크·중복)한 뒤 공개한다
//   60일 뒤     — 시작일이 오늘+60일보다 뒤 → 때가 되면 자동으로 공개 대상이 된다(할 일 없음)
//   포스터 없음  — 날짜는 범위 안인데 포스터를 찾지 못해 공개하지 않은 것(content.publish_hold.reason = no_poster·poster_unreachable·placeholder_only).
//                 «자동 공개 대기»에서 빼고 따로 «포스터 없음» 탭에 둔다(운영자 2026-11-29 «포스터가 없는거면 자동공개대기에 있으면 안되지»)
//   검증에서 멈춤 — 그 밖에 날짜는 범위 안인데 남아 있는 것. 이유는 정기 실행이 남긴 content.publish_hold 를 그대로 보인다
//                 (link_failed·movie·paused_source). 이유 칸이 없으면 «이유 기록 없음»이라고 쓴다 — 짐작한 이유를 쓰지 않는다
// 이 화면은 바로 공개하지 않는다. 검증 없이 올리는 길은 «단체 제공»(리플렛)뿐이다(헌장 I).

import { useMemo, useState } from "react";
import { CheckCircle, XCircle } from "lucide-react";
import { Button, Text } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { todayKST } from "@/lib/utils";
import { DateFields, JudgeCard } from "./JudgeCard";

export interface CollectedPost {
    id: string;
    source: string;
    source_url: string;
    content: Record<string, unknown> & { title?: string; ai_suggestion?: Record<string, string | undefined> };
    image_urls: string[];
    collected_at: string;
    status: string;
}

type Reason = "nodate" | "poster" | "stuck" | "later" | "ended";

/** 정기 실행(collector/tools/publish_verified.py)이 공개하지 않은 수집분에 남기는 이유 */
export type PublishHold = { reason?: string; detail?: string; at?: string };
export const POSTER_HOLDS = ["no_poster", "poster_unreachable", "placeholder_only"];
export function holdOf(p: { content?: Record<string, unknown> | null }): PublishHold | null {
    const h = p.content?.publish_hold;
    return h && typeof h === "object" ? (h as PublishHold) : null;
}
const HOLD_TEXT: Record<string, string> = {
    no_poster: "포스터 없음 — 원문에 그림이 없습니다",
    poster_unreachable: "포스터를 받지 못함 — 그림 주소는 있지만 이 PC 회선에서 열리지 않았습니다",
    placeholder_only: "포스터 없음 — 안내 그림(«이미지 준비 중» 등)뿐입니다",
    link_failed: "원본 링크가 열리지 않음",
    movie: "극장 영화라 넣지 않음",
    paused_source: "쉬는 출처라 이번 회차에 읽지 않음",
};
/** 이유 한 줄. 이유 칸이 없으면 짐작하지 않고 «기록 없음»이라고 쓴다 */
export function holdText(h: PublishHold | null): string {
    if (!h?.reason) return "이유 기록 없음 — 다음 정기 실행(10:00·16:00)이 이유를 남깁니다";
    return `${HOLD_TEXT[h.reason] || h.reason}${h.detail ? ` (${h.detail})` : ""}`;
}
const ISO = /^20\d\d-\d\d-\d\d$/;
const WINDOW_DAYS = 60;   // 정기 실행의 공개 범위(오늘~60일 뒤, collector/main.py)

function addDays(day: string, n: number): string {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

export function reasonOf(p: CollectedPost, today: string): Reason {
    const a = p.content?.ai_suggestion || {};
    const s = a.date_start || "", e = a.date_end || "";
    if (!ISO.test(s) || !ISO.test(e)) return "nodate";
    if (e < today) return "ended";
    if (s > addDays(today, WINDOW_DAYS)) return "later";
    if (POSTER_HOLDS.includes(holdOf(p)?.reason || "")) return "poster";
    return "stuck";
}

const md = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`;

function Card({ p, reason, today, onDone, onOpen }: { p: CollectedPost; reason: Reason; today: string; onDone: (id: string, next: CollectedPost | null) => void; onOpen?: (p: CollectedPost) => void }) {
    const a = p.content?.ai_suggestion || {};
    const [start, setStart] = useState(ISO.test(a.date_start || "") ? a.date_start! : "");
    const [end, setEnd] = useState(ISO.test(a.date_end || "") ? a.date_end! : "");
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState("");

    // content 는 jsonb 라 통째로 바뀐다 → 쓰기 직전에 최신 값을 다시 읽어 날짜만 고친다(정기 실행이 쓴 키를 지우지 않게)
    const saveDates = async () => {
        if (!ISO.test(start) || !ISO.test(end)) { setMsg("시작일과 끝나는 날을 모두 넣어 주세요."); return; }
        if (end < start) { setMsg("끝나는 날이 시작일보다 앞입니다."); return; }
        if (end < today) { setMsg("이미 끝난 날짜입니다."); return; }
        setBusy(true); setMsg("");
        const { data: cur, error: readErr } = await supabase.from("raw_posts").select("status,content").eq("id", p.id).maybeSingle();
        if (readErr || !cur || !["COLLECTED", "PENDING"].includes(cur.status)) {
            setBusy(false); setMsg("그사이 상태가 바뀌었습니다. 다시 읽어 주세요."); return;
        }
        const content = { ...(cur.content || {}), ai_suggestion: { ...((cur.content || {}).ai_suggestion || {}), date_start: start, date_end: end, date_by: "admin" } };
        const { data, error } = await supabase.from("raw_posts").update({ content }).eq("id", p.id).in("status", ["COLLECTED", "PENDING"]).select("id");
        setBusy(false);
        if (error || !data?.length) { setMsg(`저장하지 못했습니다: ${error?.message || "권한 확인"}`); return; }
        onDone(p.id, { ...p, content });
    };

    const reject = async () => {
        setBusy(true); setMsg("");
        const { data, error } = await supabase.from("raw_posts").update({ status: "REJECTED" }).eq("id", p.id).in("status", ["COLLECTED", "PENDING"]).select("id");
        setBusy(false);
        if (error || !data?.length) { setMsg(`처리하지 못했습니다: ${error?.message || "상태가 바뀜"}`); return; }
        onDone(p.id, null);
    };

    // 모양은 공개 판단의 다른 탭과 같은 카드(JudgeCard). 이 탭은 날짜 넣기·«날짜 저장»·«반영 안 함»만 다르다
    return (
        <JudgeCard post={p} onOpen={onOpen ? () => onOpen(p) : undefined}
            reason={{ text: reason === "nodate" ? "날짜 없음 — 자동 공개에서 빠짐" : holdText(holdOf(p)), tone: reason === "poster" ? "red" : "dimmed", label: reason === "nodate" ? undefined : "멈춘 이유" }}
            extra={reason === "poster" ? undefined : <DateFields start={start} end={end} onStart={setStart} onEnd={setEnd} />}
            actions={<>
                <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={reject} leftSection={<XCircle size={14} />}>반영 안 함</Button>
                {reason !== "poster" && <Button color="teal" size="xs" radius="xl" disabled={busy} onClick={saveDates} leftSection={<CheckCircle size={14} />}>날짜 저장</Button>}
            </>}
            note={<Text size="xs" c={msg ? "red" : "dimmed"} role="status">
                {msg || (reason === "nodate" ? "원본에서 날짜를 확인해 적으면, 다음 정기 실행이 날짜·링크·중복을 확인한 뒤 공개합니다."
                    : reason === "poster" ? "포스터 없는 행사는 공개하지 않습니다. 원문에 포스터가 올라오거나 그림을 받을 수 있게 되면 다음 정기 실행이 다시 보고 공개합니다."
                        : "다음 정기 실행이 다시 검증합니다.")}
            </Text>}
        />
    );
}

/** mode: «자동 공개 대기»(pending) 탭은 포스터 때문에 멈춘 것을 빼고, «포스터 없음»(poster) 탭은 그것만 보인다 */
export function CollectedQueue({ posts, loading, onChanged, onOpen, mode = "pending" }: { posts: CollectedPost[]; loading: boolean; onChanged: (id: string, next: CollectedPost | null) => void; onOpen?: (p: CollectedPost) => void; mode?: "pending" | "poster" }) {
    const today = todayKST();
    const groups = useMemo(() => {
        const g: Record<Reason, CollectedPost[]> = { nodate: [], poster: [], stuck: [], later: [], ended: [] };
        for (const p of posts) g[reasonOf(p, today)].push(p);
        g.poster.sort((x, y) => (x.content.ai_suggestion?.date_start || "").localeCompare(y.content.ai_suggestion?.date_start || ""));
        g.later.sort((x, y) => (x.content.ai_suggestion?.date_start || "").localeCompare(y.content.ai_suggestion?.date_start || ""));
        return g;
    }, [posts, today]);

    if (loading) return <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">불러오는 중…</p>;
    if (mode === "poster") {
        const unreachable = groups.poster.filter(p => holdOf(p)?.reason === "poster_unreachable").length;
        return (
            <div>
                <p className="px-1 text-[13px] text-ink-soft">날짜는 공개 범위 안인데 포스터가 없거나 받지 못해 정기 실행이 공개하지 않은 수집분입니다. 포스터 없는 행사는 공개하지 않습니다(운영자 11/27).</p>
                {groups.poster.length === 0 ? <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">포스터 때문에 멈춘 수집분이 없습니다.</p> : <>
                    <h2 className="mb-2 mt-6 px-1 text-[14px] font-bold text-ink">포스터 없음·받지 못함 <span className="pica-num text-accent">{groups.poster.length}</span>
                        <span className="ml-2 text-[12.5px] font-medium text-ink-soft">받지 못함 {unreachable} · 없음·안내 그림 {groups.poster.length - unreachable}</span></h2>
                    <div className="grid gap-4">{groups.poster.map(p => <Card key={p.id} p={p} reason="poster" today={today} onDone={onChanged} onOpen={onOpen} />)}</div>
                </>}
            </div>
        );
    }
    if (posts.length - groups.poster.length === 0) return <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">자동 공개에서 빠진 수집분이 없습니다.</p>;

    const head = "mb-2 mt-6 px-1 text-[14px] font-bold text-ink";
    return (
        <div>
            <p className="px-1 text-[13px] text-ink-soft">정기 실행이 공개하지 않고 남긴 수집분입니다. 이 화면에서는 바로 공개하지 않고, 고친 것은 다음 실행이 검증한 뒤 공개합니다.</p>

            <h2 className={head}>날짜 없음 <span className="pica-num text-accent">{groups.nodate.length}</span></h2>
            {groups.nodate.length === 0 ? <p className="px-1 text-[13px] text-ink-soft">없음</p> : (
                <div className="grid gap-4">{groups.nodate.map(p => <Card key={p.id} p={p} reason="nodate" today={today} onDone={onChanged} onOpen={onOpen} />)}</div>
            )}

            <h2 className={head}>검증에서 멈춘 것 <span className="pica-num text-accent">{groups.stuck.length}</span></h2>
            {groups.stuck.length === 0 ? <p className="px-1 text-[13px] text-ink-soft">없음</p> : (
                <div className="grid gap-4">{groups.stuck.map(p => <Card key={p.id} p={p} reason="stuck" today={today} onDone={onChanged} onOpen={onOpen} />)}</div>
            )}

            <details className="mt-6 rounded-[14px] bg-card px-4 py-3 shadow-[0_1px_4px_rgba(30,26,21,.08)]">
                <summary className="cursor-pointer text-[14px] font-bold text-ink">
                    60일 뒤 행사 <span className="pica-num text-accent">{groups.later.length}</span>
                    <span className="ml-2 text-[12.5px] font-medium text-ink-soft">때가 되면 자동으로 공개 대상이 됩니다 — 할 일 없음</span>
                </summary>
                <ul className="mt-2 list-none space-y-1.5 p-0">
                    {groups.later.map(p => {
                        const s = p.content.ai_suggestion?.date_start || "";
                        return (
                            <li key={p.id} className="flex items-baseline gap-2 text-[13.5px] text-ink">
                                <span className="pica-num w-[52px] shrink-0 text-ink-soft">{md(s)}</span>
                                {onOpen
                                    ? <button type="button" onClick={() => onOpen(p)} className="min-w-0 flex-1 truncate text-left text-ink hover:underline">{p.content.title || "제목 없음"}</button>
                                    : <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-ink no-underline hover:underline">{p.content.title || "제목 없음"}</a>}
                                <span className="shrink-0 text-[12px] text-ink-soft">{md(addDays(s, -WINDOW_DAYS))}부터 대상</span>
                            </li>
                        );
                    })}
                </ul>
            </details>

            {groups.ended.length > 0 && <p className="mt-3 px-1 text-[12.5px] text-ink-soft">이미 끝난 것 {groups.ended.length}건은 다음 정기 실행이 «만료»로 정리합니다.</p>}
        </div>
    );
}
