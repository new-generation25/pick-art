"use client";

// 출처 › 통계 탭 (운영자 2026-11-29 «소스 db 의 모든 등록단체와 데이터, 그래프를 피카앱에서 통합적으로»).
// 예전 docs/plan/sources_db.html 그래프 탭을 옮겼다: 한눈에 → 늘어난 추이(최근 21일) → 구분·종류·동의 비율
// → 부산 구·군 / 경남 시·군 → 분야(대분류로 묶음) → 지역 × 분야 표. 막대를 누르면 «목록»이 그 조건으로 걸러진다.
// 숫자는 whitelist 를 바로 읽어 센다(lib/sourceStats.ts). KOPIS 는 출처 목록 밖이라 세지 않는다.

import { useMemo, useState } from "react";
import { buildSourceStats, fieldLabel, regionFieldTable, type Count, type RegionBar, type SourceRow } from "@/lib/sourceStats";
import { todayKST } from "@/lib/utils";

export type SourcePick = { region?: string; field?: string; role?: string };

const nf = (n: number) => n.toLocaleString("ko-KR");
const md = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
const OPS = [1, 0.7, 0.45, 0.25, 0.15];

function H2({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
    return <h2 className="mb-2 flex flex-wrap items-baseline gap-x-2 border-b-2 border-ink pb-1 text-[17px] font-bold text-ink">{children}{sub && <span className="text-[13px] font-normal text-ink-soft">{sub}</span>}</h2>;
}

const card = "rounded-[14px] bg-card p-3 shadow-[0_1px_4px_rgba(30,26,21,.08)]";

function Trend({ points, base }: { points: { day: string; added: number; total: number; byRole: Record<string, number> }[]; base: number }) {
    const W = 940, Hh = 250, L = 48, R = 64, T = 26, B = 30;
    const pw = W - L - R, ph = Hh - T - B;
    const vals = points.map(p => p.total);
    const lo = Math.floor(Math.min(base, ...vals) / 100) * 100;
    const hi = Math.max(...vals, lo + 1);
    const top = Math.ceil(hi / 100) * 100 || 100;
    const ticks: number[] = [];
    for (let t = lo; t <= top; t += Math.max(100, Math.ceil((top - lo) / 500) * 100)) ticks.push(t);
    const n = points.length, slot = pw / Math.max(n - 1, 1);
    const X = (i: number) => L + slot * i;
    const Y = (v: number) => T + ph - ph * (v - lo) / ((top - lo) || 1);
    const pts = points.map((p, i) => `${X(i).toFixed(1)},${Y(p.total).toFixed(1)}`).join(" ");
    return (
        <svg viewBox={`0 0 ${W} ${Hh}`} width="100%" role="img" aria-label={`최근 ${n}일 누적 출처 수와 날마다 추가한 수`} className="block overflow-visible">
            {ticks.map(t => (
                <g key={t}>
                    <line x1={L} x2={W - R} y1={Y(t)} y2={Y(t)} stroke="var(--pk-ink-soft)" strokeOpacity={0.2} />
                    <text x={L - 8} y={Y(t)} fontSize={11.5} textAnchor="end" dominantBaseline="central" fill="var(--pk-ink-soft)" className="pica-num">{nf(t)}</text>
                </g>
            ))}
            {points.map((p, i) => (i === 0 || i === n - 1 || new Date(`${p.day}T00:00:00Z`).getUTCDay() === 1) && (
                <text key={p.day} x={X(i)} y={Hh - 8} fontSize={11.5} textAnchor="middle" fill="var(--pk-ink-soft)" className="pica-num">{md(p.day)}</text>
            ))}
            <polygon points={`${X(0)},${T + ph} ${pts} ${X(n - 1)},${T + ph}`} fill="var(--pk-accent)" fillOpacity={0.1} />
            <polyline points={pts} fill="none" stroke="var(--pk-accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {points.map((p, i) => p.added > 0 && (
                <g key={p.day}>
                    <circle cx={X(i)} cy={Y(p.total)} r={4} fill="var(--pk-accent)" stroke="var(--pk-card)" strokeWidth={2} />
                    <text x={X(i)} y={Y(p.total) - 10} fontSize={12} textAnchor="middle" fill="var(--pk-ink)" className="pica-num">+{nf(p.added)}</text>
                </g>
            ))}
            <text x={X(n - 1) + 8} y={Y(vals[n - 1])} fontSize={13} fontWeight={700} dominantBaseline="central" fill="var(--pk-ink)" className="pica-num">{nf(vals[n - 1])}곳</text>
            {points.map((p, i) => (
                <rect key={p.day} x={X(i) - slot / 2} y={T} width={slot} height={ph} fill="transparent">
                    <title>{`${md(p.day)}: 이날 추가 ${p.added}곳 · 누적 ${p.total}곳` + (p.added ? ` (${Object.entries(p.byRole).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")})` : "")}</title>
                </rect>
            ))}
        </svg>
    );
}

