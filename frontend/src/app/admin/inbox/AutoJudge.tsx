"use client";

// 공개 판단 «자동판단» (specs/025, 운영자 2026-11-29 «공개판단 메뉴 아래쪽으로 '자동판단' 버튼을 만들어서. '수동으로 claude가 판단할 수 있도록' 해.»).
// 운영자 2026-11-29 «api만 작동하도록해»: 버튼을 누르면 그 자리에서 서버 API(/api/admin/auto-judge)가 Claude API 로 판단한다.
// PC 예약작업은 쓰지 않는다. 화면은 start(대상 id) → judge(글 하나씩, 3개씩 동시에) → finish(결과를 세어 닫기)를 부른다.
// 공개 후보·사람 판단은 공개(=공개 승인)·제외·보류, 동의 필요는 제외·보류만 한다(collector/prompts/auto_judge.md 기준).
// 판단마다 이유가 글의 content.auto_judge 에 남아 카드에 한 줄로 보인다. «공개»로 정한 글은 끝난 뒤 바로 공개한다(specs/031).
// 서버 비밀값은 ANTHROPIC_API_KEY(Vercel 환경 변수).
// 화면을 닫으면 판단이 멈추고, 다시 누르면 남은 것부터 이어서 한다.

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearAdminReadCache } from "@/lib/adminReadCache";
import { publishNow, publishSummary } from "./publishNow";

type Req = {
    id: string; requested_at: string; requested_by: string | null; status: "queued" | "running" | "done" | "failed";
    started_at: string | null; finished_at: string | null; error: string | null;
    summary: { publish?: number; reject?: number; hold?: number; skipped?: number; failed?: number; remaining?: number } | null;
};
type Progress = { done: number; total: number; publish: number; reject: number; hold: number; skipped: number; failed: number; lastFail: string };

const WORKERS = 3;
const fmt = (iso?: string | null) => {
    if (!iso) return "";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });
};

async function call(body: Record<string, unknown>) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("로그인이 필요합니다");
    const r = await fetch("/api/admin/auto-judge", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    clearAdminReadCache();   // 서버가 DB 를 바꿨다 — 관리자 읽기 기억을 비운다
    if (!r.ok) throw new Error(j.error || `서버 오류(${r.status})`);
    return j;
}

