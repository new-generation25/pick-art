"use client";

// 메모 «바로 처리»(운영자 2026-12-18 «메모 옆에 '바로처리' 버튼 만들어»): 회차(10·16시)를 기다리지 않고 그 카드의 메모를 처리해 달라고
// DB insta_now_requests 에 kind=memo 줄을 적는다. PC 작업 «pick-art 지금 요청»(10분마다 collector/tools/now_requests.py check)이 Claude 로 처리한다.
// 대기함 글 메모(raw_post_id) · 업로드 대기열 메모(queue_id) 둘 다 쓴다.

import { useState } from "react";
import { Button } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { useAdmin } from "@/components/admin/AdminShell";
import { Pill, useNotice } from "@/components/admin/ui";

export function MemoNowButton({ rawPostId, queueId, eventId, title, disabled }: {
    rawPostId?: string | null; queueId?: string | null; eventId?: string | null; title?: string | null; disabled?: boolean;
}) {
    const { email } = useAdmin();
    const [state, setState] = useState<"" | "busy" | "asked" | "err">("");
    const [err, setErr] = useState("");
    const notice = useNotice();
    if (state === "asked")
        return <Pill tone="ok" title="PC가 10분 안에 Claude로 이 메모를 처리합니다(PC가 꺼져 있으면 다음 회차가 합니다)">바로 처리 요청함</Pill>;
    return (
        <Button variant="light" size="xs" radius="xl" disabled={disabled || state === "busy"}
            title={state === "err" ? `요청하지 못했습니다: ${err}` : "회차를 기다리지 않고 10분 안에 PC가 이 메모를 처리합니다"}
            onClick={async () => {
                setState("busy");
                const { error } = await supabase.from("insta_now_requests").insert({
                    kind: "memo", raw_post_id: rawPostId || null, queue_id: queueId || null, event_id: eventId || null, title: title || null,
                    requested_by: email || "운영자",
                });
                if (error) { setErr(error.message); setState("err"); notice.bad(`요청하지 못했습니다: ${error.message}`); } else setState("asked");
            }}>
            {state === "err" ? "다시 바로 처리" : "바로 처리"}
        </Button>
    );
}
