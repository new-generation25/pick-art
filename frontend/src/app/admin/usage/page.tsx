"use client";

// 현황 › 전송량 (2026-12-23 운영자 «이 내용을 '현황' 아래에 메뉴로 추가해 넣어»).
// Supabase 무료 한도(전송량 5GB/월)를 넘겨 유예 중인 문제: 하루 전송량, 이번 주기 누계·예상, 고친 것(배포 여부), 원인, 남은 후보.
// 자료: ops_snapshots.supabase_usage — PC 예약 작업 pick-art-supabase-usage(매일 22시)가 대시보드 숫자를 적고
// collector/tools/publish_supabase_usage.py 로 올린다. 보기 전용.
import { useMemo } from "react";
import { ExternalLink } from "lucide-react";
import { dayTone, projectByCycle, projectByRecent, readUsage, recentAvgMb, verdictOf, type UsageDay, type UsageMeta } from "@/lib/egressUsage";
import { basisLabel, useSnapshot } from "../sns/snapshot";

const WARN = "text-[#9a4b12]";
const fmtGb = (x: number | null | undefined) => (x == null ? "—" : `${x.toFixed(2)}GB`);
const fmtMb = (x: number | null | undefined) => (x == null ? "—" : `${Math.round(x)}MB`);
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

function Tile({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
    return (
        <div className="rounded-2xl bg-card p-4 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
            <p className="text-[12.5px] font-semibold text-ink-soft">{label}</p>
            <p className={`pica-num mt-1 text-[24px] font-bold leading-none ${warn ? WARN : "text-ink"}`}>{value}</p>
            {sub && <p className="mt-1.5 text-[12px] leading-snug text-ink-soft">{sub}</p>}
        </div>
    );
}

/** 하루 막대(PostgREST·저장소 쌓기) + 목표 100MB·한도 속도 160MB 선 */
function DayBars({ days, meta }: { days: UsageDay[]; meta: UsageMeta }) {
    const shown = days.slice(-21);
    const top = Math.max(meta.daily_quota_mb * 1.25, ...shown.map(d => d.egress_mb || 0));
    const pct = (mb: number) => `${Math.min(100, (mb / top) * 100)}%`;
    if (!shown.length) return <p className="rounded-xl bg-card px-4 py-3 text-[13.5px] text-ink-soft">아직 하루 숫자가 없습니다.</p>;
    return (
        <div className="rounded-2xl bg-card p-4 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
            <div className="relative h-[200px]">
                {[{ mb: meta.daily_quota_mb, t: `한도 속도 ${meta.daily_quota_mb}MB` }, { mb: meta.target_mb, t: `목표 ${meta.target_mb}MB` }].map(l => (
                    <div key={l.mb} className="absolute inset-x-0 border-t border-dashed border-ink-soft/50" style={{ bottom: pct(l.mb) }}>
                        <span className="absolute right-0 -top-[18px] text-[11px] font-semibold text-ink-soft">{l.t}</span>
                    </div>
                ))}
                <div className="absolute inset-0 flex items-end gap-1.5">
                    {shown.map(d => {
                        const tone = dayTone(d.egress_mb, meta);
                        const total = d.egress_mb || 0, storage = Math.min(total, d.storage_mb || 0);
                        const color = tone === "over" ? "bg-[#9a4b12]" : tone === "near" ? "bg-ink-soft" : "bg-accent";
                        return (
                            <div key={d.day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                                title={`${d.day} 합계 ${fmtMb(d.egress_mb)} · PostgREST ${fmtMb(d.postgrest_mb)} · 저장소 ${fmtMb(d.storage_mb)}`}>
                                <span className="pica-num mb-0.5 text-[11px] font-bold text-ink">{Math.round(total)}</span>
                                <div className="flex w-full max-w-[34px] flex-col overflow-hidden rounded-t-md" style={{ height: pct(total) }}>
                                    <div className="w-full bg-line" style={{ height: total ? `${(storage / total) * 100}%` : 0 }} />
                                    <div className={`w-full flex-1 ${color}`} />
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
            <div className="mt-1 flex gap-1.5">
                {shown.map(d => <span key={d.day} className="pica-num min-w-0 flex-1 text-center text-[11px] text-ink-soft">{md(d.day)}</span>)}
            </div>
            <p className="mt-2 text-[12px] text-ink-soft">UTC 날짜 기준(대시보드와 같음). 막대 아래 옅은 칸은 저장소(포스터 그림), 나머지는 DB 읽기(PostgREST). 갈색은 한도 속도({meta.daily_quota_mb}MB)를 넘은 날.</p>
        </div>
    );
}

export default function AdminUsagePage() {
    const snap = useSnapshot("supabase_usage");
    const u = useMemo(() => readUsage(snap.data), [snap.data]);
    if (snap.loading) return <p className="pt-6 text-[14px] text-ink-soft">읽는 중…</p>;
    if (!u) return (
        <div className="pt-4">
            <h1 className="pica-display text-[25px] leading-tight text-ink">전송량</h1>
            <p className="mt-3 text-[14px] text-ink-soft">{snap.error ? `읽지 못했습니다: ${snap.error}` : "자료가 아직 올라오지 않았습니다. PC 에서 python collector/tools/publish_supabase_usage.py 를 돌리면 올라옵니다."}</p>
        </div>
    );
    const { meta, cycle, days } = u;
    const byCycle = projectByCycle(cycle, meta.cycle_days);
    const byRecent = projectByRecent(days, cycle, meta.cycle_days, 3);
    const v = verdictOf(byRecent ?? byCycle, meta.quota_gb);
    const last = [...days].reverse().find(d => d.egress_mb != null);
    const avg3 = recentAvgMb(days, 3, cycle?.start);
    const waiting = u.fixes.filter(f => f.deploy === "배포 대기").length;

    return (
        <div className="pt-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="pica-display text-[25px] leading-tight text-ink">전송량</h1>
                    <p className="mt-0.5 max-w-3xl text-[13px] leading-relaxed text-ink-soft">
                        Supabase {meta.plan || "Free"} 플랜은 한 달(주기) 전송량 {meta.quota_gb}GB 까지입니다 — 하루 평균 {meta.daily_quota_mb}MB, 목표는 {meta.target_mb}MB 아래.
                        {meta.grace_until && <> 지난 주기에 넘겨 <b className="text-ink">{meta.grace_until.replace(/^(\d+)-(\d+)-(\d+)$/, "$1년 $2월 $3일")}까지 유예</b> 중이고, 그때도 넘는 속도면 프로젝트가 제한됩니다.</>}
                        {" "}{basisLabel(snap.updatedAt)}
                    </p>
                </div>
                {meta.dashboard && <a href={meta.dashboard} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-ink no-underline shadow-[0_1px_4px_rgba(30,26,21,.12)]">Supabase 사용량 <ExternalLink size={14} aria-hidden /></a>}
            </div>

            <div className={`mt-4 rounded-2xl px-4 py-3 text-[15px] font-bold ${v === "over" ? "bg-[#fff1e0] text-[#8a4b00]" : v === "in" ? "bg-[var(--pk-accent-soft)] text-accent" : "bg-card text-ink-soft"}`}>
                {v === "over" ? "한도 넘는 속도" : v === "in" ? "한도 안" : "아직 판단할 숫자가 없음"}
                {last && <span className="ml-2 font-semibold">· 마지막 하루({md(last.day)}) {fmtMb(last.egress_mb)}</span>}
                {waiting > 0 && <span className="ml-2 text-[13px] font-semibold">· 고친 것 {waiting}건이 아직 배포 대기라 숫자에 안 들어갔습니다</span>}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
                <Tile label="이번 주기 누계" value={fmtGb(cycle?.egress_gb)} sub={cycle?.start ? `${md(cycle.start)}부터 · ${cycle.checked_at ? `${md(cycle.checked_at.slice(0, 10))} 읽음` : ""}` : undefined} />
                <Tile label="주기 끝 예상(최근 3일 속도)" value={fmtGb(byRecent)} warn={byRecent != null && byRecent > meta.quota_gb} sub={avg3 != null ? `최근 3일 평균 ${fmtMb(avg3)}/일` : undefined} />
                <Tile label="주기 끝 예상(주기 평균)" value={fmtGb(byCycle)} warn={byCycle != null && byCycle > meta.quota_gb} sub={`한도 ${meta.quota_gb}GB`} />
                <Tile label="지난 주기" value={fmtGb(meta.prev_cycle?.egress_gb)} warn={(meta.prev_cycle?.egress_gb ?? 0) > meta.quota_gb}
                    sub={meta.prev_cycle ? `${md(meta.prev_cycle.start)}~${md(meta.prev_cycle.end)} · 캐시 ${fmtGb(meta.prev_cycle.cached_egress_gb)}` : undefined} />
            </div>

            <h2 className="mb-2 mt-6 px-1 text-[15px] font-bold text-ink">하루 전송량</h2>
            <DayBars days={days} meta={meta} />

            <h2 className="mb-2 mt-6 px-1 text-[15px] font-bold text-ink">고친 것 <span className="pica-num text-[13px] font-semibold text-ink-soft">{u.fixes.length}건</span></h2>
            <div className="overflow-x-auto rounded-2xl bg-card shadow-[0_1px_4px_rgba(30,26,21,.1)]">
                <table className="w-full min-w-[640px] text-left text-[13px]">
                    <thead className="text-[12px] text-ink-soft">
                        <tr className="border-b border-line"><th className="px-3 py-2 font-semibold">날짜</th><th className="px-3 py-2 font-semibold">어디</th><th className="px-3 py-2 font-semibold">무엇</th><th className="px-3 py-2 font-semibold">반영</th></tr>
                    </thead>
                    <tbody>
                        {[...u.fixes].reverse().map((f, i) => (
                            <tr key={`${f.commit}-${i}`} className="border-b border-line/60 align-top last:border-0">
                                <td className="pica-num whitespace-nowrap px-3 py-2 text-ink-soft">{md(f.date)}</td>
                                <td className="whitespace-nowrap px-3 py-2 text-ink">{f.where}</td>
                                <td className="px-3 py-2 text-ink">{f.what}{f.effect && <span className="block text-[12px] text-ink-soft">{f.effect}</span>}</td>
                                <td className={`whitespace-nowrap px-3 py-2 font-semibold ${f.deploy === "배포 대기" ? WARN : "text-ink-soft"}`}>{f.deploy || "—"}{f.commit && <span className="pica-num block text-[11px] font-normal text-ink-soft">{f.commit}</span>}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            {u.causes.length > 0 && <>
                <h2 className="mb-2 mt-6 px-1 text-[15px] font-bold text-ink">원인 조사</h2>
                <ul className="grid gap-1.5 rounded-2xl bg-card p-4 text-[13.5px] leading-relaxed text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]">
                    {u.causes.map((c, i) => <li key={i}><span className="pica-num mr-2 text-ink-soft">{md(c.date)}</span>{c.text}</li>)}
                </ul>
            </>}

            {u.remaining.length > 0 && <>
                <h2 className="mb-2 mt-6 px-1 text-[15px] font-bold text-ink">남은 후보</h2>
                <ul className="grid list-disc gap-1.5 rounded-2xl bg-card p-4 pl-8 text-[13.5px] leading-relaxed text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]">
                    {u.remaining.map((r, i) => <li key={i}>{r}</li>)}
                </ul>
            </>}
            {meta.warning && <p className="mt-4 px-1 text-[12px] text-ink-soft">대시보드 경고 문구: «{meta.warning}»</p>}
        </div>
    );
}
