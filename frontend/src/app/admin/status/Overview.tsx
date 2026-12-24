"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@mantine/core";
import { useAdmin } from "@/components/admin/AdminShell";
import { RoutineCard } from "@/components/admin/RoutineCard";
import { PeriodPicker, TrendChart } from "@/components/admin/TrendCharts";
import { Card, ErrorNote, Fold, InfoNote, Loading, Pill, SectionHead, StatGrid } from "@/components/admin/ui";
import { dayTime } from "@/lib/adminTime";
import { ackAlert, fetchSurveyRejects, unackAlert } from "@/lib/alertAcks";
import { SOURCE_KINDS, activeByDay, cumulativeByDay, newByDay, type Alert } from "@/lib/opsStats";
import { collectorAlerts, loadOverview, stateAlerts, supplyOf, useRead, visitsOf, type Overview as Data } from "./data";

const MEMBER_GOAL = 10000; // 유료 전환 기준: 가입 회원 1만 명 (docs/PLAN_community_2026-11.md 11절, profiles 행 수)
const LEVEL = { bad: ["bad", "이상"], warn: ["warn", "주의"], info: ["plain", "대기"] } as const;
/** 경고에서 갈 곳의 이름 */
const PLACE: Record<string, string> = { "/admin/sources": "출처", "/admin/venue-survey": "공간 설문", "/admin/insta#metrics": "인스타 지표", "#collect": "수집", "#spread": "행사 분포" };

const go = "whitespace-nowrap text-[13px] font-semibold text-accent";

function AlertLine({ a, action, soft }: { a: Alert; action?: ReactNode; soft?: boolean }) {
    const [tone, label] = LEVEL[a.level];
    const place = a.href ? `${PLACE[a.href] || "보기"} →` : "";
    return (
        <li className="flex items-start gap-2.5 py-1.5">
            <Pill tone={tone}>{label}</Pill>
            <span className={`min-w-0 flex-1 text-[14px] leading-[22px] [overflow-wrap:anywhere] ${soft ? "text-ink-soft" : "text-ink"}`}>
                {a.text}{" "}
                {/* 이 화면 안의 보기(#…)는 주소만 바꾸는 보통 링크라야 보기가 따라 바뀐다 */}
                {a.href && (a.href.startsWith("#") ? <a href={a.href} className={go}>{place}</a> : <Link href={a.href} className={go}>{place}</Link>)}
            </span>
            {action}
        </li>
    );
}
/** 줄이 바뀔 때 숫자만 떨어지지 않게 묶는다 */
const Keep = ({ children }: { children: ReactNode }) => <span className="whitespace-nowrap">{children}</span>;
const lines = "m-0 list-none divide-y divide-line p-0";

export function Overview({ period, setPeriod }: { period: number; setPeriod: (n: number) => void }) {
    const data = useRead(loadOverview);
    return data ? <Body data={data} period={period} setPeriod={setPeriod} /> : <Loading>운영 숫자를 읽는 중…</Loading>;
}

