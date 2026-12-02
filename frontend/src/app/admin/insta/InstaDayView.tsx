"use client";

// 현황 › 인스타그램 › «그날 활동» (운영자 2026-11-29 «활동리포트도 피카앱으로», 설계 docs/plan/admin_activity_design_2026-11-29).
// ◀ 날짜 ▶ 로 최근 30일 가운데 하루를 골라 타일 8개 · 그날 회차 · 활동 목록을 본다. 숫자는 lib/instaActivity.ts 가 센다.
// 활동 목록에는 DM 을 보낸 계정과 남긴 말이 들어 있다 — 관리자만 읽는 ops_snapshots 에서만 읽고 공개 화면에는 쓰지 않는다.

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { limitsOn, addDay, dayLabel, dayView, hhmm, igLink, type Activity, type ActKind, type DailyRow, type RunRow, type StatRow } from "@/lib/instaActivity";

const STATUS_LABEL: Record<string, string> = { done: "끝남", running: "기록 때 진행 중", failed: "실패", stopped: "멈춤" };
const nf = (v: number | null | undefined) => (typeof v === "number" ? v.toLocaleString("ko-KR") : "—");
const card = "rounded-[14px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.08)]";

/** limit: «n / 한도»로 보이는 한도 · of: «n / m»의 m(한도가 아닌 다른 숫자) · cap: 화면에는 안 쓰고 넘었는지만 보는 한도 */
function Tile({ label, value, limit, of, cap, sub }: { label: string; value: number | null; limit?: number; of?: number | null; cap?: number; sub?: string }) {
    const max = limit ?? cap;
    const over = max != null && value != null && value > max;
    return (
        <div className={`${card} px-4 py-3`}>
            <p className="text-[12.5px] font-semibold text-ink-soft">{label}</p>
            <p className="pica-num mt-0.5 text-[24px] font-bold leading-tight text-ink">
                <span className={over ? "text-[#b4540a]" : ""}>{nf(value)}</span>
                {limit != null && <span className="text-[15px] font-semibold text-ink-soft"> / {limit}</span>}
                {limit == null && of !== undefined && <span> / {nf(of)}</span>}
            </p>
            {over && <p className="text-[12px] font-semibold text-[#b4540a]">한도를 넘었습니다</p>}
            {sub && <p className="mt-0.5 text-[12px] text-ink-soft">{sub}</p>}
        </div>
    );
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
        <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-t border-[color-mix(in_srgb,var(--pk-ink)_10%,transparent)] px-4 py-2 text-[13.5px] text-ink first:border-t-0">
            <span className="pica-num w-11 shrink-0 text-[12.5px] text-ink-soft">{t || "—"}</span>
            {a.account && (acc
                ? <a href={acc} target="_blank" rel="noopener noreferrer" className="shrink-0 font-semibold text-accent no-underline">{a.account}</a>
                : <span className="shrink-0 font-semibold">{a.account}</span>)}
            {a.name && <span className="shrink-0 text-ink-soft">{a.name}</span>}
            {a.scale && <span className="shrink-0 rounded-md bg-[var(--pk-accent-soft)] px-1.5 text-[11.5px] font-bold text-accent">{a.scale}</span>}
            <span className="min-w-0 flex-1 basis-[220px] [overflow-wrap:anywhere]">
                {a.detail}
                {a.result && <span className="text-ink-soft"> · {a.result}</span>}
            </span>
            {a.link && <a href={a.link} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-0.5 text-[12.5px] font-semibold text-accent no-underline">열기 <ExternalLink size={11} aria-hidden /></a>}
        </li>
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
    const at = updatedAt ? new Date(Date.parse(updatedAt) + 9 * 3600 * 1000).toISOString() : "";
    const atLabel = at ? `${at.slice(5, 7).replace(/^0/, "")}/${at.slice(8, 10).replace(/^0/, "")} ${at.slice(11, 16)} 기준` : "";
    const stepBtn = "flex h-10 w-10 items-center justify-center rounded-full bg-card text-ink shadow-[0_1px_4px_rgba(30,26,21,.12)] disabled:opacity-35";
    const roundOf = (r: string) => v.runs.find(x => x.round === r);

    return (
        <div>
            <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={stepBtn} aria-label="하루 앞" disabled={date <= first} onClick={() => setDate(addDay(date, -1))}><ChevronLeft size={18} /></button>
                <label className="relative">
                    <span className="sr-only">날짜 고르기</span>
                    <input type="date" value={date} min={first} max={today} onChange={e => e.currentTarget.value && setDate(e.currentTarget.value)}
                        className="pica-num h-10 rounded-full bg-card px-4 text-[15px] font-bold text-ink shadow-[0_1px_4px_rgba(30,26,21,.12)]" />
                </label>
                <button type="button" className={stepBtn} aria-label="하루 뒤" disabled={date >= today} onClick={() => setDate(addDay(date, 1))}><ChevronRight size={18} /></button>
                <span className="text-[14px] font-bold text-ink">{dayLabel(date)}{date === today ? " · 오늘" : ""}</span>
                {atLabel && <span className="text-[12.5px] text-ink-soft">{atLabel}(수집기가 올린 시각)</span>}
            </div>

            {v.empty ? (
                <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">이날 활동 기록이 없습니다.</p>
            ) : (
                <>
                    <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-4">
                        <Tile label="게시" value={t.posts} limit={lim.posts} sub={t.postsSmall != null || t.postsPublic != null ? `소규모 ${nf(t.postsSmall)} · 공공 ${nf(t.postsPublic)}` : undefined} />
                        <Tile label="스토리" value={t.stories} />
                        <Tile label="팔로우" value={t.follows} limit={lim.follows} />
                        <Tile label="일반 댓글" value={t.comments} limit={lim.comments} sub={lim.comments === 0 ? "11/29부터 하지 않음 · 좋아요 → 허락 DM" : undefined} />
                        <Tile label="허락 DM" value={t.dms} of={t.dmPermits} cap={lim.dms} sub={`보낸 DM / 허락받은 DM · 하루 보내기 한도 ${lim.dms}`} />
                        <Tile label="새 허락" value={t.newPermits} sub={t.permitsTotal != null ? `누적 ${nf(t.permitsTotal)}` : undefined} />
                        <Tile label="받은 반응" value={t.feedback} sub={`답례 좋아요 ${t.thanksLike} · 답글 ${t.thanksReply}`} />
                        <Tile label="팔로워" value={t.followers} sub={t.followersDate ? `${t.followersDate.slice(5).replace("-", "/")} 숫자 · 7일 조회 ${nf(t.views7d)}` : "숫자 없음"} />
                    </div>

                    <div className="mt-3 grid gap-2.5 md:grid-cols-2">
                        {["1차", "2차"].map((r, i) => {
                            const run = roundOf(r);
                            return (
                                <div key={r} className={`${card} px-4 py-3`}>
                                    <p className="text-[12.5px] font-semibold text-ink-soft">{i === 0 ? "오전 회차" : "오후 회차"}</p>
                                    <p className="mt-0.5 text-[14px] text-ink">
                                        {run
                                            ? <>{(run.start || "").slice(11) || "—"} 시작 · {typeof run.minutes === "number" ? `${Math.round(run.minutes)}분` : "—"} · <b>{STATUS_LABEL[run.status || ""] || run.status || "—"}</b>{typeof run.cache_read_m === "number" ? <span className="text-ink-soft"> · 캐시 {Math.round(run.cache_read_m)}M</span> : null}</>
                                            : <span className="text-ink-soft">{date === today ? `${i === 0 ? "10:00" : "16:00"} 예정이거나 아직 기록 없음` : "기록 없음"}</span>}
                                    </p>
                                </div>
                            );
                        })}
                    </div>

                    <div className="mt-4 grid gap-2.5">
                        {SECTIONS.filter(s => v.lists[s.kind].length).map(s => (
                            <details key={`${date}-${s.kind}`} open={s.open} className={`${card} overflow-hidden`}>
                                <summary className="cursor-pointer select-none px-4 py-2.5 text-[14.5px] font-bold text-ink">
                                    {s.title} <span className="pica-num font-semibold text-ink-soft">{v.lists[s.kind].length}</span>
                                </summary>
                                <ul className="m-0 list-none p-0">{v.lists[s.kind].map(a => <Line key={a.id} a={a} />)}</ul>
                            </details>
                        ))}
                    </div>
                </>
            )}
            <p className="mt-4 px-1 text-[12.5px] text-ink-soft">
                타일의 «n / 한도»는 운영 규칙(피드 8 · 팔로우 12 · 일반 댓글 0)입니다. «허락 DM»은 «그날 보낸 DM / 그날 DM으로 허락받은 수»이고, 보내기 한도 40을 넘으면 표시합니다. 피드 한도는 12/1까지 5, 일반 댓글 한도는 11/28까지 20이었습니다. 숫자는 예약 작업 기록(posted·engaged·dm·feedback)을 센 값이고, 회차가 도는 사이에는 위 «기준» 시각까지의 기록입니다. 최근 30일까지 볼 수 있습니다.
            </p>
        </div>
    );
}
