"use client";

import { useMemo } from "react";
import { PeriodPicker, TrendChart } from "@/components/admin/TrendCharts";
import { Card, ErrorNote, LinkPill, Loading, Pill, SectionHead, StatBand } from "@/components/admin/ui";
import { dayTime, md } from "@/lib/adminTime";
import { ALERT_RULES, SOURCE_KINDS, daysBetween, isActive, lastNewByKind, newByDay, type DayKinds, type SourceKind } from "@/lib/opsStats";
import { BUSAN_DISTRICTS } from "@/lib/regions";
import { appDays } from "./appDaily";
import { loadEvents, summaryOf, supplyOf, useRead } from "./data";
import { BarList, CardTitle, Legend, ReadErrors, softInk } from "./parts";

const KIND_COLOR: Record<SourceKind, string> = {
    KOPIS: "var(--pk-accent)",
    "기관 공식": "color-mix(in srgb, var(--pk-accent) 50%, var(--pk-card))",
    인스타그램: softInk(100),
    큐레이션: softInk(45),
};
// «며칠째 0건» 표시는 «살펴볼 것»과 같은 기준만 쓴다. 나머지 종류는 기준이 없다
const QUIET: Partial<Record<SourceKind, number>> = { KOPIS: ALERT_RULES.kopisQuietDays, "기관 공식": ALERT_RULES.officialQuietDays };

/** 날짜별 쌓은 막대. 막대에 마우스를 올리면 그날 숫자 */
function StackedDays({ days, label }: { days: DayKinds[]; label: string }) {
    const W = 560, H = 170, padL = 30, padB = 22, padT = 8;
    const totals = days.map(d => SOURCE_KINDS.reduce((s, k) => s + d[k], 0));
    const max = Math.max(1, ...totals);
    const step = (W - padL) / days.length;
    const bw = Math.max(3, Math.min(22, step * 0.7));
    const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
    return (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={label} className="mt-2 block">
            {[...new Set([0, Math.round(max / 2), max])].map(v => (
                <g key={v}>
                    <line x1={padL} x2={W} y1={y(v)} y2={y(v)} style={{ stroke: "var(--pk-line)" }} strokeWidth={1} />
                    <text x={padL - 5} y={y(v) + 3.5} fontSize={10.5} textAnchor="end" style={{ fill: "var(--pk-ink-soft)" }}>{v}</text>
                </g>
            ))}
            {days.map((d, i) => {
                let acc = 0;
                const x = padL + i * step + (step - bw) / 2;
                return (
                    <g key={d.day}>
                        <title>{`${md(d.day)} · 합계 ${totals[i]}\n` + SOURCE_KINDS.map(k => `${k} ${d[k]}`).join(" · ")}</title>
                        <rect x={padL + i * step} y={padT} width={step} height={H - padT - padB} fill="transparent" />
                        {SOURCE_KINDS.map(k => {
                            const v = d[k];
                            if (!v) return null;
                            const top = y(acc + v), h = y(acc) - top;
                            acc += v;
                            return <rect key={k} x={x} y={top} width={bw} height={h} style={{ fill: KIND_COLOR[k] }} />;
                        })}
                        {(i === 0 || i === Math.floor((days.length - 1) / 2) || i === days.length - 1) && (
                            <text x={i === days.length - 1 ? W : x} y={H - 6} fontSize={10.5} textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"} style={{ fill: "var(--pk-ink-soft)" }}>{md(d.day)}</text>
                        )}
                    </g>
                );
            })}
        </svg>
    );
}

