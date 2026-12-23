"use client";

// 공개·숨김 행사 한 건을 크게 보는 창 (specs/024). 행사 › 행사, 행사 › 세부 갈래의 카드를 누르면 같은 화면 위에 열린다
// (운영자 2026-11-29 «왜 또 새창이 열려», «모두 카드형태로 바꾸고 누르면 상세정보 나오도록»).
// 처리 단추(고치기·숨김·되돌리기·세부 갈래 고르기)는 화면이 children 으로 넣는다 — 카드의 단추와 같다.
// 피카 안 화면(«공개 화면에서 보기»)은 같은 탭으로, 피카 밖 원본 주소만 새 탭으로 연다.
// 원문은 단추 줄의 «원문 열기»와 표의 주소 글자 두 곳이다(왼쪽 큰 단추는 겹쳐서 뺐다, 2026-12-24).

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@mantine/core";
import { dayTime } from "@/lib/adminTime";
import { ActionBar, type AdminEventCardProps } from "./AdminEventCard";
import { AdminModal, Pill } from "./ui";

export type AdminEvent = {
    id: string; title: string; category: string | null; subcategory: string | null; region: string | null; venue: string | null;
    event_date_start: string | null; event_date_end: string | null; source: string | null; original_url: string | null;
    poster_image_url: string | null; price_info: string | null; is_free: boolean | null; description: string | null;
    status: string; hidden_reason?: string | null; hidden_by?: string | null; hidden_at?: string | null;
    subcategory_by?: string | null; subcategory_evidence?: string | null; insta_post_url?: string | null;
};

const md = (d: string | null) => d ? `${d.slice(0, 4)}.${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}` : "";
/** 2026.12.5 ~ 2026.12.7 · 하루면 그 날만 */
export function eventPeriod(e: Pick<AdminEvent, "event_date_start" | "event_date_end">): string {
    if (!e.event_date_start) return "날짜 없음";
    return e.event_date_end && e.event_date_end !== e.event_date_start ? `${md(e.event_date_start)} ~ ${md(e.event_date_end)}` : md(e.event_date_start);
}
export const eventGenre = (e: AdminEvent) => [e.category || "갈래 없음", e.subcategory].filter(Boolean).join(" › ");

/** 행사 한 건 → 카드 틀의 공통 칸. 단추·이유·상태는 화면이 더한다 */
export function eventCardFields(e: AdminEvent): Pick<AdminEventCardProps, "thumb" | "head" | "title" | "dates" | "place" | "genre" | "body" | "originalUrl"> {
    return {
        thumb: e.poster_image_url,
        head: <Pill>{e.source || "출처 없음"}</Pill>,
        title: e.title || "제목 없음",
        dates: eventPeriod(e),
        place: [e.region, e.venue].filter(Boolean).join(" · "),
        genre: eventGenre(e),
        body: (e.description || "").trim() || undefined,
        originalUrl: e.original_url,
    };
}

/** 숨긴 사람 칸에 수집기 도구(hide_events.py)가 적는 값 → 화면 말 */
export const HIDDEN_BY: Record<string, string> = { "세션: hide_events": "작업 세션" };

const BY: Record<string, string> = { admin: "운영자 확정", kopis: "KOPIS 장르", rule: "규칙 판정" };

export function AdminEventDetail({ ev, onClose, children }: { ev: AdminEvent | null; onClose: () => void; children?: ReactNode }) {
    return (
        <AdminModal opened={!!ev} onClose={onClose} size="xl" title="행사 자세히">
            {ev && <Body key={ev.id} ev={ev}>{children}</Body>}
        </AdminModal>
    );
}

