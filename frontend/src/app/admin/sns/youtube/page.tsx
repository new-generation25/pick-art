"use client";

// SNS 관리 › 유튜브 (2026-12-23 운영자 «… 그 안에 인스타그램, 쓰레드, 유튜브»). 보기 전용: 예정(준비·예약)과 게시한 것, 게시한 것은 링크.
// 자료: ops_snapshots sns_youtube(lib/snsPlan.ts) — 예약한 세션이 docs/plan/youtube_schedule.json 에 적고 PC 가 올린다
import { useMemo } from "react";
import { ExternalLink } from "lucide-react";
import { readYoutube, whenLabel, type YoutubePost } from "@/lib/snsPlan";
import { basisLabel, useSnapshot } from "../snapshot";

const at = (p: YoutubePost) => `${p.date || "9999-99-99"} ${p.time || ""}`;
const dur = (s?: number | null) => (s ? `${Math.floor(s / 60) ? `${Math.floor(s / 60)}분 ` : ""}${s % 60}초` : "");

function Row({ p }: { p: YoutubePost }) {
    const posted = p.status === "게시";
    return (
        <li className="rounded-2xl bg-card p-4 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
            <div className="mb-1 flex flex-wrap items-center gap-2 text-[13px]">
                <b className="pica-num text-[15px] text-ink">{whenLabel(p)}</b>
                <span className={`rounded-full px-2 py-0.5 font-semibold ${posted ? "bg-[#e6f4ea] text-[#1e6b35]" : "bg-[#fff1e0] text-[#8a4b00]"}`}>{p.status || "상태 없음"}</span>
                {p.seconds ? <span className="text-ink-soft">{dur(p.seconds)}</span> : null}
            </div>
            <p className="break-words text-[15px] font-semibold text-ink">
                {posted && p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink">{p.title || p.url} <ExternalLink size={14} aria-hidden /></a> : (p.title || "(제목 없음)")}
            </p>
            {p.note && <p className="mt-1 whitespace-pre-wrap text-[13px] text-ink-soft">{p.note}</p>}
        </li>
    );
}

export default function AdminSnsYoutubePage() {
    const snap = useSnapshot("sns_youtube");
    const plan = useMemo(() => readYoutube(snap.data), [snap.data]);
    const planned = useMemo(() => plan.posts.filter(p => p.status !== "게시").sort((a, b) => at(a).localeCompare(at(b))), [plan.posts]);
    const posted = useMemo(() => plan.posts.filter(p => p.status === "게시").sort((a, b) => at(b).localeCompare(at(a))), [plan.posts]);

    return (
        <div className="pt-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="pica-display text-[25px] leading-tight text-ink">유튜브</h1>
                    <p className="mt-0.5 text-[13px] text-ink-soft">예정과 게시한 영상을 보기만 합니다. {basisLabel(snap.updatedAt)}</p>
                </div>
                <div className="flex gap-2">
                    {plan.manage && <a href={plan.manage} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-ink no-underline shadow-[0_1px_4px_rgba(30,26,21,.12)]">스튜디오 <ExternalLink size={14} aria-hidden /></a>}
                    {plan.profile && <a href={plan.profile} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-ink no-underline shadow-[0_1px_4px_rgba(30,26,21,.12)]">채널 <ExternalLink size={14} aria-hidden /></a>}
                </div>
            </div>
            {snap.error && <p className="mt-3 text-[14px] font-semibold text-red-700">읽지 못했습니다: {snap.error}</p>}
            {snap.loading ? <p className="py-8 text-center text-ink-soft">불러오는 중…</p> : (<>
                <h2 className="pica-display mt-6 text-[19px] text-ink">예정 <span className="pica-num text-accent">{planned.length}</span></h2>
                {planned.length ? <ul className="mt-3 grid gap-3">{planned.map((p, i) => <Row key={`u-${i}`} p={p} />)}</ul>
                    : <p className="py-4 text-[14px] text-ink-soft">준비·예약 중인 영상이 없습니다.</p>}
                <h2 className="pica-display mt-6 text-[19px] text-ink">게시함 <span className="pica-num text-accent">{posted.length}</span></h2>
                {posted.length ? <ul className="mt-3 grid gap-3">{posted.map((p, i) => <Row key={`p-${i}`} p={p} />)}</ul>
                    : <p className="py-4 text-[14px] text-ink-soft">게시한 영상이 없습니다.</p>}
            </>)}
        </div>
    );
}
