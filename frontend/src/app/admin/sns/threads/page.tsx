"use client";

// SNS 관리 › 쓰레드 (2026-12-23 운영자 «피카앱에서 예정된 쓰레드 글을 볼 수 있도록 공개판단 옆에 sns관리를 만들고»).
// 보기 전용: 오늘부터 예정된 글을 날짜·시각 순으로, 글 전문과 이어지는 글까지. 바꿀 문구(proposal)가 있으면 «지금 예약된 글»과 나눠 보인다.
// 초안(drafts)은 «예약 안 함». 실제 예약·수정은 Threads 의 예약 관리(manage 주소)에서 한다. 자료: ops_snapshots sns_threads(lib/snsPlan.ts)
import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { kstNow, readThreads, splitByTime, whenLabel, type ThreadPost } from "@/lib/snsPlan";
import { basisLabel, useSnapshot } from "../snapshot";

function Body({ text }: { text?: string | null }) {
    return <p className="whitespace-pre-wrap break-words text-[14.5px] leading-[1.6] text-ink">{text || "(글 없음)"}</p>;
}

function Poll({ items }: { items?: string[] | null }) {
    if (!items?.length) return null;
    return (
        <ul className="mt-2 grid gap-1">
            {items.map((o, i) => <li key={i} className="rounded-lg border border-line px-3 py-1.5 text-[13.5px] text-ink">{o}</li>)}
        </ul>
    );
}

