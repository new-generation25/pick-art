"use client";

// 공개 판단 → 인스타 업로드 대기열로 넘기기 (운영자 2026-12-07 «공개판단에서, 인스타그램 대기열로 넘기기 버튼 만들어»).
// 허락(DM·댓글 yes)·상시 동의 글은 PC 인스타 회차가 알아서 카드를 만든다. 이 단추는 그 밖의 글(공공 행사·운영자가 고른 행사)을
// 운영자가 «인스타에도 올려»라고 고르는 자리다. raw_posts.content.insta_pick = {at, by} 를 적고,
// PC(collector/tools/insta_state.py post_permission·approved)가 이 표시를 «운영자 선택»으로 읽어 카드를 만들어 ① 승인 기다림에 넣는다.
// 화면에서 카드를 만들지는 않는다(카드는 make_insta_cards.py 몫). 다시 누르면 취소한다.
// 아직 앱에 공개 전인 글은 넘기는 순간 공개 승인도 적고 바로 공개한다(운영자 2026-12-22 «인스타 대기열로 누르면 앱에도 공개되게 고쳐 — 당연한거 아니야?»).
//   카드는 앱에 공개된 행사로만 만들 수 있어, 넘김만 적으면 회차가 «앱에 아직 공개 전»으로 건너뛰었다. 취소해도 앱 공개는 그대로 둔다.

import { useState } from "react";
import { Button } from "@mantine/core";
import { Check } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAdmin } from "@/components/admin/AdminShell";
import { InstagramIcon } from "@/components/ui/InstagramLink";
import { publishNow, publishSummary } from "./publishNow";
import { askFarPublish, isFar } from "@/lib/publishRules";
import { todayKST } from "@/lib/autoJudge";
import { kstDay, md } from "@/lib/adminTime";
import { Pill, useNotice } from "@/components/admin/ui";

type Pick = { at?: string; by?: string } | null | undefined;
const OPEN = ["REVIEW", "COLLECTED", "PENDING", "PUBLISHED"];
const UNPUBLISHED = ["REVIEW", "COLLECTED", "PENDING"];

export function InstaPickButton({ postId, status, content }: { postId: string; status?: string; content: Record<string, unknown> | null | undefined }) {
    const { email } = useAdmin();
    const notice = useNotice();
    const [pick, setPick] = useState<Pick>(() => (content?.insta_pick as Pick) || null);
    const [busy, setBusy] = useState(false);
    if (status && !OPEN.includes(status)) return null;
    const yes = (content?.consent_ask as { status?: string } | undefined)?.status === "yes";

    const toggle = async () => {
        const toApp = !pick && !!status && UNPUBLISHED.includes(status);
        if (!pick && !window.confirm(toApp
            ? "이 행사를 피카 앱에 공개하고 인스타 업로드 대기열로 넘길까요?\n\n지금 날짜·중복·포스터·원본 링크를 확인해 앱에 바로 공개합니다(걸리면 이유를 알려 드립니다).\nPC 다음 인스타 회차(10:00·16:00)가 카드를 만들어 «올라갈 것»에 넣습니다(넘긴 것이 곧 승인). 올리지 않으려면 거기서 «승인 취소»."
            : "이 행사를 인스타 업로드 대기열로 넘길까요?\n\nPC 다음 인스타 회차(10:00·16:00)가 카드를 만들어 «올라갈 것»에 바로 넣습니다(넘긴 것이 곧 승인). 올리지 않으려면 거기서 «승인 취소».")) return;
        setBusy(true);
        const { data: cur, error: readErr } = await supabase.from("raw_posts").select("status,content").eq("id", postId).maybeSingle();
        if (readErr || !cur) { setBusy(false); notice.bad(`넘기지 못했습니다: ${readErr?.message || "글이 없습니다"}`); return; }
        const c = { ...((cur.content || {}) as Record<string, unknown>) };
        const now = new Date().toISOString();
        const next: Pick = pick ? null : { at: now, by: email || undefined };
        if (next) c.insta_pick = next; else delete c.insta_pick;
        // 앱 공개: 공개 후보의 «공개 승인»과 같은 표시를 적고 서버(/api/admin/publish-approved)가 검증해 공개한다
        const publish = !!next && UNPUBLISHED.includes(cur.status);
        if (publish && !c.publish_approved_at) {
            c.publish_approved_at = now; c.publish_approved_by = email || undefined;
            if (c.review_bucket === "consent") c.consent_confirmed_by_admin = { at: now, by: email || undefined };
            const a = (c.ai_suggestion || {}) as { date_start?: string };
            if (askFarPublish(isFar(a.date_start, todayKST()) ? [String(c.title || "제목 없음")] : [])) c.window_ok_by_admin = { at: now, by: email || undefined };
        }
        const { data, error } = await supabase.from("raw_posts").update({ content: c }).eq("id", postId).eq("status", cur.status).select("id");
        if (error || !data?.length) { setBusy(false); notice.bad(`넘기지 못했습니다: ${error?.message || "그사이 상태가 바뀌었습니다"}`); return; }
        setPick(next);
        if (publish) {
            let note = "";
            try { note = publishSummary(await publishNow([postId])); }
            catch (e) { note = `대기열로 넘기고 공개 승인도 적었지만 바로 공개하지 못했습니다(${e instanceof Error ? e.message : e}). 다음 정기 실행이 확인한 뒤 공개합니다.`; }
            setBusy(false);
            alert(`인스타 대기열로 넘겼습니다.\n앱 공개: ${note}\n\n목록은 머리 줄 «새로고침»을 누르면 바뀝니다.`);
            return;
        }
        setBusy(false);
    };

    // 허락받은 글은 누를 것이 없다 — 단추가 아니라 상태 배지로 보인다
    if (yes && !pick) return <Pill tone="ok" title="허락받은 글은 PC 인스타 회차가 알아서 대기열에 넣습니다"><InstagramIcon size={13} />인스타 자동 넘김(허락받음)</Pill>;
    return (
        <Button variant="light" size="xs" disabled={busy} onClick={toggle} leftSection={pick ? <Check size={14} aria-hidden /> : <InstagramIcon size={14} />}
            title={pick ? "다시 누르면 넘김을 취소합니다" : undefined}>
            {pick ? `인스타 대기열로 넘김 ${md(kstDay(pick.at))} · 취소` : "인스타 대기열로"}
        </Button>
    );
}