function Share({ title, items, onPick }: { title: string; items: Count[]; onPick?: (label: string) => void }) {
    const tot = items.reduce((t, [, v]) => t + v, 0) || 1;
    return (
        <div className="mt-3">
            <h3 className="mb-1.5 text-[14.5px] font-bold text-ink">{title} <span className="text-[13px] font-normal text-ink-soft">{nf(tot)}곳</span></h3>
            <div className="flex h-[22px] overflow-hidden rounded-[5px]" style={{ background: "color-mix(in srgb, var(--pk-ink-soft) 18%, transparent)" }} aria-hidden>
                {items.map(([lab, v], i) => <span key={lab} title={`${lab}: ${nf(v)}곳 (${Math.round(v * 100 / tot)}%)`} style={{ flex: v, minWidth: 2, background: "var(--pk-accent)", opacity: OPS[Math.min(i, 4)] }} />)}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-ink">
                {items.map(([lab, v], i) => {
                    const body = <><i className="mr-1.5 inline-block h-[11px] w-[11px] rounded-[2px] align-[-1px]" style={{ background: "var(--pk-accent)", opacity: OPS[Math.min(i, 4)] }} />{lab} <b className="pica-num">{nf(v)}</b> <small className="text-ink-soft">{Math.round(v * 100 / tot)}%</small></>;
                    return <li key={lab}>{onPick ? <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => onPick(lab)}>{body}</button> : body}</li>;
                })}
            </ul>
        </div>
    );
}

function RegionBars({ title, items, onPick }: { title: string; items: RegionBar[]; onPick: (key: string) => void }) {
    const mx = Math.max(1, ...items.map(i => i.total));
    const tot = items.reduce((t, i) => t + i.total, 0);
    return (
        <div className="min-w-0">
            <h3 className="mb-1.5 text-[14.5px] font-bold text-ink">{title} <span className="text-[13px] font-normal text-ink-soft">{nf(tot)}곳</span></h3>
            <div className={card}>
                {items.map(b => (
                    <button key={b.key} type="button" onClick={() => onPick(b.key)} title={`${b.label}: 출처 ${b.total}곳 · 그중 소규모 ${b.small}곳 — 눌러서 목록 보기`}
                        className="flex w-full items-center gap-2 rounded px-1 py-[3px] text-left hover:bg-[color-mix(in_srgb,var(--pk-ink)_5%,transparent)]">
                        <span className="w-[76px] shrink-0 truncate text-right text-[13px] text-ink">{b.label}</span>
                        <span className="relative h-4 min-w-0 flex-1">
                            <span className="absolute inset-y-0 left-0 rounded-[3px]" style={{ width: `${Math.max(1.5, b.total * 100 / mx)}%`, background: "var(--pk-accent)", opacity: 0.3 }} />
                            {b.small > 0 && <span className="absolute inset-y-0 left-0 rounded-[3px]" style={{ width: `${b.small * 100 / mx}%`, background: "var(--pk-accent)" }} />}
                        </span>
                        <span className="pica-num w-[64px] shrink-0 text-[12.5px] text-ink"><b>{b.total}</b> <span className="text-ink-soft">({b.small})</span></span>
                    </button>
                ))}
            </div>
        </div>
    );
}