function PostCard({ p, draft = false }: { p: ThreadPost; draft?: boolean }) {
    return (
        <article className="rounded-2xl bg-card p-4 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
                <b className="pica-num text-[15px] text-ink">{whenLabel(p)}</b>
                {p.tag && <span className="rounded-full bg-paper px-2 py-0.5 font-semibold text-ink-soft">#{p.tag}</span>}
                {draft && <span className="rounded-full bg-[#fff1e0] px-2 py-0.5 font-bold text-[#8a4b00]">예약 안 함</span>}
                {p.hold && !draft && <span className="rounded-full bg-[#fff1e0] px-2 py-0.5 font-semibold text-[#8a4b00]">{p.hold}</span>}
            </div>
            {p.proposal ? (
                <div className="grid gap-3 md:grid-cols-2">
                    <div>
                        <p className="mb-1 text-[12.5px] font-bold text-ink-soft">지금 예약된 글</p>
                        <Body text={p.body} />
                    </div>
                    <div className="rounded-xl border-2 border-dashed border-accent/50 p-3">
                        <p className="mb-1 text-[12.5px] font-bold text-accent">바꿀 문구{p.proposal.tag && p.proposal.tag !== p.tag ? ` · #${p.proposal.tag}` : ""}</p>
                        <Body text={p.proposal.body} />
                    </div>
                </div>
            ) : <Body text={p.body} />}
            <Poll items={p.poll} />
            {(p.more || []).map((m, i) => (
                <div key={i} className="mt-3 border-l-2 border-line pl-3">
                    <p className="mb-1 text-[12px] font-semibold text-ink-soft">이어지는 글 {i + 1}</p>
                    <Body text={m} />
                    {i === 0 && <Poll items={p.more_poll} />}
                </div>
            ))}
            {p.use && <p className="mt-3 text-[12.5px] text-ink-soft">답을 쓸 곳: {p.use}</p>}
        </article>
    );
}

export default function AdminSnsThreadsPage() {
    const snap = useSnapshot("sns_threads");
    const plan = useMemo(() => readThreads(snap.data), [snap.data]);
    const [now] = useState(() => kstNow());
    const { upcoming, past } = useMemo(() => splitByTime(plan.posts, now), [plan.posts, now]);
    const drafts = useMemo(() => splitByTime(plan.drafts, "0000-00-00 00:00").upcoming, [plan.drafts]);

    return (
        <div className="pt-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="pica-display text-[25px] leading-tight text-ink">쓰레드</h1>
                    <p className="mt-0.5 text-[13px] text-ink-soft">예정된 글을 보기만 합니다. 예약·수정은 Threads 에서 합니다. {basisLabel(snap.updatedAt)}</p>
                </div>
                <div className="flex gap-2">
                    {plan.manage && <a href={plan.manage} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-ink no-underline shadow-[0_1px_4px_rgba(30,26,21,.12)]">예약 관리 <ExternalLink size={14} aria-hidden /></a>}
                    {plan.profile && <a href={plan.profile} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-ink no-underline shadow-[0_1px_4px_rgba(30,26,21,.12)]">프로필 <ExternalLink size={14} aria-hidden /></a>}
                </div>
            </div>
            {snap.error && <p className="mt-3 text-[14px] font-semibold text-red-700">읽지 못했습니다: {snap.error}</p>}

            {plan.account.length > 0 && (
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {plan.account.map((a, i) => (
                        <div key={i} className="rounded-xl bg-card p-3 shadow-[0_1px_4px_rgba(30,26,21,.08)]">
                            <p className="text-[12px] text-ink-soft">{a.label}</p>
                            <p className="pica-num text-[19px] font-bold text-ink">{a.value}</p>
                            {a.sub && <p className="text-[11.5px] leading-snug text-ink-soft">{a.sub}</p>}
                        </div>
                    ))}
                </div>
            )}

            <h2 className="pica-display mt-6 text-[19px] text-ink">예정된 글 <span className="pica-num text-accent">{upcoming.length}</span></h2>
            {snap.loading ? <p className="py-8 text-center text-ink-soft">불러오는 중…</p>
                : upcoming.length === 0 ? <p className="py-6 text-[14px] text-ink-soft">오늘 이후 예정된 글이 없습니다.</p>
                    : <div className="mt-3 grid gap-3">{upcoming.map((p, i) => <PostCard key={`${p.date}-${p.time}-${i}`} p={p} />)}</div>}

            {drafts.length > 0 && (<>
                <h2 className="pica-display mt-6 text-[19px] text-ink">초안 <span className="pica-num text-accent">{drafts.length}</span></h2>
                <div className="mt-3 grid gap-3">{drafts.map((p, i) => <PostCard key={`d-${i}`} p={p} draft />)}</div>
            </>)}

            {(past.length > 0 || plan.results.length > 0) && (
                <details className="mt-6 rounded-2xl bg-card p-4">
                    <summary className="cursor-pointer text-[15px] font-bold text-ink">지난 글 {past.length} · 반응</summary>
                    {plan.results.length > 0 && (
                        <div className="mt-3 overflow-x-auto">
                            <table className="w-full text-[13px]">
                                <thead><tr className="text-left text-ink-soft"><th className="py-1 pr-2">날짜</th><th className="pr-2">글</th><th className="pr-2 text-right">조회</th><th className="pr-2 text-right">프로필 방문</th><th className="text-right">팔로우</th></tr></thead>
                                <tbody>{plan.results.map((r, i) => (
                                    <tr key={i} className="border-t border-line"><td className="py-1.5 pr-2">{r.date}</td><td className="pr-2">{r.name}{r.kind ? <span className="text-ink-soft"> · {r.kind}</span> : null}</td>
                                        <td className="pica-num pr-2 text-right">{r.views ?? ""}</td><td className="pica-num pr-2 text-right">{r.profile ?? ""}</td><td className="pica-num text-right">{r.follows ?? ""}</td></tr>
                                ))}</tbody>
                            </table>
                            {plan.results[0]?.checked && <p className="mt-1 text-[11.5px] text-ink-soft">확인한 때: {plan.results[0].checked}</p>}
                        </div>
                    )}
                    <div className="mt-3 grid gap-3">{past.map((p, i) => <PostCard key={`p-${i}`} p={p} />)}</div>
                </details>
            )}
        </div>
    );
}
