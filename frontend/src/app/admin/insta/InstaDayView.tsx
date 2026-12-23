"use client";

// 현황 › 인스타 활동 › «그날 활동» (운영자 2026-11-29 «활동리포트도 피카앱으로», 설계 docs/plan/admin_activity_design_2026-11-29).
// ◀ 날짜 ▶ 로 최근 30일 가운데 하루를 골라 숫자 8칸 · 그날 회차 · 활동 목록을 본다. 숫자는 lib/instaActivity.ts 가 센다.
// 활동 목록에는 DM 을 보낸 계정과 남긴 말이 들어 있다 — 관리자만 읽는 ops_snapshots 에서만 읽고 공개 화면에는 쓰지 않는다.

import { useMemo, useState } from "react";
import { Button } from "@mantine/core";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { Card, Empty, Fold, List, Pill, StatGrid, type Stat } from "@/components/admin/ui";
import { dayTime, md } from "@/lib/adminTime";
import { RUN_STATUS, limitsOn, addDay, dayLabel, dayView, hhmm, igLink, type Activity, type ActKind, type DailyRow, type RunRow, type StatRow } from "@/lib/instaActivity";

const nf = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("ko-KR") : "—");

/** limit: «n / 한도»로 보이는 한도 · of: «n / m»의 m(한도가 아닌 다른 숫자) · cap: 화면에는 안 쓰고 넘었는지만 보는 한도 */
function stat({ label, value, limit, of, cap, sub }: { label: string; value: number | null; limit?: number; of?: number | null; cap?: number; sub?: string }): Stat {
    const max = limit ?? cap;
    const over = max != null && value != null && value > max;
    return {
        label, tone: over ? "warn" : undefined,
        value: <>{nf(value)}{limit != null && <span className="text-[15px] font-semibold text-ink-soft"> / {limit}</span>}{limit == null && of !== undefined && <span> / {nf(of)}</span>}</>,
        sub: over ? <><b className="text-warn">한도를 넘었습니다</b>{sub ? ` · ${sub}` : ""}</> : sub,
    };
}

const SECTIONS: { kind: ActKind; title: string; open: boolean }[] = [
    { kind: "게시", title: "올린 게시물", open: true },
    { kind: "허락", title: "새 허락", open: true },
    { kind: "반응", title: "받은 반응", open: false },
    { kind: "답례", title: "보낸 답례", open: false },
    { kind: "DM", title: "보낸 DM", open: false },
    { kind: "허락요청", title: "허락 요청 댓글", open: false },
    { kind: "팔로우", title: "팔로우", open: false },
    { kind: "댓글", title: "댓글", open: false },
    { kind: "스토리", title: "스토리", open: false },
];

