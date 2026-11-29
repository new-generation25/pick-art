"use client";

// 공개·숨김 행사 한 건을 크게 보는 창 (specs/024). 행사 › 행사, 행사 › 세부 갈래의 카드를 누르면 같은 화면 위에 열린다
// (운영자 2026-11-29 «왜 또 새창이 열려», «모두 카드형태로 바꾸고 누르면 상세정보 나오도록»).
// 처리 단추(고치기·숨김·되돌리기·세부 갈래 고르기)는 화면이 children 으로 넣는다 — 카드의 단추와 같다.
// 피카 안 화면(«공개 화면에서 보기»)은 같은 탭으로, 피카 밖 원본 주소만 새 탭으로 연다.
// Mantine 창은 화면 맨 바깥에 그려져 종이 테마 색 값이 닿지 않으므로 pica-portal 을 붙인다(PostDetail 과 같다).

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Badge, Modal, Text } from "@mantine/core";
import { ExternalLink } from "lucide-react";
import type { AdminEventCardProps } from "./AdminEventCard";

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
const when = (iso?: string | null) => iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" }) : "";

/** 행사 한 건 → 카드 틀의 공통 칸. 단추·이유·상태는 화면이 더한다 */
export function eventCardFields(e: AdminEvent): Pick<AdminEventCardProps, "thumb" | "head" | "title" | "dates" | "place" | "genre" | "body" | "originalUrl"> {
    return {
        thumb: e.poster_image_url,
        head: <Badge color="pink" variant="light" radius="md" style={{ textTransform: "none" }}>{e.source || "출처 없음"}</Badge>,
        title: e.title || "제목 없음",
        dates: eventPeriod(e),
        place: [e.region, e.venue].filter(Boolean).join(" · "),
        genre: eventGenre(e),
        body: (e.description || "").trim() || undefined,
        originalUrl: e.original_url,
    };
}

const BY: Record<string, string> = { admin: "운영자 확정", kopis: "KOPIS 장르", rule: "규칙 판정" };

export function AdminEventDetail({ ev, onClose, children }: { ev: AdminEvent | null; onClose: () => void; children?: ReactNode }) {
    return (
        <Modal opened={!!ev} onClose={onClose} size="xl" centered title={<span className="text-[13px] font-semibold text-ink-soft">행사 자세히 보기</span>}
            classNames={{ content: "pica-portal" }} styles={{ body: { paddingTop: 0 } }}>
            {ev && <Body key={ev.id} ev={ev}>{children}</Body>}
        </Modal>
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
                    <Link href={`/events/${ev.id}`} className="mt-3 flex h-11 items-center justify-center rounded-full bg-ink px-4 text-[14.5px] font-bold text-white no-underline">
                        공개 화면에서 보기
                    </Link>
                )}
                {ev.original_url && (
                    <a href={ev.original_url} target="_blank" rel="noopener noreferrer"
                        className="mt-2 flex h-11 items-center justify-center gap-2 rounded-full bg-card px-4 text-[14.5px] font-semibold text-ink no-underline shadow-[inset_0_0_0_1.5px_#CFC5B4]">
                        <ExternalLink size={16} aria-hidden />원문 페이지 열기
                    </a>
                )}
            </div>

            <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-ink-soft">{ev.source || "출처 없음"} · {ev.status === "HIDDEN" ? "숨김" : "공개 중"}</p>
                <h2 className="mt-0.5 text-[19px] font-bold leading-snug text-ink" style={{ wordBreak: "break-word" }}>{ev.title || "제목 없음"}</h2>

                {ev.status === "HIDDEN" && (
                    <section className="mt-3 rounded-[14px] bg-[var(--pk-accent-soft)] px-4 py-3" aria-label="숨긴 이유">
                        <p className={label}>숨긴 이유</p>
                        <p className="text-[15px] font-bold text-ink">{ev.hidden_reason || "기록 없음"}</p>
                        <p className="mt-1 text-[13px] text-ink-soft">{ev.hidden_by || "기록 없음"}{ev.hidden_at ? ` · ${when(ev.hidden_at)}` : ""}</p>
                    </section>
                )}

                {children && <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="이 행사 처리하기">{children}</div>}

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
                    ? <Text size="sm" mt={4} style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{ev.description}</Text>
                    : <p className="mt-1 text-[13px] text-ink-soft">소개 글이 없습니다.</p>}
            </div>
        </div>
    );
}
