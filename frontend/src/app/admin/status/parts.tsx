"use client";

import type { ReactNode } from "react";
import { ErrorNote } from "@/components/admin/ui";
import { CHART_GREEN } from "@/components/admin/TrendCharts";

// 운영 현황의 보기들이 같이 쓰는 작은 그림. 막대는 그래프 초록 한 가지, 견주는 값은 보조 글자색의 진하기로 나눈다

/** 카드 안의 제목 한 줄(추이 그래프의 제목과 같은 크기) */
export function CardTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
    return <h3 className="text-[14px] font-bold text-ink">{children}{sub && <span className="ml-1.5 text-[12px] font-normal text-ink-soft">{sub}</span>}</h3>;
}

/** 읽지 못한 것이 있으면 무엇인지 적는다 */
export function ReadErrors({ errors }: { errors: string[] }) {
    return errors.length ? <ErrorNote>읽지 못한 것이 있습니다 — {[...new Set(errors)].join(" · ")}</ErrorNote> : null;
}

/** 가로 막대 목록(시군·분야·들어온 곳). 최댓값 기준 길이 */
export function BarList({ rows, highlightZero, labelWidth = 72 }: { rows: { label: string; n: number }[]; highlightZero?: boolean; labelWidth?: number }) {
    const max = Math.max(1, ...rows.map(r => r.n));
    if (!rows.length) return <p className="mt-2 text-[13px] text-ink-soft">아직 없습니다</p>;
    return (
        <ul className="m-0 mt-2.5 grid list-none gap-1 p-0">
            {rows.map(r => (
                <li key={r.label} className="flex items-center gap-2 text-[13.5px] leading-snug text-ink">
                    <span className={`shrink-0 ${highlightZero && !r.n ? "font-semibold text-warn" : ""}`} style={{ width: labelWidth }}>{r.label}</span>
                    <span className="min-w-0 flex-1"><span className="block h-2.5 rounded-[2px]" style={{ width: `${(r.n / max) * 100}%`, minWidth: r.n ? 2 : 0, background: CHART_GREEN }} /></span>
                    <span className="pica-num w-10 shrink-0 text-right">{r.n.toLocaleString("ko-KR")}</span>
                </li>
            ))}
        </ul>
    );
}

/** 색 점 + 이름 */
export function Legend({ items }: { items: { label: string; color: string }[] }) {
    return (
        <ul className="m-0 mt-1 flex list-none flex-wrap gap-x-3.5 gap-y-1 p-0 text-[12px] text-ink-soft">
            {items.map(i => <li key={i.label} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: i.color }} aria-hidden />{i.label}</li>)}
        </ul>
    );
}

/** 견주는 값의 색: 보조 글자색을 옅게 */
export const softInk = (pct: number) => `color-mix(in srgb, var(--pk-ink-soft) ${pct}%, var(--pk-card))`;
