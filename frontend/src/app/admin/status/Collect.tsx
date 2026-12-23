"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAdmin } from "@/components/admin/AdminShell";
import { RoutineSteps } from "@/components/admin/OpsExtras";
import { CHART_GREEN } from "@/components/admin/TrendCharts";
import { Chips, Empty, ErrorNote, InfoNote, LinkPill, Loading, Pill, SectionHead, StatBand, Table, type Tone } from "@/components/admin/ui";
import { dayTime } from "@/lib/adminTime";
import { foundSeries, latestRunRows, runStatusTone, type CollectorRun } from "@/lib/opsStats";
import { loadCollect, snapshotRows, summaryOf, useRead } from "./data";
import { ReadErrors } from "./parts";

const fmt = (v: number | null | undefined) => typeof v === "number" ? v.toLocaleString("ko-KR") : "—";
const RUN_TONE: Record<ReturnType<typeof runStatusTone>, [Tone, string]> = { ok: ["ok", "정상"], bad: ["bad", "실패"], other: ["warn", "건너뜀"] };
/** 살펴볼 출처: 실패했거나 하나도 찾지 못한 곳. 자동 공개 줄의 발견은 공개한 수라 0이어도 이상이 아니다 */
const needsLook = (r: CollectorRun) => runStatusTone(r.status) === "bad" || !!r.fail || (r.found === 0 && r.kind !== "publish");

/** 출처 하나의 최근 found 를 작은 막대로. 오래된 것이 왼쪽. 0 은 빨간 바닥선만 */
function FoundStrip({ points, source }: { points: { run_at: string; found: number }[]; source: string }) {
    const H = 20;
    const max = Math.max(1, ...points.map(p => p.found));
    return (
        <span className="flex items-end gap-0.5" style={{ height: H }} role="img" aria-label={`${source} 최근 ${points.length}회 발견 수`}>
            {points.map(p => (
                <span key={p.run_at} title={`${dayTime(p.run_at)} · 발견 ${p.found}`} className={`w-1.5 shrink-0 rounded-[1px] ${p.found ? "" : "bg-bad"}`}
                    style={{ height: p.found ? Math.max(3, Math.round((p.found / max) * H)) : 2, background: p.found ? CHART_GREEN : undefined }} />
            ))}
        </span>
    );
}

export function Collect() {
    const data = useRead(loadCollect);
    const { counts } = useAdmin();
    const [show, setShow] = useState<"look" | "all">("look");
    const v = useMemo(() => {
        if (!data?.runs) return null;
        const rows = snapshotRows<CollectorRun>(data.runs.collector_runs);
        return { latest: latestRunRows(rows), series: new Map(foundSeries(rows, 10).map(s => [s.source, s.points])) };
    }, [data]);
    if (!data) return <Loading>수집 기록을 읽는 중…</Loading>;

    const summary = summaryOf(data.snaps);
    const pending = summary.find(r => r.id === "pending"), over7 = summary.find(r => r.id === "pending_over7");
    const look = v?.latest.filter(needsLook) || [];
    const rows = show === "look" ? look : v?.latest || [];
    const publish = counts?.items.filter(i => i.group === "publish") || [];

    return (
        <>
            <ReadErrors errors={data.errors} />
            <RoutineSteps />

            <SectionHead id="collector-runs" title="출처별 최근 실행" sub={v?.latest.length ? `${dayTime(v.latest[0].run_at)} 정기 실행` : undefined}
                right={<LinkPill href="/admin/sources#stats">출처 통계</LinkPill>} />
            {!v && <ErrorNote>실행 기록을 읽지 못했습니다.</ErrorNote>}
            {v && !v.latest.length && <Empty>실행 기록이 아직 없습니다</Empty>}
            {v && v.latest.length > 0 && <>
                <Chips className="mb-2" label="보일 출처" value={show} onChange={setShow}
                    items={[{ key: "look", label: "실패·0건", n: look.length }, { key: "all", label: "모든 출처", n: v.latest.length }]} />
                {!rows.length ? <InfoNote>마지막 회차에서 실패하거나 0건인 출처가 없습니다.</InfoNote> : (
                    <Table caption="출처별 최근 실행 결과" minWidth={760} head={[
                        { label: "출처" }, { label: "상태" }, { label: "발견", num: true }, { label: "신규", num: true }, { label: "중복", num: true }, { label: "실패", num: true },
                        { label: "최근 10회 발견" }, { label: "메모" },
                    ]}>
                        {rows.map((r, i) => {
                            const [tone, label] = RUN_TONE[runStatusTone(r.status)];
                            return (
                                <tr key={`${r.source}-${i}`}>
                                    <td>{r.source}{r.kind === "publish" && <span className="block text-[12px] text-ink-soft">발견 = 공개한 수</span>}</td>
                                    <td className="whitespace-nowrap"><Pill tone={tone} title={r.status}>{r.status ? label : "—"}</Pill></td>
                                    <td className={`pica-num text-right ${r.found === 0 && r.kind !== "publish" ? "font-bold text-bad" : ""}`}>{fmt(r.found)}</td>
                                    <td className="pica-num text-right">{fmt(r.new)}</td>
                                    <td className="pica-num text-right">{fmt(r.dup)}</td>
                                    <td className={`pica-num text-right ${r.fail ? "font-bold text-bad" : ""}`}>{fmt(r.fail)}</td>
                                    <td><FoundStrip source={r.source} points={v.series.get(r.source) || []} /></td>
                                    <td className="max-w-[280px] truncate text-[12.5px] text-ink-soft" title={r.note || undefined}>{r.note || ""}</td>
                                </tr>
                            );
                        })}
                    </Table>
                )}
                <p className="mt-1.5 px-1 text-[12px] text-ink-soft">막대는 왼쪽이 오래된 회차이고, 빨간 바닥선은 0건입니다.</p>
            </>}

            <SectionHead title="거른 것·기다리는 것" right={<LinkPill href="/admin/inbox">공개 판단</LinkPill>} />
            <StatBand items={[
                {
                    label: "수집 단계에서 거름", value: data.rejected7 == null || data.dup7 == null ? "—" : data.rejected7 + data.dup7, href: "/admin/inbox?tab=rejected",
                    sub: `최근 7일 · 다루지 않음 ${fmt(data.rejected7)} · 중복 ${fmt(data.dup7)} · 판별 대기 ${fmt(data.screen)}`,
                },
                {
                    label: "인스타 허락 답 대기", value: pending?.value, href: "/admin/inbox?tab=consent",
                    sub: over7 ? `7일 넘은 것 ${fmt(over7.value)}건` : data.snaps ? "인스타 숫자가 아직 없습니다" : undefined, tone: over7?.value ? "warn" : undefined,
                },
                { label: "마지막 새 수집분", value: data.lastRawAt ? dayTime(data.lastRawAt) : data.errors.some(e => e.startsWith("수집분")) ? "—" : "없음", href: "/admin/sources" },
            ]} />
            {publish.length > 0 && (
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-1 text-[13px] text-ink-soft">공개 판단에 있는 것
                    {publish.map(i => <Link key={i.key} href={i.href} className="font-semibold text-accent">{i.label} {counts?.errors.some(e => e.startsWith(`${i.label}:`)) ? "—" : i.count.toLocaleString("ko-KR")}</Link>)}
                </p>
            )}
        </>
    );
}
