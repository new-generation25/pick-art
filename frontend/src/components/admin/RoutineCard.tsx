"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { RoutineLine } from "@/lib/adminCounts";

// 정기 실행 한 줄 (예전 «오늘 할 일» 맨 위 → 2026-11-29 5개 메뉴 개편으로 «현황 › 운영 현황» 맨 위로 옮김).
// 마지막 정기 실행 시각·출처 수·실패 수·켜진 경고와 다음 실행 시각.

const RUN_TIMES: [number, number][] = [[10, 0], [16, 0]];   // 정기 실행 시각(한국 시각). 이 PC의 예약 실행과 같아야 한다(2026-11-29 08:20·15:00 → 10:00·16:00)
const kst = (iso: string | Date) => new Date((typeof iso === "string" ? new Date(iso) : iso).getTime() + 9 * 3600 * 1000);
const pad = (n: number) => String(n).padStart(2, "0");

export function dayTime(iso: string): string {
    const d = kst(iso);
    return `${d.getUTCMonth() + 1}.${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** 'M.D부터 · N일째' — 가장 오래 기다린 것의 날짜 */
export function waited(iso: string): string {
    const d = kst(iso);
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    return `${d.getUTCMonth() + 1}.${d.getUTCDate()}부터${days >= 1 ? ` · ${days}일째` : ""}`;
}

function nextRun(): string {
    const now = kst(new Date());
    const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
    const next = RUN_TIMES.find(([h, m]) => h * 60 + m > mins);
    return next ? `오늘 ${pad(next[0])}:${pad(next[1])}` : `내일 ${pad(RUN_TIMES[0][0])}:${pad(RUN_TIMES[0][1])}`;
}

export function RoutineCard({ r, href }: { r: RoutineLine; href?: string }) {
    const alerts = r.openAlerts;
    const missed = r.missed.state === "missed";
    const bad = missed || alerts.length > 0;
    const body = (
        <>
            <div className="flex items-center justify-between gap-3">
                <p className="text-[14.5px] text-ink">
                    {r.missed.state === "none" ? (
                        <b>정기 실행 기록이 아직 없습니다</b>
                    ) : missed ? (
                        <b className="text-[#8f2218]">마지막 정기 실행이 {Math.round(r.missed.hours)}시간 전입니다 ({dayTime(r.missed.lastRunAt)})</b>
                    ) : (
                        <><b>{dayTime(r.missed.lastRunAt)} 정기 실행 끝</b> · 출처 {r.lastRunSources}곳{r.lastRunFailed ? <> · <b className="text-[#8f2218]">실패 {r.lastRunFailed}</b></> : " 정상"}</>
                    )}
                    {alerts.length > 0 && <> · <b className="text-[#8f2218]">경고 {alerts.length}건</b></>}
                    <span className="text-ink-soft"> · 다음 {nextRun()}</span>
                </p>
                {href && <ChevronRight size={18} className="shrink-0 text-ink-soft" aria-hidden />}
            </div>
            {missed && <p className="mt-1 text-[13px] text-ink-soft">예정 시각에 이 PC가 꺼져 있었는지 확인해 주세요. 켜 두면 다음 회차에 이어서 돕니다.</p>}
        </>
    );
    const cls = `block rounded-[14px] px-4 py-3 no-underline ${bad ? "bg-[#fbeae7]" : "bg-card shadow-[0_1px_4px_rgba(30,26,21,.08)]"}`;
    return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}