function Body({ ev, children }: { ev: AdminEvent; children?: ReactNode }) {
    const [imgOk, setImgOk] = useState(true);
    const label = "text-[12px] font-bold text-ink-soft";
    const row = (k: string, v: ReactNode) => (
        <div className="grid grid-cols-[64px_minmax(0,1fr)] gap-2 py-1.5 text-[14px]">
            <span className={label + " pt-0.5"}>{k}</span><span className="min-w-0 text-ink" style={{ wordBreak: "break-word" }}>{v}</span>
        </div>
    );
    return (
        <div className="grid gap-4 md:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
            <div>
                {ev.poster_image_url && imgOk
                    // eslint-disable-next-line @next/next/no-img-element -- 공식 출처의 포스터 주소를 그대로 보여 준다(관리자만 보는 창)
                    ? <img src={ev.poster_image_url} alt="" referrerPolicy="no-referrer" onError={() => setImgOk(false)} className="max-h-[420px] w-full rounded-[12px] bg-soft object-contain" />
                    : <div className="flex h-[180px] items-center justify-center rounded-[12px] bg-soft px-4 text-center text-[13px] leading-[1.5] text-ink-soft">{ev.poster_image_url ? "포스터를 불러오지 못했습니다." : "포스터 없음"}</div>}
                {ev.status === "PUBLISHED" && (
                    <Button component={Link} href={`/events/${ev.id}`} variant="default" fullWidth mt="sm">공개 화면에서 보기</Button>
                )}
            </div>

            <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-ink-soft">{ev.source || "출처 없음"} · {ev.status === "HIDDEN" ? "숨김" : "공개 중"}</p>
                <h2 className="mt-0.5 text-[19px] font-bold leading-snug text-ink" style={{ wordBreak: "break-word" }}>{ev.title || "제목 없음"}</h2>

                {ev.status === "HIDDEN" && (
                    <section className="mt-3 rounded-[14px] bg-[var(--pk-accent-soft)] px-4 py-3" aria-label="숨긴 이유">
                        <p className={label}>숨긴 이유</p>
                        <p className="text-[15px] font-bold text-ink">{ev.hidden_reason || "기록 없음"}</p>
                        <p className="mt-1 text-[13px] text-ink-soft">{HIDDEN_BY[ev.hidden_by || ""] || ev.hidden_by || "기록 없음"}{ev.hidden_at ? ` · ${dayTime(ev.hidden_at)}` : ""}</p>
                    </section>
                )}

                <div className="mt-3"><ActionBar originalUrl={ev.original_url} actions={children} /></div>

                <div className="mt-3 divide-y divide-line">
                    {row("기간", eventPeriod(ev))}
                    {row("장소", [ev.region, ev.venue].filter(Boolean).join(" · ") || "장소 없음")}
                    {row("갈래", <>{eventGenre(ev)}{ev.subcategory_by || ev.subcategory_evidence
                        ? <span className="block text-[12.5px] text-ink-soft">{[ev.subcategory_by ? BY[ev.subcategory_by] || ev.subcategory_by : "", ev.subcategory_evidence && ev.subcategory_by !== "admin" ? ev.subcategory_evidence : ""].filter(Boolean).join(" · ")}</span> : null}</>)}
                    {row("요금", ev.is_free ? `무료${ev.price_info ? ` · ${ev.price_info}` : ""}` : ev.price_info || "적힌 것 없음")}
                    {row("원문", ev.original_url ? <a href={ev.original_url} target="_blank" rel="noopener noreferrer" className="break-all text-accent">{ev.original_url}</a> : "없음")}
                    {ev.insta_post_url && row("피카 인스타", <a href={ev.insta_post_url} target="_blank" rel="noopener noreferrer" className="break-all text-accent">소개 게시물</a>)}
                </div>

                <p className={`${label} mt-3`}>소개 글</p>
                {ev.description?.trim()
                    ? <p className="mt-1 whitespace-pre-wrap text-[14px] leading-relaxed text-ink [overflow-wrap:anywhere]">{ev.description}</p>
                    : <p className="mt-1 text-[13px] text-ink-soft">소개 글이 없습니다.</p>}
            </div>
        </div>
    );
}
