"use client";

// «판별» (specs/031 B, 운영자 2026-12-05 «py로 잘 걸러지지 않는 부분이 있고 … api를 사용해»).
// 정기 수집이 넣은 새 글은 «판별 대기»(관리자 목록에는 안 보임)에 있다. 이 화면을 열면 판별 대기가 있을 때 바로
// 서버(/api/admin/screen)가 Claude API 로 글마다 본문·포스터를 읽고 행사·반려·중복을 정해 공개 후보·동의 필요·사람 판단에 넣는다.
// 버튼으로 다시 돌릴 수도 있다. 화면을 닫으면 멈추고, 남은 것은 다음에 화면을 열 때나 PC 예약 회차의 판별(screen_review.py)이 잇는다.

import { useEffect, useRef, useState } from "react";
import { ScanSearch } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearAdminReadCache } from "@/lib/adminReadCache";

type Progress = { done: number; total: number; waiting: number; counts: Record<string, number>; failed: number; lastFail: string };
const WORKERS = 3;
const NAMES: Record<string, string> = { candidate: "공개 후보", consent: "동의 필요", human: "사람 판단", reject: "반려", duplicate: "중복", expired: "끝남" };

async function call(body: Record<string, unknown>) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("로그인이 필요합니다");
    const r = await fetch("/api/admin/screen", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    clearAdminReadCache();   // 서버가 DB 를 바꿨다 — 관리자 읽기 기억을 비운다
    if (!r.ok) throw new Error(j.error || `서버 오류(${r.status})`);
    return j;
}

/** waiting: 지금 판별 대기 수(이 화면이 읽은 REVIEW 중 review_bucket=screen). onDone: 끝나면 목록 다시 읽기 */
export function ScreenRunner({ waiting, loading, onDone }: { waiting: number; loading: boolean; onDone: () => void }) {
    const [run, setRun] = useState<Progress | null>(null);
    const [last, setLast] = useState<Progress | null>(null);
    const [err, setErr] = useState("");
    const busy = useRef(false);
    const doneRef = useRef(onDone);
    useEffect(() => { doneRef.current = onDone; }, [onDone]);

    const go = async () => {
        if (busy.current) return;
        busy.current = true; setErr("");
        let list: { ids: string[]; total: number };
        try { list = await call({ action: "list" }); }
        catch (e) { setErr(`판별을 시작하지 못했습니다: ${e instanceof Error ? e.message : e}`); busy.current = false; return; }
        const p: Progress = { done: 0, total: list.ids.length, waiting: list.total, counts: {}, failed: 0, lastFail: "" };
        if (!list.ids.length) { busy.current = false; return; }
        setRun({ ...p });
        const queue = [...list.ids];
        const worker = async () => {
            for (let id = queue.shift(); id; id = queue.shift()) {
                let res: { result?: string; note?: string };
                try { res = await call({ action: "judge", id }); }
                catch (e) { res = { result: "failed", note: e instanceof Error ? e.message : String(e) }; }
                if (res.result === "failed") { p.failed++; p.lastFail = res.note || "이유 없음"; }
                else p.counts[res.result || "skipped"] = (p.counts[res.result || "skipped"] || 0) + 1;
                p.done++;
                setRun({ ...p, counts: { ...p.counts } });
            }
        };
        await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length) }, worker));
        setRun(null); setLast(p);
        busy.current = false;
        doneRef.current();
    };

    // 화면을 열었을 때 판별 대기가 있으면 한 번 바로 돈다(운영자 «실시간 처리를 해야하면 api를 사용해»)
    const auto = useRef(false);
    useEffect(() => {
        if (loading || auto.current || waiting === 0) return;
        auto.current = true;
        const t = setTimeout(() => { void go(); }, 0);
        return () => clearTimeout(t);
    }, [loading, waiting]);

    if (!run && !last && !err && waiting === 0) return null;
    const parts = (p: Progress) => Object.entries(p.counts).filter(([k]) => k !== "skipped").map(([k, n]) => `${NAMES[k] || k} ${n}`).join(" · ");
    const line = run ? `판별 중 ${run.done}/${run.total}${run.waiting > run.total ? ` (판별 대기 ${run.waiting}건 중)` : ""}${parts(run) ? ` · ${parts(run)}` : ""}${run.failed ? ` · 실패 ${run.failed}(${run.lastFail})` : ""} — 이 화면을 열어 두세요`
        : last ? `방금 판별 ${last.done}건${parts(last) ? ` · ${parts(last)}` : ""}${last.failed ? ` · 실패 ${last.failed}(${last.lastFail})` : ""}${waiting ? ` · 남은 판별 대기 ${waiting}건` : ""}`
            : `판별 대기 ${waiting}건 — 새로 수집한 글을 Claude가 읽고 갈래에 넣습니다`;
    return (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl bg-card px-3 py-2.5 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
            <button type="button" onClick={() => { void go(); }} disabled={!!run || waiting === 0}
                title={run ? "판별 중입니다" : waiting === 0 ? "판별 대기 글이 없습니다" : "판별 대기 글을 Claude가 지금 읽고 갈래에 넣습니다"}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-card px-3.5 text-[13.5px] font-semibold text-ink shadow-[0_1px_4px_rgba(30,26,21,.12)] disabled:opacity-50">
                <ScanSearch size={15} aria-hidden className={run ? "animate-pulse" : ""} />{run ? "판별 중…" : "판별"}
            </button>
            <p className={`min-w-0 flex-1 text-[13px] ${err || run?.failed || last?.failed ? "font-semibold text-[#8f2218]" : "text-ink-soft"}`} role="status">{err || line}</p>
        </div>
    );
}
