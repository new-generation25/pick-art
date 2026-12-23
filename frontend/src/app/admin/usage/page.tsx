"use client";

// 현황 › 전송량·저장공간 › 전송량 (2026-12-23 운영자 «이 내용을 '현황' 아래에 메뉴로 추가해 넣어»).
// Supabase 무료 한도(전송량 5GB/월)를 넘겨 유예 중인 문제: 하루 전송량, 이번 주기 누계·예상, 고친 것(배포 여부), 원인, 남은 후보.
// 자료: ops_snapshots.supabase_usage — PC 예약 작업 pick-art-supabase-usage(매일 22시)가 대시보드 숫자를 적고
// collector/tools/publish_supabase_usage.py 로 올린다. 보기 전용.
// 저장공간(/admin/storage)과 메뉴 칩 하나로 묶여 맨 위 탭으로 오간다. 판단에 쓰는 것(판정·숫자·하루 막대)만 펼치고 작업 기록은 접는다(2026-12-24).
import { useMemo } from "react";
import { dayTone, projectByCycle, projectByRecent, readUsage, recentAvgMb, verdictOf, type UsageData, type UsageDay, type UsageMeta } from "@/lib/egressUsage";
import { useSnapshot } from "../sns/snapshot";
import { Card, Empty, ErrorNote, Fold, LinkPill, List, Loading, PageHead, Pill, SectionHead, StatGrid, Table, Tabs } from "@/components/admin/ui";
import { dayTime, md } from "@/lib/adminTime";

const VIEWS = [{ key: "usage", label: "전송량", href: "/admin/usage" }, { key: "storage", label: "저장공간", href: "/admin/storage" }];
const fmtGb = (x: number | null | undefined) => (x == null ? "—" : `${x.toFixed(2)}GB`);
const fmtMb = (x: number | null | undefined) => (x == null ? "—" : `${Math.round(x)}MB`);

