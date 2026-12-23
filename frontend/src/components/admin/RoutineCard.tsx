"use client";

import { Inset } from "@/components/admin/ui";
import { dayTime, kstDay, md } from "@/lib/adminTime";
import type { RoutineLine } from "@/lib/adminCounts";

// 정기 실행 한 줄 (예전 «오늘 할 일» 맨 위 → 2026-11-29 5개 메뉴 개편으로 «현황 › 운영 현황» 맨 위로 옮김).
// 마지막 정기 실행 시각·출처 수·실패 수와 다음 실행 시각. 켜진 경고와 실행 누락은 바로 아래 «확인» 단추가 있는 줄로 보인다(운영 현황 Overview).

const RUN_TIMES: [number, number][] = [[10, 0], [16, 0]];   // 정기 실행 시각(한국 시각). 이 PC의 예약 실행과 같아야 한다(2026-11-29 08:20·15:00 → 10:00·16:00)
const pad = (n: number) => String(n).padStart(2, "0");

/** «12/24부터 · N일째» — 가장 오래 기다린 것의 날짜 */
export function waited(iso: string): string {
    const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    return `${md(kstDay(iso))}부터${days >= 1 ? ` · ${days}일째` : ""}`;
}

function nextRun(): string {
    const now = new Date(Date.now() + 9 * 3600 * 1000);
    const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
    const next = RUN_TIMES.find(([h, m]) => h * 60 + m > mins);
    return next ? `오늘 ${pad(next[0])}:${pad(next[1])}` : `내일 ${pad(RUN_TIMES[0][0])}:${pad(RUN_TIMES[0][1])}`;
}

export function RoutineCard({ r }: { r: RoutineLine }) {
    const m = r.missed;
    return (
        <Inset>
            {m.state === "none" ? <b>정기 실행 기록이 아직 없습니다</b>
                : m.state === "missed" ? <b>마지막 정기 실행 {dayTime(m.lastRunAt)} · {Math.round(m.hours)}시간 전</b>
                    : <><b>{dayTime(m.lastRunAt)} 정기 실행 끝</b> · 출처 {r.lastRunSources}곳{r.lastRunFailed ? <> · <b className="text-bad">실패 {r.lastRunFailed}</b></> : " 정상"}</>}
            <span className="text-ink-soft"> · 다음 {nextRun()}</span>
            {m.state === "missed" && <p className="mt-0.5 text-ink-soft">예정 시각에 이 PC가 꺼져 있었는지 확인해 주세요. 켜 두면 다음 회차에 이어서 돕니다.</p>}
        </Inset>
    );
}
