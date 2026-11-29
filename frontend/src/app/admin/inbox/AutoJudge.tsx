"use client";

// 공개 판단 «자동판단» (specs/025, 운영자 2026-11-29 «공개판단 메뉴 아래쪽으로 '자동판단' 버튼을 만들어서. '수동으로 claude가 판단할 수 있도록' 해.»).
// 버튼은 auto_judge_requests 에 판단 요청(queued)만 남긴다. 이 PC 의 Claude 예약작업(30분마다)이 요청을 집어
// 공개 후보·사람 판단은 공개(=공개 승인)·제외·보류, 동의 필요는 제외만 한다(collector/prompts/auto_judge.md).
// 판단마다 이유가 글의 content.auto_judge 에 남아 카드에 한 줄로 보인다. 서버에 API 키를 두지 않는다.

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";

type Req = {
    id: string; requested_at: string; requested_by: string | null; status: "queued" | "running" | "done" | "failed";
    started_at: string | null; finished_at: string | null; error: string | null;
    summary: { publish?: number; reject?: number; hold?: number; skipped?: number; remaining?: number } | null;
};

const fmt = (iso?: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });
};

/** counts: 지금 판단 대상 수(공개 후보·사람 판단은 승인 전인 것, 동의 필요는 전부). onDone: 판단이 끝나면 목록을 다시 읽게 */
export function AutoJudge({ counts, actor, onDone }: { counts: { candidate: number; human: number; consent: number }; actor?: string | null; onDone: () => void }) {
    const [req, setReq] = useState<Req | null>(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const prev = useRef<string>("");
    const doneRef = useRef(onDone);   // 부모가 매번 새 함수를 넘겨도 다시 읽기가 되풀이되지 않게
    useEffect(() => { doneRef.current = onDone; }, [onDone]);

    const load = useCallback(async () => {
        const { data, error } = await supabase.from("auto_judge_requests").select("*").order("requested_at", { ascending: false }).limit(1);
        if (error) { setErr(`자동판단 상태를 읽지 못했습니다: ${error.message}`); return; }
        const r = (data?.[0] as Req) || null;
        // 진행 중이던 요청이 끝나면 목록을 다시 읽는다
        if (r && prev.current && prev.current !== `${r.id}:${r.status}` && (r.status === "done" || r.status === "failed")) doneRef.current();
        prev.current = r ? `${r.id}:${r.status}` : "";
        setReq(r); setErr("");
    }, []);

    useEffect(() => { (async () => { await load(); })(); }, [load]);
    const open = req?.status === "queued" || req?.status === "running";
    useEffect(() => {   // 대기·진행 중이면 1분마다 다시 읽는다
        if (!open) return;
        const t = setInterval(load, 60_000);
        return () => clearInterval(t);
    }, [open, load]);

    const total = counts.candidate + counts.human + counts.consent;
    const ask = async () => {
        if (!confirm(`Claude에게 공개 판단을 맡길까요?\n\n· 공개 후보 ${counts.candidate}건 · 사람 판단 ${counts.human}건 → 공개 승인·제외·보류\n· 동의 필요 ${counts.consent}건 → 부산·경남 밖·행사 아님·지난 행사·중복만 제외(허락 없이 공개하지 않음)\n\n한 번에 40건까지, 30분 안에 이 PC의 예약작업이 판단합니다(PC가 켜져 있어야 함).\n공개 승인한 것은 다음 정기 실행이 포스터·링크·중복을 확인한 뒤 공개합니다. 판단마다 이유가 카드에 남고, 제외한 것은 «반영 안 한 것»에서 되돌릴 수 있습니다.`)) return;
        setBusy(true); setErr("");
        const { error } = await supabase.from("auto_judge_requests").insert({ requested_by: actor || null });
        if (error) setErr(error.code === "23505" ? "이미 요청이 대기 중입니다." : `요청하지 못했습니다: ${error.message}`);
        await load();
        setBusy(false);
    };

    const s = req?.summary || {};
    const line = !req ? "아직 요청한 적이 없습니다."
        : req.status === "queued" ? `요청함 ${fmt(req.requested_at)} — 30분 안에 Claude가 판단합니다(이 PC가 켜져 있어야 함)`
            : req.status === "running" ? `판단 중 — ${fmt(req.started_at)}에 시작`
                : req.status === "done" ? `마지막 자동판단 ${fmt(req.finished_at)} · 공개 승인 ${s.publish ?? 0} · 제외 ${s.reject ?? 0} · 보류 ${s.hold ?? 0}${s.skipped ? ` · 건너뜀 ${s.skipped}` : ""}${s.remaining ? ` · 남은 대상 ${s.remaining}건 — 다시 누르면 이어서 판단` : ""}`
                    : `자동판단 실패 ${fmt(req.finished_at)} — ${req.error || "이유 없음"}`;

    return (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl bg-card px-3 py-2.5 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
            <button type="button" onClick={ask} disabled={busy || open || total === 0}
                title={open ? "요청이 끝나면 다시 누를 수 있습니다" : total === 0 ? "판단할 글이 없습니다" : "공개 후보·사람 판단·동의 필요 글을 Claude가 판단합니다"}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[13.5px] font-semibold text-on-accent disabled:opacity-50">
                <Sparkles size={15} aria-hidden />{open ? (req?.status === "running" ? "판단 중…" : "요청함") : "자동판단"}
            </button>
            <p className={`min-w-0 flex-1 text-[13px] ${req?.status === "failed" || err ? "font-semibold text-[#8f2218]" : "text-ink-soft"}`} role="status">{err || line}</p>
        </div>
    );
}