/** 하루 막대(아래 = 자료 읽기, 위 옅은 칸 = 포스터 그림) + 목표 100MB·한도 속도 160MB 선 */
function DayBars({ days, meta }: { days: UsageDay[]; meta: UsageMeta }) {
    const shown = days.slice(-21);
    const top = Math.max(meta.daily_quota_mb * 1.25, ...shown.map(d => d.egress_mb || 0));
    const pct = (mb: number) => `${Math.min(100, (mb / top) * 100)}%`;
    // 휴대폰에서는 글자가 겹쳐 숫자·날짜를 하루 걸러 적는다(막대는 모두 그리고, 마지막 날은 늘 적는다)
    const thin = (i: number) => (shown.length > 10 && (shown.length - 1 - i) % 2 ? "invisible sm:visible" : "");
    if (!shown.length) return <Empty>아직 하루 숫자가 없습니다.</Empty>;
    return (
        <Card>
            <div className="relative h-[200px]">
                {[meta.daily_quota_mb, meta.target_mb].map(mb => <div key={mb} className="absolute inset-x-0 border-t border-dashed border-ink-soft/50" style={{ bottom: pct(mb) }} />)}
                <div className="absolute inset-0 flex items-end gap-1 sm:gap-1.5">
                    {shown.map((d, i) => {
                        const tone = dayTone(d.egress_mb, meta);
                        const total = d.egress_mb || 0, storage = Math.min(total, d.storage_mb || 0);
                        const color = tone === "over" ? "bg-warn" : tone === "near" ? "bg-ink-soft" : "bg-accent";
                        return (
                            <div key={d.day} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                                title={`${d.day} 합계 ${fmtMb(d.egress_mb)} · 자료 읽기 ${fmtMb(d.postgrest_mb)} · 포스터 그림 ${fmtMb(d.storage_mb)}`}>
                                <span className={`pica-num mb-0.5 text-[11px] font-bold text-ink ${thin(i)}`}>{Math.round(total)}</span>
                                <div className="flex w-full max-w-[34px] flex-col overflow-hidden rounded-t-md" style={{ height: pct(total) }}>
                                    <div className="w-full bg-line" style={{ height: total ? `${(storage / total) * 100}%` : 0 }} />
                                    <div className={`w-full flex-1 ${color}`} />
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
            <div className="mt-1 flex gap-1 sm:gap-1.5">
                {shown.map((d, i) => <span key={d.day} className="pica-num flex min-w-0 flex-1 justify-center text-[11px] text-ink-soft"><span className={thin(i)}>{md(d.day)}</span></span>)}
            </div>
            <p className="mt-2 text-[12px] text-ink-soft">막대 위쪽 옅은 칸은 포스터 그림, 아래는 앱이 읽은 자료입니다. 점선은 위가 한도 속도 {meta.daily_quota_mb}MB, 아래가 목표 {meta.target_mb}MB이고, 갈색은 한도 속도를 넘은 날입니다. 날짜는 UTC 기준(Supabase 화면과 같음)입니다.</p>
        </Card>
    );
}

export default function AdminUsagePage() {
    const snap = useSnapshot("supabase_usage");
    const u = useMemo(() => readUsage(snap.data), [snap.data]);
    const meta = u?.meta;
    return (
        <div>
            <PageHead title="전송량·저장공간"
                desc={meta ? `Supabase ${!meta.plan || meta.plan === "Free" ? "무료" : meta.plan} 플랜은 한 달 전송량 ${meta.quota_gb}GB까지입니다(하루 평균 ${meta.daily_quota_mb}MB, 목표는 ${meta.target_mb}MB 아래).` : "Supabase 전송량이 한 달 한도 안에 드는지 봅니다."}
                right={meta?.dashboard && <LinkPill href={meta.dashboard} external>Supabase 사용량</LinkPill>} />
            <Tabs label="전송량·저장공간 보기" items={VIEWS} value="usage" />
            {snap.loading ? <Loading />
                : snap.error ? <ErrorNote>전송량을 읽지 못했습니다: {snap.error}</ErrorNote>
                    : !u ? <>
                        <Empty>자료가 아직 올라오지 않았습니다. PC 예약 작업이 매일 22시에 올립니다.</Empty>
                        <Fold title="지금 바로 올리려면"><p className="text-[13px] text-ink-soft">PC에서 python collector/tools/publish_supabase_usage.py 를 실행하면 올라옵니다.</p></Fold>
                    </> : <UsageBody u={u} updatedAt={snap.updatedAt} />}
        </div>
    );
}

function UsageBody({ u, updatedAt }: { u: UsageData; updatedAt: string | null }) {
    const { meta, cycle, days } = u;
    const byCycle = projectByCycle(cycle, meta.cycle_days);
    const byRecent = projectByRecent(days, cycle, meta.cycle_days, 3);
    const v = verdictOf(byRecent ?? byCycle, meta.quota_gb);
    const last = [...days].reverse().find(d => d.egress_mb != null);
    const avg3 = recentAvgMb(days, 3, cycle?.start);
    const waiting = u.fixes.filter(f => f.deploy === "배포 대기").length;
    const over = (gb: number | null | undefined) => (gb != null && gb > meta.quota_gb ? "warn" as const : undefined);
    const records = [`고친 것 ${u.fixes.length}건`, u.causes.length > 0 && `원인 조사 ${u.causes.length}건`, u.remaining.length > 0 && `남은 후보 ${u.remaining.length}건`, meta.warning && "경고 문구"].filter(Boolean).join(" · ");

    return (
        <>
            <Card className="mt-2.5" label="판정">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-ink">
                    <Pill tone={v === "over" ? "warn" : v === "in" ? "ok" : "plain"}>{v === "over" ? "한도 넘는 속도" : v === "in" ? "한도 안" : "아직 판단할 숫자가 없음"}</Pill>
                    {last && <b>마지막 하루({md(last.day)}) {fmtMb(last.egress_mb)}</b>}
                    {updatedAt && <span className="text-[12.5px] text-ink-soft">자료 기준 {dayTime(updatedAt)}</span>}
                </p>
                {meta.grace_until && <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">지난 주기에 넘겨 <b className="text-ink">{meta.grace_until.replace(/^(\d+)-(\d+)-(\d+)$/, "$1년 $2월 $3일")}까지 유예</b> 중이고, 그때도 넘는 속도면 프로젝트가 제한됩니다.</p>}
                {waiting > 0 && <p className="mt-1 text-[13px] font-semibold text-warn">고친 것 {waiting}건이 아직 배포 대기라 숫자에 안 들어갔습니다.</p>}
            </Card>

            <div className="mt-2.5">
                <StatGrid cols="md:grid-cols-4" items={[
                    { label: "이번 주기 누계", value: fmtGb(cycle?.egress_gb), sub: cycle?.start ? `${md(cycle.start)}부터${cycle.checked_at ? ` · ${md(cycle.checked_at)} 읽음` : ""}` : undefined },
                    { label: "주기 끝 예상(최근 3일 속도)", value: fmtGb(byRecent), tone: over(byRecent), sub: avg3 != null ? `최근 3일 평균 ${fmtMb(avg3)}/일` : undefined },
                    { label: "주기 끝 예상(주기 평균)", value: fmtGb(byCycle), tone: over(byCycle), sub: `한도 ${meta.quota_gb}GB` },
                    { label: "지난 주기", value: fmtGb(meta.prev_cycle?.egress_gb), tone: over(meta.prev_cycle?.egress_gb), sub: meta.prev_cycle ? `${md(meta.prev_cycle.start)}~${md(meta.prev_cycle.end)} · 캐시 ${fmtGb(meta.prev_cycle.cached_egress_gb)}` : undefined },
                ]} />
            </div>

            <SectionHead title="하루 전송량" />
            <DayBars days={days} meta={meta} />

            <Fold title={`작업 기록 — ${records}`} className="mt-4">
                {u.fixes.length > 0 && <Table caption="고친 것" minWidth={600} head={[{ label: "날짜" }, { label: "어디" }, { label: "고친 것" }, { label: "반영" }]}>
                    {[...u.fixes].reverse().map((f, i) => (
                        <tr key={`${f.commit}-${i}`}>
                            <td className="pica-num whitespace-nowrap text-ink-soft">{md(f.date)}</td>
                            <td className="whitespace-nowrap">{f.where}</td>
                            <td>{f.what}{f.effect && <span className="block text-[12px] text-ink-soft">{f.effect}</span>}</td>
                            <td className={`whitespace-nowrap font-semibold ${f.deploy === "배포 대기" ? "text-warn" : "text-ink-soft"}`}>{f.deploy || "—"}{f.commit && <span className="pica-num block text-[11px] font-normal text-ink-soft">{f.commit}</span>}</td>
                        </tr>
                    ))}
                </Table>}
                {u.causes.length > 0 && <>
                    <SectionHead title="원인 조사" />
                    <List>{u.causes.map((c, i) => <p key={i} className="px-4 py-2 text-[13.5px] leading-relaxed text-ink"><span className="pica-num mr-2 text-ink-soft">{md(c.date)}</span>{c.text}</p>)}</List>
                </>}
                {u.remaining.length > 0 && <>
                    <SectionHead title="남은 후보" />
                    <List>{u.remaining.map((r, i) => <p key={i} className="px-4 py-2 text-[13.5px] leading-relaxed text-ink">{r}</p>)}</List>
                </>}
                {meta.warning && <p className="mt-3 px-1 text-[12.5px] text-ink-soft">Supabase 화면의 경고 문구: «{meta.warning}»</p>}
            </Fold>
        </>
    );
}
