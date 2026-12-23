"use client";

// 현황 › 인스타 활동 (specs/019 A10, 2026-11-27 운영자 요청 «인스타그램 부분만 따로 볼 수 있게». 12/24 이름을 «인스타그램»에서 바꿈 — SNS 관리의 «인스타그램»과 구분).
// @picka.news 운영 숫자와 추이. 숫자는 수집기가 하루 두 번 올리는 묶음(ops_snapshots)에서 읽는다:
//   insta_stats   날짜별 팔로워·팔로잉·최근 7일 조회/도달/반응/프로필 방문(저녁에 프로필 화면에서 읽은 값)
//   insta_daily   날짜별 게시·팔로우·댓글·허락 댓글·받은 반응·새 허락
//   insta_metrics 운영 지표(kind=summary)
//   insta_runs    회차 기록(예약 작업이 걸린 시간·상태)
//   insta_activity 활동 한 줄씩(최근 30일) — 탭 «그날 활동»(2026-11-29 운영자 «활동리포트도 피카앱으로»)
// 이 화면은 읽기만 한다. 원본은 이 PC의 docs/insta/report/*.json.
// 탭 셋: «그날 활동»(처음 열면 이것) · «추이»(#trend, 운영 현황의 인스타그램 탭과 같은 InstaTrends) · «지표·회차»(#metrics).
//   활동 기록(insta_activity)은 커서 그날 활동·지표 탭을 열 때만 읽는다. stats·daily 는 InstaTrends 와 같은 주소로 읽어 탭을 오가도 다시 받지 않는다.

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { PeriodPicker } from "@/components/admin/TrendCharts";
import InstaTrends from "@/components/admin/InstaTrends";
import { Card, Empty, ErrorNote, Loading, PageHead, Pill, SectionHead, StatBand, Table, Tabs } from "@/components/admin/ui";
import { md } from "@/lib/adminTime";
import { todayKST } from "@/lib/utils";
import { RUN_STATUS, weekCompare, type Activity, type DailyRow, type RunRow, type StatRow } from "@/lib/instaActivity";
import InstaDayView from "./InstaDayView";

const INSTA_ARTIFACT = "https://claude.ai/artifact/EnT4xJRMQW8159WjmqEZrX";

type Tab = "day" | "trend" | "metrics";
const TABS: { key: Tab; label: string }[] = [{ key: "day", label: "그날 활동" }, { key: "trend", label: "추이" }, { key: "metrics", label: "지표·회차" }];
type Metric = { kind: string; id: string; group?: string; name?: string; value?: number | null; unit?: string; target?: string; status?: string; what?: string };
type Snap = { name: string; data: { rows?: unknown[] }; updated_at: string };

const rowsOf = <T,>(s: Snap | undefined): T[] => (Array.isArray(s?.data?.rows) ? (s!.data.rows as T[]) : []);
const byDate = <T extends { date: string }>(rows: T[]) => rows.filter(r => r?.date).sort((a, b) => a.date.localeCompare(b.date));

const HELP = (
    <div className="grid gap-1.5">
        <p><b>그날 활동</b> — «n / 한도»는 그날 쓰던 운영 규칙입니다: 피드 8(12/1까지 5) · 팔로우 12 · 일반 댓글 20(11/29~12/7에는 0). «허락 DM»은 «그날 보낸 DM / 그날 DM으로 허락받은 수»이고, 보내기 한도 40을 넘으면 표시합니다. 숫자는 예약 작업이 남긴 활동 기록을 센 값이고, 회차가 도는 사이에는 «기준» 시각까지의 기록입니다. 최근 30일까지 볼 수 있습니다.</p>
        <p><b>추이</b> — 계정 숫자(팔로워·조회·도달)는 예약 작업이 인스타그램 화면에서 읽어 적은 값이라, 작업이 돌지 않은 날은 비어 있습니다.</p>
        <p><b>지표·회차</b> — 최근 7일과 그 앞 7일, 목표가 있는 운영 지표, 예약 작업(오전 10시·오후 4시)이 걸린 시간입니다.</p>
    </div>
);

