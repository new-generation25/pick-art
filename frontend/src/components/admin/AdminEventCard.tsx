"use client";

// 관리자 화면의 행사 카드 틀 하나 (specs/024). 공개 판단·행사·세부 갈래가 모두 이 틀을 쓴다
// (운영자 2026-11-29 «공개판단의 행사카드, 행사의 행사카드를 모두 같은 규격으로 통일해. '버튼의 종류만 다르게'»).
// 모양·크기·순서는 여기서만 정한다: 포스터(96×120) | 출처 줄 → 제목 → 날짜·장소 → 갈래 → 이유 → 상태 → 입력 → 본문 두 줄 → 코멘트 수 → 아래 줄.
// 아래 줄 왼쪽은 늘 «원문 열기»·«자세히», 오른쪽은 화면마다 다른 단추(actions).
// 카드(빈 곳)·제목·«자세히»를 누르면 onOpen — 같은 화면 위에 자세히 보기 창을 연다. 피카 안 화면을 새 탭으로 열지 않는다.

import type { ReactNode } from "react";
import { Button } from "@mantine/core";
import { Calendar, ExternalLink, MapPin, MessageSquare } from "lucide-react";
import { ImageWithFallback } from "@/components/ui/ImageWithFallback";
import { opensDetail } from "@/app/admin/inbox/notes";

export type AdminEventCardProps = {
    thumb?: string | null;
    /** 출처 줄(출처 이름·계정·역할 표 …) */
    head?: ReactNode;
    title: string;
    dates: string;
    place: string;
    /** 갈래 한 줄(대분류 › 세부) */
    genre?: string;
    /** 이유 한 줄(공개 판단: 분류 이유, 세부 갈래: 판정 근거) */
    reason?: { label?: string; text: string; tone?: "red" | "dimmed" };
    status?: ReactNode;
    /** 입력 자리(날짜 넣기 등) */
    extra?: ReactNode;
    body?: ReactNode;
    noteCount?: number;
    /** 피카 밖 원본 주소 — 이것만 새 탭으로 연다 */
    originalUrl?: string | null;
    onOpen?: () => void;
    openLabel?: string;
    /** 포스터 앞(공개 후보의 고르기 칸) */
    leading?: ReactNode;
    /** 아래 줄 오른쪽 단추들 — 화면마다 다르다 */
    actions?: ReactNode;
    /** 아래 줄 밑의 안내·결과·펼친 입력 */
    note?: ReactNode;
};

/** 카드 아래 줄 = 자세히 보기 창의 단추 줄(운영자 2026-12-07 «밖이나 안이나 똑같은 버튼이 보이도록»).
 *  왼쪽 «원문 열기»(+ 카드에서는 «자세히»), 오른쪽 처리 단추. 카드와 창이 같은 단추(actions)를 넣는다 */
export function ActionBar({ originalUrl, extra, actions }: { originalUrl?: string | null; extra?: ReactNode; actions?: ReactNode }) {
    return (
        <div className="pica-actions flex flex-wrap items-center gap-x-1.5 gap-y-2 border-t border-line pt-2.5 sm:gap-2" aria-label="처리 단추">
            {originalUrl && (
                <Button component="a" href={originalUrl} target="_blank" rel="noopener noreferrer" variant="subtle" size="xs" color="gray" px="xs" rightSection={<ExternalLink size={12} />}>
                    원문 열기
                </Button>
            )}
            {extra}
            {actions && <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2">{actions}</div>}
        </div>
    );
}

export function AdminEventCard({ thumb, head, title, dates, place, genre, reason, status, extra, body, noteCount = 0, originalUrl, onOpen, openLabel = "자세히", leading, actions, note }: AdminEventCardProps) {
    // 휴대폰: 포스터 옆에는 출처·제목·날짜만, 나머지(이유·상태·단추)는 카드 전체 폭 아래로 내린다. 640px 부터는 모두 포스터 오른쪽
    const cols = leading ? "grid-cols-[auto_96px_minmax(0,1fr)]" : "grid-cols-[96px_minmax(0,1fr)]";
    const below = leading ? "col-span-3 sm:col-span-1 sm:col-start-3" : "col-span-2 sm:col-span-1 sm:col-start-2";
    return (
        <article className={`min-w-0 rounded-[14px] bg-card p-4 shadow-[0_1px_4px_rgba(30,26,21,.08)] ${onOpen ? "cursor-pointer" : ""}`}
            onClick={onOpen ? (e) => { if (opensDetail(e)) onOpen(); } : undefined}>
            <div className={`grid items-start gap-x-3.5 gap-y-2 sm:grid-rows-[auto_1fr] ${cols}`}>
                {leading && <div className="sm:row-span-2">{leading}</div>}
                <div className="relative h-[120px] w-[96px] overflow-hidden rounded-[10px] bg-soft sm:row-span-2">
                    <ImageWithFallback src={thumb || ""} alt="" fill className="object-cover" sizes="96px" referrerPolicy="no-referrer" fallbackText="포스터 없음" />
                </div>
                <div className="flex min-w-0 flex-col gap-1.5">
                    {head && <div className="flex min-w-0 flex-wrap items-center gap-1.5">{head}</div>}
                    <h3 className="text-[16px] font-bold leading-snug text-ink [overflow-wrap:anywhere]">
                        {onOpen
                            ? <button type="button" onClick={onOpen} className="line-clamp-2 cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" aria-label={`${title} 자세히 보기`}>{title}</button>
                            : <span className="line-clamp-2">{title}</span>}
                    </h3>
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[14px] text-ink">
                        <span className="inline-flex min-w-0 items-center gap-1"><Calendar size={14} className="shrink-0 text-ink-soft" aria-hidden />{dates}</span>
                        <span className="inline-flex min-w-0 items-center gap-1"><MapPin size={14} className="shrink-0 text-ink-soft" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{place || "장소 없음"}</span></span>
                    </div>
                </div>
                <div className={`flex min-w-0 flex-col gap-1.5 ${below}`}>
                    {genre && <p className="text-[13px] font-semibold text-ink">{genre}</p>}
                    {reason?.text && <p className={`text-[13px] leading-relaxed [overflow-wrap:anywhere] ${reason.tone === "red" ? "font-semibold text-bad" : "text-ink-soft"}`}>{reason.label || "분류 이유"}: {reason.text}</p>}
                    {status}
                    {extra}
                    {body && <div className="line-clamp-2 text-[13px] leading-relaxed text-ink-soft [overflow-wrap:anywhere]">{body}</div>}
                    {noteCount > 0 && <p className="flex items-center gap-1 text-[12.5px] text-ink-soft"><MessageSquare size={13} aria-hidden />운영자 코멘트 {noteCount}개</p>}
                    <ActionBar originalUrl={originalUrl} extra={onOpen && <Button variant="subtle" size="xs" color="gray" px="xs" onClick={onOpen}>{openLabel}</Button>} actions={actions} />
                    {note}
                </div>
            </div>
        </article>
    );
}