function Body({ data, period, setPeriod }: { data: Data; period: number; setPeriod: (n: number) => void }) {
    const { reload: reloadCounts, counts } = useAdmin();
    const [acks, setAcks] = useState(data.acks);   // «확인»한 경고 열쇠
    const [rejects, setRejects] = useState(data.rejects);   // 공간 설문 거절. 메뉴 숫자를 다시 셀 때 함께 다시 읽는다
    const [ackErr, setAckErr] = useState("");

    // 경고 «확인»/«되돌리기»: 메뉴의 «경고 n» 숫자도 함께 다시 센다
    // (운영자 2026-11-28 «확인 하면 없어지는 걸로»: 확인한 경고는 메뉴 숫자와 «살펴볼 것»에서 빠지고, 다시 켜지면 다시 보인다)
    const toggleAck = async (a: Alert, on: boolean) => {
        if (!a.ackKey) return;
        setAckErr("");
        const err = on ? await ackAlert(a.ackKey, a.text) : await unackAlert(a.ackKey);
        if (err) { setAckErr(`저장하지 못했습니다: ${err}`); return; }
        setAcks(s => { const n = new Set(s); if (on) n.add(a.ackKey!); else n.delete(a.ackKey!); return n; });
        reloadCounts();
        fetchSurveyRejects().then(setRejects, () => {});   // 화면을 연 뒤 들어온 거절도 메뉴와 같게 보인다
    };

    const v = useMemo(() => {
        const supply = supplyOf(data.events, data.today);
        const total = (d: ReturnType<typeof newByDay>[number]) => SOURCE_KINDS.reduce((t, k) => t + d[k], 0);
        return {
            supply, collector: collectorAlerts({ ...data, rejects }), state: stateAlerts(data, supply),
            added7: data.events && newByDay(data.events, data.today, 7).reduce((s, d) => s + total(d), 0),
            active: data.events && activeByDay(data.events, data.today, period),
            added: data.events && newByDay(data.events, data.today, period).map(d => ({ day: d.day, v: total(d) })),
            members: data.memberStamps && cumulativeByDay(data.memberStamps, data.today, period),
        };
    }, [data, rejects, period]);
    const { supply } = v;
    const open = v.collector.lines.filter(a => !acks.has(a.ackKey!));
    const acked = v.collector.lines.filter(a => acks.has(a.ackKey!));
    const visits = visitsOf(data.snaps);
    const m = data.activity;
    const runsUnread = counts?.errors.some(e => e.startsWith("실행 기록"));
    const unread = (what: string) => <ErrorNote className="self-start">{what} 읽지 못해 그래프를 그리지 않았습니다.</ErrorNote>;

    return (
        <>
            <SectionHead id="alerts" title="살펴볼 것" n={open.length ? `경고 ${open.length}` : null} />
            <Card label="살펴볼 것">
                {/* 정기 실행 한 줄: 예전 «오늘 할 일» 맨 위에 있던 것(2026-11-29 5개 메뉴 개편으로 여기로) */}
                {counts && (runsUnread ? <ErrorNote className="">정기 실행 기록을 읽지 못했습니다.</ErrorNote> : <RoutineCard r={counts.routine} />)}
                {open.length + v.state.length === 0 && <InfoNote className="mt-2.5">지금 이상 없음</InfoNote>}
                {open.length > 0 && (
                    <ul className={`${lines} mt-1.5`}>
                        {open.map(a => <AlertLine key={a.ackKey} a={a} action={
                            <Button size="xs" variant="default" className="shrink-0" onClick={() => toggleAck(a, true)}
                                title="확인한 경고는 메뉴의 «경고» 숫자와 이 목록에서 빠집니다. 같은 문제가 다시 켜지면 다시 보입니다.">확인</Button>} />)}
                    </ul>
                )}
                {ackErr && <ErrorNote>{ackErr}</ErrorNote>}
                {v.state.length > 0 && <>
                    <p className="mt-3 text-[12.5px] font-semibold text-ink-soft">지금 상태 — 풀리면 저절로 사라집니다</p>
                    <ul className={`${lines} mt-0.5`}>{v.state.map((a, i) => <AlertLine key={i} a={a} />)}</ul>
                </>}
                {acked.length > 0 && (
                    <Fold title="확인한 경고(아직 풀리지 않음)" n={acked.length}>
                        <ul className={lines}>
                            {acked.map(a => <AlertLine key={a.ackKey} a={a} soft action={
                                <Button size="xs" variant="subtle" color="gray" className="shrink-0" onClick={() => toggleAck(a, false)}>되돌리기</Button>} />)}
                        </ul>
                    </Fold>
                )}
                {v.collector.resolved.length > 0 && (
                    <Fold title="최근 7일 안에 풀린 수집기 경고" n={v.collector.resolved.length}>
                        <ul className={lines}>
                            {v.collector.resolved.map((c, i) => <AlertLine key={i} soft
                                a={{ level: c.level === "bad" ? "bad" : "warn", text: `${c.resolved_at ? `${dayTime(c.resolved_at)} 풀림 · ` : ""}${c.text}` }} />)}
                        </ul>
                    </Fold>
                )}
            </Card>

            <SectionHead id="tiles" title="지금 숫자" />
            <StatGrid cols="md:grid-cols-3 lg:grid-cols-6" items={[
                {
                    label: "회원", value: m?.members, title: "운영자를 뺀 가입 계정. 가입 완료는 프로필 수(운영자 포함, 가입 화면 미완료 제외)",
                    sub: <>
                        유료 전환 기준 {MEMBER_GOAL.toLocaleString("ko-KR")}명 중 가입 완료 {data.members == null ? "—" : `${data.members.toLocaleString("ko-KR")}명`}(운영자 포함)
                        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-soft" aria-hidden>
                            <span className="block h-full bg-accent" style={{ width: `${Math.min(100, ((data.members || 0) / MEMBER_GOAL) * 100)}%`, minWidth: data.members ? 3 : 0 }} />
                        </span>
                    </>,
                },
                { label: "최근 7일 접속", value: m?.active7, sub: m ? <>그중 7일보다 전에 가입한 <Keep>회원 {m.active7_before}</Keep></> : undefined, title: "로그인 기록으로 추정한 회원 수" },
                { label: "최근 7일 방문자", value: visits?.summary.d7.visitors, sub: visits ? `페이지 ${visits.summary.d7.pageviews.toLocaleString("ko-KR")}회 · 국내 접속만` : data.snaps ? "아직 올라온 숫자가 없습니다" : undefined },
                { label: "원본 안내 누름", value: m?.outbound7, sub: m ? <>최근 7일 행사 조회 <Keep>{m.views7.toLocaleString("ko-KR")} 중 {m.views7 ? Math.round(m.outbound7 / m.views7 * 100) : 0}%</Keep></> : undefined },
                { label: "활성 행사", value: supply?.active, sub: supply ? <><Keep>7일 안 {supply.within7}</Keep> · <Keep>30일 {supply.within30}</Keep> · <Keep>60일 {supply.within60}</Keep></> : undefined, title: "끝나지 않은 공개 행사. 아래 숫자는 그 안에 볼 수 있는 것" },
                { label: "최근 7일 새 행사", value: v.added7, sub: "새로 공개된 건수" },
            ]} />

            <SectionHead id="trends" title="추이" right={<PeriodPicker value={period} onChange={setPeriod} />} />
            <div className="grid gap-2.5 md:grid-cols-2">
                {v.active ? <TrendChart basis="level" title="활성 행사" unit="건" points={v.active}
                    sub="그날 볼 수 있던 공개 행사 수. 그사이 숨긴 행사는 빠져 있습니다" /> : unread("행사를")}
                {v.added ? <TrendChart basis="daily" kind="bar" headline="sum" title="새로 공개된 행사" unit="건" points={v.added}
                    sub="새로 공개된 날 기준. 출처 종류별은 «행사·출처» 보기에 있습니다" /> : unread("행사를")}
                {data.snaps ? <TrendChart basis="daily" kind="bar" headline="sum" title="사이트 방문자" unit="명" points={(visits?.daily || []).slice(-period).map(d => ({ day: d.date, v: d.visitors }))}
                    sub="국내 접속만. 최근 30일까지만 올라옵니다" /> : unread("방문 숫자를")}
                {v.members ? <TrendChart basis="cumulative" title="가입 회원" unit="명" points={v.members}
                    sub="그날까지 가입한 회원 수(누적, 운영자 포함)" /> : unread("회원을")}
            </div>
        </>
    );
}
