"use client";

// 반려(«반영 안 함»)할 때 이유를 고르게 하고, 누가 언제 무엇을 보고 뺐는지·고치기 전 값을 raw_posts.content 에 남긴다
// (운영자 2026-11-29 «반려하려면 코맨트가 있는 것이 데이터 분석에 도움이 되겠네» → «넘겨 줘», 로컬 AI 학습 검토 세션이 전달.
//  근거 docs/plan/local_ai_review_2026-11-29.html). «규칙 판단 → 사람이 고친 값» 짝을 남겨 규칙을 고치고 나중에 분류기 학습에 쓴다.
// 남기는 키(운영자 반려만. 정기 실행의 자동 반려 dedupe_review·auto_judge 는 바꾸지 않는다):
//   rejected_reason_code · rejected_reason(이유 이름 — 코멘트) · rejected_comment · rejected_by · rejected_at
//   rejected_from {status, bucket, review_reason} — 반려할 때 어느 무더기·분류 이유였는지
//   admin_notes 에도 «반려: …» 한 줄(코멘트 모아 보기 review_notes.py 가 함께 읽는다)
//   admin_edits[] {at, by, field, before, after} — 운영자가 값을 고치거나 되돌릴 때마다 한 줄

import { useCallback, useRef, useState } from "react";
import { Modal } from "@mantine/core";

export const REJECT_REASONS = [
    { code: "not_event", label: "행사 아님" },
    { code: "out_of_region", label: "부산·경남 밖" },
    { code: "duplicate", label: "중복" },
    { code: "ended", label: "지난 행사" },
    { code: "no_date_venue", label: "날짜·장소 없음" },
    { code: "no_poster", label: "포스터 없음/안내 그림" },
    { code: "other", label: "기타(코멘트)" },
] as const;
export type RejectCode = typeof REJECT_REASONS[number]["code"];
export type RejectChoice = { code: RejectCode; comment: string };
export const rejectLabel = (code?: unknown) => REJECT_REASONS.find(r => r.code === code)?.label || "";

export type AdminEdit = { at: string; by?: string; field: string; before: unknown; after: unknown };

/** 운영자가 고친 칸을 admin_edits 에 덧붙인다(값이 같으면 남기지 않는다) */
export function withEdits(content: Record<string, unknown>, by: string | undefined, edits: { field: string; before: unknown; after: unknown }[]): Record<string, unknown> {
    const at = new Date().toISOString();
    const real = edits.filter(e => JSON.stringify(e.before ?? null) !== JSON.stringify(e.after ?? null));
    if (!real.length) return content;
    const prev = Array.isArray(content.admin_edits) ? (content.admin_edits as AdminEdit[]) : [];
    return { ...content, admin_edits: [...prev, ...real.map(e => ({ at, by: by || undefined, field: e.field, before: e.before ?? null, after: e.after ?? null }))].slice(-50) };
}

/** 반려할 때 content 에 더할 값 */
export function rejectedContent(content: Record<string, unknown>, choice: RejectChoice, by: string | undefined, fromStatus: string): Record<string, unknown> {
    const at = new Date().toISOString();
    const label = rejectLabel(choice.code);
    const comment = choice.comment.trim().slice(0, 500);
    const text = `반려: ${label}${comment ? ` — ${comment}` : ""}`;
    const notes = Array.isArray(content.admin_notes) ? (content.admin_notes as unknown[]) : [];
    return {
        ...content,
        rejected_reason_code: choice.code,
        rejected_reason: comment ? `${label} — ${comment}` : label,
        rejected_comment: comment || null,
        rejected_by: by || null,
        rejected_at: at,
        rejected_from: { status: fromStatus, bucket: content.review_bucket ?? null, review_reason: content.review_reason ?? null },
        admin_notes: [...notes, { at, by: by || undefined, text, bucket: String(content.review_bucket || fromStatus), reason: content.review_reason ? String(content.review_reason) : undefined }].slice(-20),
    };
}

/** 반려 이유 고르기 창. ask(제목)을 부르면 고른 값 또는 null(취소) */
export function useRejectDialog() {
    const [title, setTitle] = useState<string | null>(null);
    const [code, setCode] = useState<RejectCode | "">("");
    const [comment, setComment] = useState("");
    const resolver = useRef<((v: RejectChoice | null) => void) | null>(null);

    const ask = useCallback((t: string) => new Promise<RejectChoice | null>(resolve => {
        resolver.current = resolve; setCode(""); setComment(""); setTitle(t);
    }), []);
    const close = (v: RejectChoice | null) => { resolver.current?.(v); resolver.current = null; setTitle(null); };
    const needComment = code === "other";
    const ok = !!code && (!needComment || comment.trim().length > 0);

    const dialog = (
        <Modal opened={title !== null} onClose={() => close(null)} centered size="md" zIndex={400}
            title={<span className="text-[15px] font-bold text-ink">반영하지 않는 이유</span>} classNames={{ content: "pica-portal" }}>
            <p className="text-[13.5px] leading-relaxed text-ink">«{title}»을(를) 반영하지 않습니다. 이유를 하나 골라 주세요. 규칙을 고치는 근거로 남습니다.</p>
            <div className="mt-3 flex flex-wrap gap-1.5" role="radiogroup" aria-label="반영하지 않는 이유">
                {REJECT_REASONS.map(r => (
                    <button key={r.code} type="button" role="radio" aria-checked={code === r.code} onClick={() => setCode(r.code)}
                        className={`h-9 rounded-full px-3.5 text-[13.5px] font-semibold ${code === r.code ? "bg-accent text-on-accent" : "bg-card text-ink shadow-[inset_0_0_0_1.5px_#CFC5B4]"}`}>{r.label}</button>
                ))}
            </div>
            <textarea value={comment} onChange={e => setComment(e.currentTarget.value)} rows={2} maxLength={500}
                placeholder={needComment ? "기타 이유를 적어 주세요(꼭)" : "덧붙일 말(없어도 됨)"} aria-label="반려 코멘트"
                className="mt-3 w-full rounded-[10px] border border-line bg-card px-3 py-2 text-[15px] text-ink" />
            {needComment && !comment.trim() && <p className="mt-1 text-[12.5px] font-semibold text-[#9a4b12]">«기타»를 고르면 코멘트를 꼭 적어야 합니다.</p>}
            <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={() => close(null)} className="h-9 rounded-full px-3 text-[13.5px] font-semibold text-ink-soft">취소</button>
                <button type="button" disabled={!ok} onClick={() => code && close({ code, comment })}
                    className="h-9 rounded-full bg-ink px-4 text-[13.5px] font-bold text-paper disabled:opacity-40">반영 안 함</button>
            </div>
        </Modal>
    );
    return { ask, dialog };
}
