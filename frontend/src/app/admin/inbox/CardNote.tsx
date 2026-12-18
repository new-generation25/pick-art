"use client";

// 카드마다 운영자 메모(운영자 2026-12-07 «왜 모든 카드에 메모가 없어?»): 마지막 메모 한 줄 + 바로 쓰는 칸.
// 메모는 자세히 보기 창의 «운영자 코멘트»와 같은 자리(raw_posts.content.admin_notes)에 쌓인다 — 창을 열지 않고 카드에서 쓴다.
// content 는 jsonb 라 통째로 바뀐다 → 쓰기 직전에 최신 값을 다시 읽어 admin_notes 만 고친다(PostDetail 과 같은 방식).

import { createContext, useContext, useState } from "react";
import { Button } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { useAdmin } from "@/components/admin/AdminShell";
import { notesOf, type AdminNote } from "./notes";
import { MemoNowButton } from "@/components/admin/MemoNowButton";

const MAX_NOTES = 20;
const MAX_LEN = 500;
const fmt = (iso?: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });
};

/** 메모를 쓴 뒤 화면 목록의 content 를 바꾸는 함수(공개 판단 page.tsx 가 넣는다). 없으면 카드 안에서만 바뀐다 */
export const NoteSavedContext = createContext<((id: string, content: Record<string, unknown>) => void) | null>(null);

export function CardNote({ postId, content, actor, title }: { postId: string; content: Record<string, unknown> | null | undefined; actor?: string; title?: string | null }) {
    const onSaved = useContext(NoteSavedContext);
    const { email } = useAdmin();
    actor = actor || email || undefined;
    const [notes, setNotes] = useState<AdminNote[]>(() => notesOf(content));
    const [draft, setDraft] = useState("");
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState("");
    const last = notes[notes.length - 1];

    const save = async () => {
        const text = draft.trim().slice(0, MAX_LEN);
        if (!text) return;
        setBusy(true); setMsg("");
        const { data: cur, error: readErr } = await supabase.from("raw_posts").select("status,content").eq("id", postId).maybeSingle();
        if (readErr || !cur) { setBusy(false); setMsg(`저장하지 못했습니다: ${readErr?.message || "글이 없습니다"}`); return; }
        const c = (cur.content || {}) as Record<string, unknown>;
        const next = [...notesOf(c), { at: new Date().toISOString(), by: actor || undefined, text, bucket: String(c.review_bucket || cur.status), reason: c.review_reason ? String(c.review_reason) : undefined }].slice(-MAX_NOTES);
        const merged = { ...c, admin_notes: next };
        const { data, error } = await supabase.from("raw_posts").update({ content: merged }).eq("id", postId).eq("status", cur.status).select("id");
        setBusy(false);
        if (error || !data?.length) { setMsg(`저장하지 못했습니다: ${error?.message || "그사이 상태가 바뀌었습니다"}`); return; }
        setNotes(next); setDraft(""); setMsg("메모를 남겼습니다.");
        onSaved?.(postId, merged);
    };

    return (
        <div className="flex flex-col gap-1">
            {last && (
                <p className="rounded-[8px] bg-soft px-2.5 py-1.5 text-[12.5px] leading-snug text-ink" style={{ wordBreak: "break-word" }}>
                    <span className="font-semibold">메모</span> {last.text}
                    <span className="ml-1 text-ink-soft">· {fmt(last.at)}{last.by ? ` · ${last.by.split("@")[0]}` : ""}{notes.length > 1 ? ` · 모두 ${notes.length}개(자세히에서)` : ""}</span>
                </p>
            )}
            <div className="flex items-center gap-1.5">
                {/* Enter = 저장(한글 조합 중 Enter 는 빼고), 자세히 창의 코멘트 칸과 같다 */}
                <input value={draft} onChange={e => setDraft(e.currentTarget.value)} maxLength={MAX_LEN} placeholder="메모 (Enter 저장)" aria-label="운영자 메모"
                    onKeyDown={e => { if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return; e.preventDefault(); if (!busy) save(); }}
                    className="h-8 min-w-0 flex-1 rounded-[8px] border border-line bg-card px-2 text-[13px] text-ink" />
                {draft.trim() && <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={save}>저장</Button>}
                {last && !draft.trim() && <MemoNowButton rawPostId={postId} title={title} disabled={busy} />}
            </div>
            {msg && <p className="text-[12px] text-ink-soft" role="status">{msg}</p>}
        </div>
    );
}
