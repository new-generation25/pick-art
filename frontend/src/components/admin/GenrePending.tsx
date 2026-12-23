"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { todayKST } from "@/lib/utils";
import { SHOW_SUBCATEGORY } from "@/lib/categories";
import { AdminGenreControl } from "@/components/ui/AdminGenreControl";
import { AdminEventCard } from "@/components/admin/AdminEventCard";
import { AdminEventDetail, eventCardFields, type AdminEvent } from "@/components/admin/AdminEventDetail";
import { Empty, ErrorNote, InfoNote, Loading, MoreButton, ResultLine } from "@/components/admin/ui";

const COLS = "id,title,category,subcategory,subcategory_by,subcategory_evidence,region,venue,event_date_start,event_date_end,source,original_url,poster_image_url,price_info,is_free,description,status";
const PAGE = 30;

/**
 * «세부 판정 대기» (specs/015 US3): 규칙으로 못 정한 공개 행사. 고르면 운영자 확정으로 남고 목록에서 빠진다.
 * 모양은 공개 판단·행사와 같은 행사 카드 틀(specs/024). 카드를 누르면 같은 화면 위에 자세히 보기 창이 열린다 —
 * 예전에는 제목이 공개 화면을 새 탭으로 열었다(운영자 2026-11-29 «왜 또 새창이 열려»)
 * onCount: 남은 수(200건에서 자르지 않은 실제 수)를 화면 탭에 알린다.
 */
export function GenrePending({ onCount }: { onCount?: (n: number) => void }) {
    const [rows, setRows] = useState<AdminEvent[] | null>(null);
    const [total, setTotal] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [detailId, setDetailId] = useState<string | null>(null);
    const [shown, setShown] = useState(PAGE);

    const load = useCallback(async () => {
        const { data, count, error } = await supabase.from("events").select(COLS, { count: "exact" })
            .eq("status", "PUBLISHED").eq("subcategory_pending", true).gte("event_date_end", todayKST())
            .order("event_date_start", { ascending: true }).limit(200);
        if (error) { setError(error.message); return; }
        setRows((data || []) as AdminEvent[]); setTotal(count ?? (data || []).length);
    }, []);
    useEffect(() => { (async () => { await load(); })(); }, [load]);
    useEffect(() => { if (rows) onCount?.(total); }, [rows, total]);   // eslint-disable-line react-hooks/exhaustive-deps

    // 고르면 그 행사만 목록에서 뺀다(다시 읽으면 스크롤이 처음으로 돌아가지 않게)
    const saved = (id: string) => { setRows(prev => (prev || []).filter(r => r.id !== id)); setTotal(n => Math.max(0, n - 1)); setDetailId(null); };
    const control = (r: AdminEvent) => (
        <AdminGenreControl compact eventId={r.id} category={r.category || ""} sub={r.subcategory} by={r.subcategory_by ?? null} pending onSaved={() => saved(r.id)} />
    );
    const detail = (rows || []).find(r => r.id === detailId) || null;

    return (
        <section id="genre-pending" aria-label="세부 판정 대기">
            <p className="mt-3 px-1 text-[13px] leading-relaxed text-ink-soft">규칙으로 갈래를 정하지 못한 진행 중·예정 행사입니다. 고르면 운영자 확정으로 남고 목록에서 빠집니다.{!SHOW_SUBCATEGORY && " 세부 갈래는 지금 이용자 화면에는 보이지 않습니다."}</p>
            {error && <ErrorNote>세부 판정 대기를 불러오지 못했습니다: {error}</ErrorNote>}
            {!rows ? !error && <Loading /> : total === 0 ? <Empty>대기 중인 행사가 없습니다.</Empty> : <>
                <ResultLine total={total} shown={Math.min(shown, rows.length)} />
                <div className="flex flex-col gap-3">
                    {rows.slice(0, shown).map(r => (
                        <AdminEventCard key={r.id} {...eventCardFields(r)} onOpen={() => setDetailId(r.id)}
                            reason={r.subcategory_evidence ? { label: "판정 근거", text: r.subcategory_evidence.replace(/^판정 대기:\s*/, "") } : undefined}
                            actions={control(r)} />
                    ))}
                </div>
                <MoreButton left={rows.length - shown} onClick={() => setShown(n => n + PAGE)} />
                {rows.length <= shown && total > rows.length && <InfoNote>한 번에 200건까지 읽습니다. 나머지 {(total - rows.length).toLocaleString("ko-KR")}건은 머리 줄 «새로고침»을 누르면 이어서 나옵니다.</InfoNote>}
            </>}
            <AdminEventDetail ev={detail} onClose={() => setDetailId(null)}>
                {detail && <><span className="text-[13px] font-semibold text-ink-soft">세부 갈래 고르기</span>{control(detail)}</>}
            </AdminEventDetail>
        </section>
    );
}
