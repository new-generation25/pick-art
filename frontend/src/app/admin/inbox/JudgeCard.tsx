"use client";

// 공개 판단의 모든 탭이 쓰는 카드 하나 (운영자 2026-11-28 «모든 판별 카드의 규격과 디자인을 통일해 왜 제각각이야(탭마다 노출되는 버튼만 다르게)»).
// 모양·크기·순서는 관리자 행사 카드 틀(components/admin/AdminEventCard, specs/024)이 정한다: 포스터(96×120) | 출처·계정 → 제목 → 날짜·장소 → 분류 이유 → 상태 → 본문 두 줄 → 아래 줄.
// 아래 줄 왼쪽은 늘 «원문 열기»·«자세히 · 코멘트», 오른쪽은 탭마다 다른 단추(actions). 날짜 넣기 같은 입력은 extra 자리에.
// 맨 아래는 운영자 메모(마지막 메모 + 쓰는 칸, CardNote — 운영자 2026-12-07 «왜 모든 카드에 메모가 없어?»).

import type { ReactNode } from "react";
import { AdminEventCard } from "@/components/admin/AdminEventCard";
import { eventPeriod } from "@/components/admin/AdminEventDetail";
import { Pill, type Tone } from "@/components/admin/ui";
import { dayTime, kstDay, md } from "@/lib/adminTime";
import { ROLE_KO } from "@/lib/sourceStats";
import { notesOf } from "./notes";
import { IgHandle, withIgLinks } from "./igLinks";
import { CardNote } from "./CardNote";
import { InstaPickButton } from "./InstaPick";

export interface JudgePost {
    id: string;
    source: string;
    source_url: string;
    content: Record<string, unknown> & { title?: string; ai_suggestion?: Record<string, unknown> } | null;
    image_urls?: string[] | null;
    status?: string;
}

