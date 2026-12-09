"use client";

// 공개 판단 → 인스타 업로드 대기열로 넘기기 (운영자 2026-12-07 «공개판단에서, 인스타그램 대기열로 넘기기 버튼 만들어»).
// 허락(DM·댓글 yes)·상시 동의 글은 PC 인스타 회차가 알아서 카드를 만든다. 이 단추는 그 밖의 글(공공 행사·운영자가 고른 행사)을
// 운영자가 «인스타에도 올려»라고 고르는 자리다. raw_posts.content.insta_pick = {at, by} 를 적고,
// PC(collector/tools/insta_state.py post_permission·approved)가 이 표시를 «운영자 선택»으로 읽어 카드를 만들어 ① 승인 기다림에 넣는다.
// 화면에서 카드를 만들지는 않는다(카드는 make_insta_cards.py 몫). 다시 누르면 취소한다.

import { useState } from "react";
import { Button } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { useAdmin } from "@/components/admin/AdminShell";
import { InstagramIcon } from "@/components/ui/InstagramLink";

type Pick = { at?: string; by?: string } | null | undefined;
const OPEN = ["REVIEW", "COLLECTED", "PENDING", "PUBLISHED"];
const md = (iso?: string) => { if (!iso) return ""; const k = new Date(Date.parse(iso) + 9 * 3600e3); return `${k.getUTCMonth() + 1}/${k.getUTCDate()}`; };

export function InstaPickButton({ postId, status, content }: { postId: string; status?: string; content: Record<string, unknown> | null | undefined }) {
    const { email } = useAdmin();
    const [pick, setPick] = useState<Pick>(() => (content?.insta_pick as Pick) || null);
    const [busy, setBusy] = useState(false);
    if (status && !OPEN.includes(status)) return null;
    const yes = (content?.consent_ask as { status?: string } | undefined)?.status === "yes";

    const toggle = async () => {
        if (!pick && !window.confirm("이 행사를 인스타 업로드 대기열로 넘길까요?\n\nPC 다음 인스타 회차(10:00·16:00)가 카드를 만들어 «③ 승인함»에 바로 넣습니다(넘긴 것이 곧 승인). 올리지 않으려면 거기서 «승인 취소».\n행사가 피카 앱에 공개돼 있어야 카드를 만들 수 있습니다.")) return;
        setBusy(true);
        const { data: cur, error: readErr } = await supabase.from("raw_posts").select("status,content").eq("id", postId).maybeSingle();
        if (readErr || !cur) { setBusy(false); alert(`넘기지 못했습니다: ${readErr?.message || "글이 없습니다"}`); return; }
        const c = { ...((cur.content || {}) as Record<string, unknown>) };
        const next: Pick = pick ? null : { at: new Date().toISOString(), by: email || undefined };
        if (next) c.insta_pick = next; else delete c.insta_pick;
        const { data, error } = await supabase.from("raw_posts").update({ content: c }).eq("id", postId).eq("status", cur.status).select("id");
        setBusy(false);
        if (error || !data?.length) { alert(`넘기지 못했습니다: ${error?.message || "그사이 상태가 바뀌었습니다"}`); return; }
        setPick(next);
    };

    if (yes && !pick) return <Button variant="light" color="pink" size="xs" radius="xl" disabled leftSection={<InstagramIcon size={14} />} title="허락받은 글은 PC 인스타 회차가 알아서 대기열에 넣습니다">인스타 자동 넘김(허락받음)</Button>;
    return (
        <Button variant={pick ? "filled" : "light"} color="pink" size="xs" radius="xl" disabled={busy} onClick={toggle} leftSection={<InstagramIcon size={14} />}
            title={pick ? "다시 누르면 넘김을 취소합니다" : undefined}>
            {pick ? `인스타 대기열로 넘김 ${md(pick.at)} · 취소` : "인스타 대기열로"}
        </Button>
    );
}