export default function AdminInstaPage() {
    const [snaps, setSnaps] = useState<Record<string, Snap> | null>(null);
    const [error, setError] = useState("");
    const [tab, setTab] = useState<Tab | null>(null);   // 주소의 # 를 읽기 전에는 null(추이로 바로 열 때 활동 기록을 받지 않게)
    const [period, setPeriod] = useState(30);
    const today = todayKST();
    useEffect(() => {
        const sync = () => { const h = window.location.hash.slice(1); setTab(TABS.find(t => t.key === h)?.key || "day"); };
        sync();
        window.addEventListener("hashchange", sync);
        return () => window.removeEventListener("hashchange", sync);
    }, []);
    const goTab = (t: Tab) => {
        setTab(t);
        try { history.replaceState(null, "", t === "day" ? window.location.pathname + window.location.search : `#${t}`); } catch { /* 주소만 못 바꿈 */ }
    };

    const needActs = tab === "day" || tab === "metrics";
    useEffect(() => {
        if (!needActs) return;
        let cancelled = false;
        (async () => {
            const res = await Promise.all([["insta_stats", "insta_daily"], ["insta_metrics", "insta_runs", "insta_activity"]]
                .map(names => supabase.from("ops_snapshots").select("name,data,updated_at").in("name", names)));
            if (cancelled) return;
            const err = res.find(r => r.error)?.error;
            if (err) { setError(`인스타 활동을 읽지 못했습니다: ${err.message}`); return; }
            setSnaps(Object.fromEntries(res.flatMap(r => (r.data || []) as Snap[]).map(s => [s.name, s])));
        })();
        return () => { cancelled = true; };
    }, [needActs]);

    const v = useMemo(() => {
        if (!snaps) return null;
        const stats = byDate(rowsOf<StatRow>(snaps.insta_stats));
        const acts = rowsOf<Activity>(snaps.insta_activity).filter(a => a && a.date && a.kind);
        const summary = rowsOf<Metric>(snaps.insta_metrics).filter(m => m.kind === "summary" && m.group !== "공급");
        const allRuns = rowsOf<RunRow>(snaps.insta_runs);
        const runs = [...allRuns].sort((a, b) => String(b.start || b.date).localeCompare(String(a.start || a.date))).slice(0, 10);
        return { stats, daily: byDate(rowsOf<DailyRow>(snaps.insta_daily)), acts, summary, groups: [...new Set(summary.map(m => m.group || ""))], allRuns, runs, week: weekCompare(today, acts, stats) };
    }, [snaps, today]);

    return (
        <div>
            <PageHead title="인스타 활동" desc="@picka.news가 하루에 한 일과 계정 숫자의 흐름을 봅니다." help={HELP} />
            <Tabs label="인스타 활동 보기" items={TABS} value={tab || "day"} onChange={goTab} />

            {tab === "trend" && <>
                <div className="mt-2.5"><PeriodPicker value={period} onChange={setPeriod} /></div>
                <InstaTrends today={today} period={period} />
            </>}
            {tab !== "trend" && (error ? <ErrorNote>{error}</ErrorNote> : !snaps || !v ? <Loading /> : <>
                {tab === "day" && <InstaDayView acts={v.acts} daily={v.daily} stats={v.stats} runs={v.allRuns} today={today} updatedAt={(snaps.insta_activity || snaps.insta_daily || snaps.insta_stats)?.updated_at} />}
                {tab === "metrics" && <MetricsView week={v.week} summary={v.summary} groups={v.groups} runs={v.runs} />}
            </>)}

            <p className="mt-6 px-1 text-[12.5px] text-ink-soft">
                예전에 쓰던 <a href={INSTA_ARTIFACT} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent">활동 리포트(전체)</a>도 볼 수 있습니다.
            </p>
        </div>
    );
}

function MetricsView({ week, summary, groups, runs }: { week: ReturnType<typeof weekCompare>; summary: Metric[]; groups: string[]; runs: RunRow[] }) {
    return (
        <>
            <SectionHead title="최근 7일과 그 전 7일" sub="오늘 포함 7일과 그 앞 7일 · 활동 기록을 센 값" />
            <StatBand items={week.map(w => {
                const d = w.recent != null && w.prev != null ? w.recent - w.prev : null;
                return {
                    label: w.label,
                    value: w.recent == null ? "—" : `${w.key === "followers" && w.recent > 0 ? "+" : ""}${w.recent.toLocaleString("ko-KR")}`,
                    sub: <>그 전 {w.prev == null ? "—" : w.prev.toLocaleString("ko-KR")}{d != null && d !== 0 && <b className="pica-num ml-1 text-ink">{d > 0 ? "▲" : "▼"}{Math.abs(d).toLocaleString("ko-KR")}</b>}</>,
                };
            })} />

            <SectionHead title="운영 지표" sub="목표가 있는 것은 충족 여부를 함께" />
            {summary.length === 0 ? <Empty>아직 올라온 운영 지표가 없습니다.</Empty> : (
                <div className="grid gap-2.5 md:grid-cols-2">
                    {groups.map(g => (
                        <Card key={g} label={g || "기타"}>
                            <h3 className="text-[13px] font-bold text-ink-soft">{g || "기타"}</h3>
                            <ul className="mt-1 list-none space-y-1.5 p-0">
                                {summary.filter(m => (m.group || "") === g).map(m => (
                                    <li key={m.id} className="flex items-baseline justify-between gap-3">
                                        <span className="min-w-0 text-[13.5px] text-ink">
                                            {m.name}
                                            {m.what && <span className="block text-[12px] leading-snug text-ink-soft">{m.what}{m.target ? ` · ${m.target}` : ""}</span>}
                                        </span>
                                        <span className="flex shrink-0 items-center gap-1.5">
                                            <span className="pica-num text-[15px] font-bold text-ink">{m.value ?? "—"}{m.unit ? ` ${m.unit}` : ""}</span>
                                            {m.status === "ok" && <Pill tone="ok">목표 충족</Pill>}
                                            {m.status === "warn" && <Pill tone="warn">목표 미달</Pill>}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    ))}
                </div>
            )}

            <SectionHead title="최근 회차" sub="예약 작업(오전 10시·오후 4시)이 걸린 시간" />
            {runs.length === 0 ? <Empty>아직 회차 기록이 없습니다.</Empty> : (
                <Table caption="최근 회차" minWidth={340} head={[{ label: "날짜" }, { label: "회차" }, { label: "시작~끝" }, { label: "걸린 시간", num: true }, { label: "상태" }]}>
                    {runs.map((r, i) => (
                        <tr key={`${r.start}-${i}`}>
                            <td className="pica-num">{md(r.date)}</td>
                            <td>{r.round || "—"}</td>
                            <td className="pica-num whitespace-nowrap">{(r.start || "").slice(11)}~{(r.end || "").slice(11)}</td>
                            <td className="pica-num text-right">{typeof r.minutes === "number" ? `${Math.round(r.minutes)}분` : "—"}</td>
                            <td className={r.status === "failed" ? "font-bold text-bad" : ""}>{RUN_STATUS[r.status || ""] || r.status || "—"}</td>
                        </tr>
                    ))}
                </Table>
            )}
        </>
    );
}