export function Events({ period, setPeriod }: { period: number; setPeriod: (n: number) => void }) {
    const data = useRead(loadEvents);
    const v = useMemo(() => {
        if (!data?.events) return null;
        const { events, today, districts } = data;
        // 부산은 구·군으로 나눠 본다(행사의 장소가 가진 구·군. 장소가 없거나 구·군을 모르면 «구·군 모름»)
        const busan = new Map<string, number>();
        for (const e of events) {
            if (e.region !== "부산" || !isActive(e, today)) continue;
            const d = (e.venue_id && districts?.[e.venue_id]) || "구·군 모름";
            busan.set(d, (busan.get(d) || 0) + 1);
        }
        const byBusan = [...BUSAN_DISTRICTS.map(d => ({ label: d.name, n: busan.get(d.name) || 0 })),
            ...[...busan].filter(([k]) => !BUSAN_DISTRICTS.some(d => d.name === k)).map(([label, n]) => ({ label, n }))].sort((a, b) => b.n - a.n);
        return { supply: supplyOf(events, today)!, days: newByDay(events, today, period), lastNew: lastNewByKind(events), byBusan };
    }, [data, period]);
    if (!data) return <Loading>행사 숫자를 읽는 중…</Loading>;

    const { today } = data;
    const app = data.app && appDays(data.app, period);
    const small = ["small_active", "small_supply_pct"].map(id => summaryOf(data.snaps).find(r => r.id === id));
    const gnEmpty = v?.supply.emptyRegions.filter(r => r !== "부산").length || 0;
    const busanTotal = v?.supply.byRegion.find(r => r.label === "부산")?.n || 0;

    return (
        <>
            <ReadErrors errors={data.errors} />
            <SectionHead id="new-by-day" title="들어온 행사·출처·접수" right={<PeriodPicker value={period} onChange={setPeriod} />}
                sub={app && (app.updated ? `출처·접수·협약은 정기 실행이 ${dayTime(app.updated)}에 올린 숫자` : "출처·접수·협약 숫자는 아직 올라오지 않았습니다")} />
            <div className="grid gap-2.5 md:grid-cols-2">
                {v ? (
                    <Card>
                        <CardTitle sub={`최근 ${period}일`}>들어온 행사, 출처 종류별</CardTitle>
                        <p className="mt-0.5 text-[12px] leading-snug text-ink-soft">자동 공개·큐레이션·인스타 동의분이 새로 공개된 날 기준</p>
                        <StackedDays days={v.days} label={`최근 ${period}일 출처 종류별 새 행사 수`} />
                        <Legend items={SOURCE_KINDS.map(k => ({ label: k, color: KIND_COLOR[k] }))} />
                        <ul className="m-0 mt-2.5 grid list-none grid-cols-1 gap-x-4 gap-y-0.5 p-0 text-[12.5px] text-ink-soft sm:grid-cols-2">
                            {SOURCE_KINDS.map(k => {
                                const d = v.lastNew[k];
                                const gap = d ? daysBetween(d, today) : null;
                                const quiet = QUIET[k] != null && (gap === null || gap > QUIET[k]);
                                return <li key={k} className={quiet ? "font-semibold text-bad" : ""}>{k} 마지막 {d ? `${md(d)} (${gap === 0 ? "오늘" : `${gap}일 전`})` : "없음"}</li>;
                            })}
                        </ul>
                    </Card>
                ) : <ErrorNote className="self-start">행사를 읽지 못해 그래프를 그리지 않았습니다.</ErrorNote>}
                {app && <>
                    {/* 출처 수 날짜별 그래프(운영자 2026-12-01 «날짜별 '출처수' 그래프는 왜 안보여?» — 전에는 숫자 칸만 있었다). 접지 않는다 */}
                    <TrendChart basis="cumulative" title="출처" unit="곳" points={app.sources}
                        sub={`그날까지 등록된 출처 · 기간 안 새로 넣은 곳 ${app.sourcesNew.toLocaleString("ko-KR")}곳(최근 7일 ${app.sources7.toLocaleString("ko-KR")}곳) · 지역·분야는 «출처 › 통계»`} />
                    <TrendChart basis="daily" kind="bar" headline="sum" title="행사 제보·리플렛 접수" unit="건" points={app.intake}
                        sub={`하루 접수 수(제보+리플렛) · 기간 합계 제보 ${app.tips}건 · 리플렛 ${app.leaflets}건`} />
                    <TrendChart basis="cumulative" title="협약 신청" unit="곳" points={app.partners} sub={`그날까지 들어온 협약 신청 · 기간 안 새 신청 ${app.partnersNew}곳`} />
                </>}
            </div>

            {v && <>
                <SectionHead id="spread" title="활성 행사 분포" right={<LinkPill href="/admin/sources#stats">출처 통계</LinkPill>} />
                <StatBand items={[
                    { label: "활성 행사", value: v.supply.active, sub: `전체 공개 ${data.events!.length.toLocaleString("ko-KR")}건` },
                    ...small.flatMap(m => m ? [{ label: m.name || "", value: `${m.value ?? "—"}${m.unit || ""}`, title: m.what }] : []),
                    { label: "포스터 없는 활성 행사", value: v.supply.noPoster },
                ]} />
                <div className="mt-2.5 grid items-start gap-2.5 md:grid-cols-3">
                    <Card>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <CardTitle>경남 시군</CardTitle>
                            {gnEmpty > 0 && <Pill tone="warn">0건 {gnEmpty}곳</Pill>}
                        </div>
                        <BarList rows={v.supply.byRegion.filter(r => r.label !== "부산")} highlightZero />
                    </Card>
                    <Card>
                        <CardTitle sub={`${busanTotal.toLocaleString("ko-KR")}건 · 장소의 구·군으로 나눔`}>부산 구·군</CardTitle>
                        <BarList rows={v.byBusan} />
                    </Card>
                    <Card>
                        <CardTitle>분야</CardTitle>
                        <BarList rows={v.supply.byCategory} />
                    </Card>
                </div>
            </>}
        </>
    );
}