export default function SourceStatsView({ rows, onPick }: { rows: SourceRow[]; onPick: (p: SourcePick) => void }) {
    const today = todayKST();
    const s = useMemo(() => buildSourceStats(rows, today), [rows, today]);
    const [onlySmall, setOnlySmall] = useState(false);
    const xt = useMemo(() => regionFieldTable(rows, onlySmall), [rows, onlySmall]);
    const [showDays, setShowDays] = useState(false);
    if (!rows.length) return <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">출처가 없습니다.</p>;
    const roleKey: Record<string, string> = { 단체: "group", 작가: "artist", 기관: "official", 제보: "informant" };
    const fmax = Math.max(1, ...s.fields.flatMap(g => g.items.map(i => i.n)));
    const first = s.trend[0];
    return (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-7 [&>section]:min-w-0">
            <section>
                <H2 sub={`${md(today)} 기준 · 한국 시간`}>한눈에</H2>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                        { v: s.total, l: "출처 목록 전체", main: true },
                        { v: s.small, l: "그중 소규모(단체·작가)" },
                        { v: s.week, l: "최근 7일 추가" },
                        { v: s.consented, l: "소개 허락(상시·임시)" },
                    ].map(k => (
                        <div key={k.l} className={card}>
                            <b className={`pica-num block text-[24px] leading-tight ${k.main ? "text-accent" : "text-ink"}`}>{nf(k.v)}</b>
                            <span className="text-[13px] text-ink-soft">{k.l}</span>
                        </div>
                    ))}
                </div>
            </section>

            <section>
                <H2 sub={`최근 ${s.trend.length}일`}>늘어난 추이</H2>
                <div className={card}><Trend points={s.trend} base={s.base} /></div>
                <p className="mt-2 text-[13px] text-ink-soft">
                    선은 그날까지 쌓인 출처 수, 점 위 숫자는 그날 새로 넣은 수입니다(등록일 기준, 지금 목록에 남은 출처만).
                    {first ? ` ${md(first.day)} 전까지 ${nf(s.base)}곳이 있었습니다.` : ""}
                    {s.peak ? ` 하루 최다는 ${md(s.peak.day)} ${nf(s.peak.n)}곳.` : ""}
                </p>
                <button type="button" className="mt-1 text-[13.5px] font-semibold text-accent" aria-expanded={showDays} onClick={() => setShowDays(v => !v)}>{showDays ? "표 접기" : "표로 보기"}</button>
                {showDays && (
                    <div className="mt-1 overflow-x-auto rounded-[10px] bg-card">
                        <table className="w-full text-[13.5px]">
                            <thead><tr className="text-ink-soft"><th className="px-3 py-1.5 text-left font-semibold">날짜</th><th className="px-3 py-1.5 text-right font-semibold">이날 추가</th><th className="px-3 py-1.5 text-right font-semibold">누적</th></tr></thead>
                            <tbody>{s.trend.filter(p => p.added).map(p => <tr key={p.day} className="border-t border-[color-mix(in_srgb,var(--pk-ink)_12%,transparent)]"><td className="px-3 py-1">{md(p.day)}</td><td className="pica-num px-3 py-1 text-right">{p.added}</td><td className="pica-num px-3 py-1 text-right">{p.total}</td></tr>)}</tbody>
                        </table>
                    </div>
                )}
            </section>

            <section>
                <H2>어떤 출처인가</H2>
                <Share title="구분" items={s.roles} onPick={lab => roleKey[lab] && onPick({ role: roleKey[lab] })} />
                <Share title="종류" items={s.types} />
                <Share title="소개 허락(동의)" items={s.consents} />
            </section>

            <section>
                <H2>어느 지역인가</H2>
                <p className="mb-2 text-[13px] text-ink-soft">막대 전체 = 출처 수, 진한 부분 = 그중 소규모(단체·작가), 괄호 안 숫자가 소규모입니다. 막대를 누르면 «목록»에서 그 지역만 봅니다.</p>
                <div className="grid gap-4 md:grid-cols-2">
                    <RegionBars title="부산 구·군" items={s.busan} onPick={k => onPick({ region: k })} />
                    <RegionBars title="경남 시·군" items={s.gyeongnam} onPick={k => onPick({ region: k })} />
                </div>
                {s.unknownRegion > 0 && <p className="mt-2 text-[13px] text-ink-soft">지역을 모르는 출처 {s.unknownRegion}곳은 빼고 그렸습니다. <button type="button" className="font-semibold text-accent" onClick={() => onPick({ region: "none" })}>목록 보기</button></p>}
            </section>

            <section>
                <H2>어떤 분야인가</H2>
                <div className={`${card} grid gap-3`}>
                    {s.fields.map(g => (
                        <div key={g.big}>
                            <button type="button" onClick={() => onPick({ field: g.key })} className="mb-1 w-full border-b border-[color-mix(in_srgb,var(--pk-ink)_15%,transparent)] pb-0.5 text-left text-[14px] font-bold text-ink hover:text-accent">
                                {g.big} <span className="pica-num text-[12.5px] font-normal text-ink-soft">{g.total}곳</span>
                            </button>
                            {g.items.map(it => (
                                <button key={it.key} type="button" onClick={() => onPick({ field: it.key })} title={`${g.big} · ${it.label}: ${it.n}곳 — 눌러서 목록 보기`}
                                    className="flex w-full items-center gap-2 rounded px-1 py-[2px] text-left hover:bg-[color-mix(in_srgb,var(--pk-ink)_5%,transparent)]">
                                    <span className="w-[104px] shrink-0 truncate text-right text-[13px] text-ink">{it.label}</span>
                                    <span className="relative h-[14px] min-w-0 flex-1"><span className="absolute inset-y-0 left-0 rounded-[3px]" style={{ width: `${Math.max(1.5, it.n * 100 / fmax)}%`, background: "var(--pk-accent)" }} /></span>
                                    <span className="pica-num w-9 shrink-0 text-[12.5px] text-ink">{it.n}</span>
                                </button>
                            ))}
                        </div>
                    ))}
                </div>
                <p className="mt-2 text-[13px] text-ink-soft">여러 분야를 다루는 기관·누리집(복합) {s.mixed}곳과 분야를 적지 않은 계정 {s.noField}곳은 뺐습니다. 분야는 출처 하나의 값이라 행사 하나의 분류와 다를 수 있습니다.</p>
            </section>

            <section>
                <H2>지역 × 분야</H2>
                <div className="mb-2 inline-flex overflow-hidden rounded-full bg-card shadow-[0_1px_4px_rgba(30,26,21,.1)]" role="group" aria-label="보기 범위">
                    {[false, true].map(v => (
                        <button key={String(v)} type="button" aria-pressed={onlySmall === v} onClick={() => setOnlySmall(v)}
                            className={`h-9 px-3.5 text-[13.5px] font-semibold ${onlySmall === v ? "bg-accent text-on-accent" : "text-ink"}`}>{v ? `소규모만 ${s.small}` : `전체 ${s.total}`}</button>
                    ))}
                </div>
                <div className="overflow-x-auto rounded-[10px] bg-card">
                    <table className="min-w-[680px] text-[13px]">
                        <thead>
                            <tr className="text-[12px] text-ink">
                                <th />
                                {xt.groups.map((g, i) => <th key={i} colSpan={g.span} className="border-b-2 border-[color-mix(in_srgb,var(--pk-ink)_20%,transparent)] px-1 pt-1.5 text-center font-bold">{g.big}</th>)}
                                <th />
                            </tr>
                            <tr className="text-[12px] text-ink-soft">
                                <th className="px-2 py-1 text-left font-semibold">지역</th>
                                {xt.cols.map(c => <th key={c} className="px-1.5 py-1 text-right font-semibold">{fieldLabel(c)}</th>)}
                                <th className="px-2 py-1 text-right font-semibold">계</th>
                            </tr>
                        </thead>
                        <tbody>
                            {xt.lines.map(l => (
                                <tr key={l.label + l.key} className={`border-t border-[color-mix(in_srgb,var(--pk-ink)_10%,transparent)] ${l.kind === "sub" ? "bg-[color-mix(in_srgb,var(--pk-accent)_10%,transparent)] font-bold" : l.kind === "sum" ? "border-t-2 font-bold" : ""}`}>
                                    <th className={`whitespace-nowrap px-2 py-1 text-left ${l.kind === "row" ? "pl-5 font-normal" : ""}`}>
                                        {l.kind === "sum" ? l.label : <button type="button" className="text-left hover:text-accent" onClick={() => onPick({ region: l.key })}>{l.label}</button>}
                                    </th>
                                    {xt.cols.map(c => <td key={c} className="pica-num px-1.5 py-1 text-right">{l.cells.get(c) || ""}</td>)}
                                    <td className="pica-num px-2 py-1 text-right font-bold">{l.total}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p className="mt-2 text-[13px] text-ink-soft">부산은 구·군, 경남은 시·군으로 나눴습니다(확인된 활동 장소의 주소 기준). 분야 열은 앱 행사 분류의 대분류 아래로 묶었습니다. 누리집·블로그는 분야를 «복합»으로 셉니다. KOPIS(부산·경남 공연 전체)는 출처 목록 밖에서 따로 수집해 이 숫자에 들어가지 않습니다.</p>
            </section>
        </div>
    );
}