/** counts: 지금 판단 대상 수(공개 후보·사람 판단은 승인 전인 것, 동의 필요는 전부). onDone: 판단이 끝나면 목록을 다시 읽게 */
export function AutoJudge({ counts, onDone }: { counts: { candidate: number; human: number; consent: number }; actor?: string | null; onDone: () => void }) {
    const [req, setReq] = useState<Req | null>(null);
    const [run, setRun] = useState<Progress | null>(null);
    const [err, setErr] = useState("");
    const doneRef = useRef(onDone);   // 부모가 매번 새 함수를 넘겨도 다시 읽기가 되풀이되지 않게
    useEffect(() => { doneRef.current = onDone; }, [onDone]);

    const load = useCallback(async () => {
        const { data, error } = await supabase.from("auto_judge_requests").select("id,requested_at,requested_by,status,started_at,finished_at,error,summary")
            .order("requested_at", { ascending: false }).limit(1);
        if (error) { setErr(`자동판단 상태를 읽지 못했습니다: ${error.message}`); return; }
        setReq((data?.[0] as Req) || null);
    }, []);
    useEffect(() => { (async () => { await load(); })(); }, [load]);
    useEffect(() => {   // 판단 중에 창을 닫거나 다른 주소로 가면 묻는다(닫으면 판단이 멈춘다)
        if (!run) return;
        const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [run]);

    const total = counts.candidate + counts.human + counts.consent;
    const open = req?.status === "queued" || req?.status === "running";

    const go = async () => {
        if (!open && !confirm(`Claude에게 공개 판단을 맡길까요?\n\n· 공개 후보 ${counts.candidate}건 · 사람 판단 ${counts.human}건 → 공개 승인·제외·보류\n· 동의 필요 ${counts.consent}건 → 부산·경남 밖·행사 아님·지난 행사·중복만 제외(허락 없이 공개하지 않음)\n\n한 번에 40건까지, 지금 이 화면에서 바로 판단합니다(한 건에 30초~1분). 다 끝날 때까지 이 화면을 열어 두세요.\n공개 승인한 것은 끝난 뒤 바로 포스터·링크·중복을 확인해 공개합니다. 판단마다 이유가 카드에 남고, 제외한 것은 «반영 안 한 것»에서 되돌릴 수 있습니다.`)) return;
        setErr("");
        let started: { request_id: string; ids: string[]; total: number };
        try { started = await call({ action: "start" }); }
        catch (e) { setErr(`자동판단을 시작하지 못했습니다: ${e instanceof Error ? e.message : e}`); await load(); return; }
        const p: Progress = { done: 0, total: started.ids.length, publish: 0, reject: 0, hold: 0, skipped: 0, failed: 0, lastFail: "" };
        setRun({ ...p });
        const queue = [...started.ids];
        const toPublish: string[] = [];
        const worker = async () => {
            for (let id = queue.shift(); id; id = queue.shift()) {
                let res: { result?: string; note?: string };
                try { res = await call({ action: "judge", request_id: started.request_id, id }); }
                catch (e) { res = { result: "failed", note: e instanceof Error ? e.message : String(e) }; }
                const k = res.result as keyof Progress;
                if (k === "publish") toPublish.push(id);
                if (k === "publish" || k === "reject" || k === "hold" || k === "skipped") p[k]++;
                else { p.failed++; p.lastFail = res.note || "이유 없음"; }
                p.done++;
                setRun({ ...p });
            }
        };
        await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, worker));
        try { await call({ action: "finish", request_id: started.request_id, failed: p.failed }); }
        catch (e) { setErr(`결과를 닫지 못했습니다: ${e instanceof Error ? e.message : e}`); }
        let note = "";
        if (toPublish.length) {
            try { note = publishSummary(await publishNow(toPublish)); }
            catch (e) { note = `공개 승인한 ${toPublish.length}건을 바로 공개하지 못했습니다(${e instanceof Error ? e.message : e}). 다음 정기 실행이 확인합니다.`; }
        }
        setRun(null);
        await load();
        doneRef.current();
        if (note) alert(`자동판단이 공개 승인한 글 ${toPublish.length}건

${note}`);
    };

    const s = req?.summary || {};
    const line = run ? `판단 중 ${run.done}/${run.total} · 공개 승인 ${run.publish} · 제외 ${run.reject} · 보류 ${run.hold}${run.skipped ? ` · 건너뜀 ${run.skipped}` : ""}${run.failed ? ` · 실패 ${run.failed}(${run.lastFail})` : ""} — 이 화면을 열어 두세요`
        : !req ? "아직 판단한 적이 없습니다."
            : open ? `${fmt(req.started_at || req.requested_at)}에 시작한 판단이 끝나지 않았습니다 — «이어서 판단»을 누르면 남은 것부터 판단합니다`
                : req.status === "done" ? `마지막 자동판단 ${fmt(req.finished_at)} · 공개 승인 ${s.publish ?? 0} · 제외 ${s.reject ?? 0} · 보류 ${s.hold ?? 0}${s.skipped ? ` · 건너뜀 ${s.skipped}` : ""}${s.failed ? ` · 실패 ${s.failed}` : ""}${s.remaining ? ` · 남은 대상 ${s.remaining}건 — 다시 누르면 이어서 판단` : ""}`
                    : `자동판단 실패 ${fmt(req.finished_at)} — ${req.error || "이유 없음"}`;

    return (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl bg-card px-3 py-2.5 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
            <button type="button" onClick={go} disabled={!!run || (!open && total === 0)}
                title={run ? "판단 중입니다" : !open && total === 0 ? "판단할 글이 없습니다" : "공개 후보·사람 판단·동의 필요 글을 Claude가 지금 판단합니다"}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[13.5px] font-semibold text-on-accent disabled:opacity-50">
                <Sparkles size={15} aria-hidden className={run ? "animate-pulse" : ""} />{run ? "판단 중…" : open ? "이어서 판단" : "자동판단"}
            </button>
            <p className={`min-w-0 flex-1 text-[13px] ${req?.status === "failed" || err || run?.failed ? "font-semibold text-[#8f2218]" : "text-ink-soft"}`} role="status">{err || line}</p>
        </div>
    );
}