type Props = {
    post: JudgePost;
    /** 카드(빈 곳)·제목·«자세히 · 코멘트»를 누르면 자세히 보기 창을 연다 */
    onOpen?: () => void;
    /** 포스터 앞(공개 후보의 고르기 칸) */
    leading?: ReactNode;
    /** 분류 이유 한 줄 */
    reason?: { text: string; tone?: "red" | "dimmed"; label?: string };
    /** 상태 표시(승인됨·검증 실패·공개됨 …) */
    status?: ReactNode;
    /** 입력 자리(날짜 넣기 등) */
    extra?: ReactNode;
    /** 아래 줄 오른쪽 단추들 — 탭마다 다르다 */
    actions?: ReactNode;
    /** 아래 줄 밑의 안내·결과 한 줄 */
    note?: ReactNode;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** 허락 DM 진행(content.consent_ask, insta_state.py ask-mark 가 씀). 운영자 2026-11-29 «DM보내도 답장없으면 리스트에서 답장 받는중 표시» */
export function consentAskLabel(c: Record<string, unknown> | null | undefined): { text: string; tone: Tone } | null {
    const a = c?.consent_ask as { status?: string; first_at?: string; at?: string } | undefined;
    if (!a?.status) return null;
    const sent = md(kstDay(a.first_at || a.at));
    if (a.status === "sent") return { text: `답장 받는 중${sent ? ` · ${sent} 보냄` : ""}`, tone: "warn" };
    if (a.status === "yes") return { text: "허락받음", tone: "ok" };
    if (a.status === "no") return { text: "거절", tone: "bad" };
    return null;
}
/** 계정 역할(official·group …)을 우리말로 */
export const roleKo = (role?: string) => role ? ROLE_KO[role.trim().toLowerCase()] || role : "";
const AJ_LABEL: Record<string, string> = { publish: "공개 승인", reject: "제외", hold: "보류" };
const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** 날짜는 행사 카드와 같은 모양(2026.12.1 ~ 2026.12.24, 하루면 그날만). 날짜 꼴이 아니거나 없으면 있는 그대로·«없음» */
function judgeDates(start: string, end: string): string {
    if (ISO.test(start) && ISO.test(end)) return eventPeriod({ event_date_start: start, event_date_end: end });
    return `${ISO.test(start) ? eventPeriod({ event_date_start: start, event_date_end: null }) : start || "시작일 없음"} ~ ${ISO.test(end) ? eventPeriod({ event_date_start: end, event_date_end: null }) : end || "끝나는 날 없음"}`;
}

export function JudgeCard({ post, onOpen, leading, reason, status, extra, actions, note }: Props) {
    const c = post.content || {};
    const a = (c.ai_suggestion || {}) as Record<string, unknown>;
    const title = str(c.title) || "제목 없음";
    const body = String(c.description || c.text || c.caption || "").trim();
    const account = str(a.account);
    const author = str(a.author);
    const place = [str(a.region), str(a.venue)].filter(Boolean).join(" · ");
    // Claude 자동판단(specs/025)이 남긴 결정·이유 한 줄 — 어느 탭에서든 보인다
    const aj = (c.auto_judge || null) as { decision?: string; reason?: string; note?: string; at?: string } | null;
    const ajLine = aj?.decision ? (
        <p className={`text-[12.5px] leading-relaxed [overflow-wrap:anywhere] ${aj.decision === "reject" ? "text-bad" : aj.decision === "publish" ? "text-accent" : "text-warn"}`}>
            Claude 자동판단{aj.at ? ` ${dayTime(aj.at)}` : ""}:{" "}
            <b>{AJ_LABEL[aj.decision] || aj.decision}</b> — {aj.reason}{aj.note ? ` (${aj.note})` : ""}
        </p>
    ) : null;
    // 모양은 관리자 행사 카드 틀(components/admin/AdminEventCard)이 정한다. 여기서는 수집 글의 칸을 옮겨 담기만 한다
    return (
        <AdminEventCard thumb={post.image_urls?.[0] || str(a.poster_url)} title={title} onOpen={onOpen} openLabel="자세히 · 코멘트"
            dates={judgeDates(str(a.date_start), str(a.date_end))} place={place}
            head={<>
                <Pill>{post.source}</Pill>
                {account && <span className="text-[13.5px] font-bold [overflow-wrap:anywhere]"><IgHandle handle={account} /></span>}
                {author && author !== account && <span className="text-[13.5px] text-ink-soft">{author}</span>}
                {str(a.role) && <Pill>{roleKo(str(a.role))}</Pill>}
                {(() => { const ask = consentAskLabel(c); return ask ? <Pill tone={ask.tone}>{ask.text}</Pill> : null; })()}
                {c.review_reason === "standing_consent" && <Pill tone="ok">{str(c.review_note) || "상시 동의"}</Pill>}
            </>}
            reason={reason?.text ? { text: reason.text, tone: reason.tone, label: reason.label } : undefined}
            status={status} extra={extra} body={body ? withIgLinks(body) : undefined}
            originalUrl={post.source_url} leading={leading} actions={<><InstaPickButton key={`${post.id}-${post.status}`} postId={post.id} status={post.status} content={c} />{actions}</>} note={<>{note}{ajLine}<CardNote key={`${post.id}-${notesOf(c).length}`} postId={post.id} content={c} title={typeof c?.title === "string" ? c.title : null} /></>} />
    );
}

/** 카드 안에서 시작일·끝나는 날을 넣는 칸 — 사람 판단·동의 필요·자동 공개 대기가 같이 쓴다 */
export function DateFields({ label, start, end, onStart, onEnd }: { label?: string; start: string; end: string; onStart: (v: string) => void; onEnd: (v: string) => void }) {
    return (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
            {label && <span className="basis-full font-semibold text-warn">{label}</span>}
            <input type="date" className="pica-date" aria-label="시작일" value={start} onChange={(e) => onStart(e.target.value)} />
            <span>~</span>
            <input type="date" className="pica-date" aria-label="끝나는 날" value={end} min={start || undefined} onChange={(e) => onEnd(e.target.value)} />
        </div>
    );
}