function Line({ a }: { a: Activity }) {
    const acc = igLink(a.account);
    const t = hhmm(a.at);
    return (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 py-2 text-[13.5px] text-ink">
            <span className="pica-num w-11 shrink-0 text-[12.5px] text-ink-soft">{t || "—"}</span>
            {a.account && (acc
                ? <a href={acc} target="_blank" rel="noopener noreferrer" className="shrink-0 font-semibold text-accent no-underline">{a.account}</a>
                : <span className="shrink-0 font-semibold">{a.account}</span>)}
            {a.name && <span className="shrink-0 text-ink-soft">{a.name}</span>}
            {a.scale && <Pill>{a.scale}</Pill>}
            <span className="min-w-0 flex-1 basis-[220px] [overflow-wrap:anywhere]">
                {a.detail}
                {a.result && <span className="text-ink-soft"> · {a.result}</span>}
            </span>
            {a.link && <a href={a.link} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-0.5 text-[12.5px] font-semibold text-accent no-underline">열기 <ExternalLink size={11} aria-hidden /></a>}
        </div>
    );
}

export default function InstaDayView({ acts, daily, stats, runs, today, updatedAt }: {
    acts: Activity[]; daily: DailyRow[]; stats: StatRow[]; runs: RunRow[]; today: string; updatedAt?: string;
}) {
    const first = useMemo(() => {
        const ds = acts.map(a => a.date).filter(Boolean).sort();
        const floor = addDay(today, -29);
        return ds[0] && ds[0] > floor ? ds[0] : floor;
    }, [acts, today]);
    const [date, setDate] = useState(today);
    const v = useMemo(() => dayView(date, acts, daily, stats, runs), [date, acts, daily, stats, runs]);
    const lim = limitsOn(date);
    const t = v.tiles;
    const roundOf = (r: string) => v.runs.find(x => x.round === r);

    return (
        <div>
            <div className="mb-2.5 mt-3 flex flex-wrap items-center gap-2">
                <Button size="xs" px={8} variant="default" aria-label="하루 앞" disabled={date <= first} onClick={() => setDate(addDay(date, -1))}><ChevronLeft size={16} aria-hidden /></Button>
                <input type="date" aria-label="날짜 고르기" value={date} min={first} max={today} onChange={e => e.currentTarget.value && setDate(e.currentTarget.value)} className="pica-date" />
                <Button size="xs" px={8} variant="default" aria-label="하루 뒤" disabled={date >= today} onClick={() => setDate(addDay(date, 1))}><ChevronRight size={16} aria-hidden /></Button>
                <span className="text-[14px] font-bold text-ink">{dayLabel(date)}{date === today ? " · 오늘" : ""}</span>
                {updatedAt && <span className="text-[12.5px] text-ink-soft">{dayTime(updatedAt)} 기준(수집기가 올린 시각)</span>}
            </div>

            {v.empty ? <Empty>이날 활동 기록이 없습니다.</Empty> : (
                <>
                    <StatGrid cols="md:grid-cols-4" items={[
                        stat({ label: "게시", value: t.posts, limit: lim.posts, sub: t.postsSmall != null || t.postsPublic != null ? `소규모 ${nf(t.postsSmall)} · 공공 ${nf(t.postsPublic)}` : undefined }),
                        stat({ label: "스토리", value: t.stories }),
                        stat({ label: "팔로우", value: t.follows, limit: lim.follows }),
                        stat({ label: "일반 댓글", value: t.comments, limit: lim.comments, sub: lim.comments === 0 ? "11/29~12/7에는 하지 않음 · 좋아요 → 허락 DM" : undefined }),
                        stat({ label: "허락 DM", value: t.dms, of: t.dmPermits, cap: lim.dms, sub: `보낸 DM / 허락받은 DM · 하루 보내기 한도 ${lim.dms}` }),
                        stat({ label: "새 허락", value: t.newPermits, sub: t.permitsTotal != null ? `누적 ${nf(t.permitsTotal)}` : undefined }),
                        stat({ label: "받은 반응", value: t.feedback, sub: `답례 좋아요 ${t.thanksLike} · 답글 ${t.thanksReply}` }),
                        stat({ label: "팔로워", value: t.followers, sub: t.followersDate ? `${md(t.followersDate)} 숫자 · 7일 조회 ${nf(t.views7d)}` : "숫자 없음" }),
                    ]} />

                    <Card className="mt-2.5" label="그날 회차">
                        <div className="grid gap-x-4 gap-y-1.5 text-[13.5px] text-ink md:grid-cols-2">
                            {["1차", "2차"].map((r, i) => {
                                const run = roundOf(r);
                                return (
                                    <p key={r}>
                                        <b className="mr-2">{i === 0 ? "오전 회차" : "오후 회차"}</b>
                                        {run
                                            ? <>{(run.start || "").slice(11) || "—"} 시작 · {typeof run.minutes === "number" ? `${Math.round(run.minutes)}분` : "—"} · <b className={run.status === "failed" ? "text-bad" : ""}>{RUN_STATUS[run.status || ""] || run.status || "—"}</b>
                                                {typeof run.cache_read_m === "number" && <span className="text-ink-soft" title="예약 작업이 다시 읽은 분량(백만 토큰)"> · 읽은 분량 {Math.round(run.cache_read_m)}M</span>}</>
                                            : <span className="text-ink-soft">{date === today ? `${i === 0 ? "10:00" : "16:00"} 예정이거나 아직 기록 없음` : "기록 없음"}</span>}
                                    </p>
                                );
                            })}
                        </div>
                    </Card>

                    <div className="mt-3">
                        {SECTIONS.filter(s => v.lists[s.kind].length).map(s => (
                            <Fold key={`${date}-${s.kind}`} title={s.title} n={v.lists[s.kind].length} defaultOpen={s.open}>
                                <List className="mb-3">{v.lists[s.kind].map(a => <Line key={a.id} a={a} />)}</List>
                            </Fold>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}
