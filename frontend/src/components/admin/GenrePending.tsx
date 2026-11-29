"use client";

import { useCallback, useEffect, useState } from "react";
import { Paper, Group, Title, Text, Stack } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { todayKST } from "@/lib/utils";
import { AdminGenreControl } from "@/components/ui/AdminGenreControl";
import { AdminEventCard } from "@/components/admin/AdminEventCard";
import { AdminEventDetail, eventCardFields, type AdminEvent } from "@/components/admin/AdminEventDetail";

const COLS = "id,title,category,subcategory,subcategory_by,subcategory_evidence,region,venue,event_date_start,event_date_end,source,original_url,poster_image_url,price_info,is_free,description,status";
const PAGE = 30;

/**
 * «세부 판정 대기» (specs/015 US3): 규칙으로 못 정한 공개 행사. 고르면 운영자 확정으로 남고 목록에서 빠진다.
 * 모양은 공개 판단·행사와 같은 행사 카드 틀(specs/024). 카드를 누르면 같은 화면 위에 자세히 보기 창이 열린다 —
 * 예전에는 제목이 공개 화면을 새 탭으로 열었다(운영자 2026-11-29 «왜 또 새창이 열려»)
 */
export function GenrePending() {
    const [rows, setRows] = useState<AdminEvent[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [detailId, setDetailId] = useState<string | null>(null);
    const [shown, setShown] = useState(PAGE);

    const load = useCallback(async () => {
        const { data, error } = await supabase.from("events").select(COLS)
            .eq("status", "PUBLISHED").eq("subcategory_pending", true).gte("event_date_end", todayKST())
            .order("event_date_start", { ascending: true }).limit(200);
        if (error) { setError(error.message); return; }
        setRows((data || []) as AdminEvent[]);
    }, []);
    useEffect(() => { load(); }, [load]);

    // 고르면 그 행사만 목록에서 뺀다(다시 읽으면 스크롤이 처음으로 돌아가지 않게)
    const saved = (id: string) => { setRows(prev => (prev || []).filter(r => r.id !== id)); setDetailId(null); };
    const control = (r: AdminEvent) => (
        <AdminGenreControl compact eventId={r.id} category={r.category || ""} sub={r.subcategory} by={r.subcategory_by ?? null} pending onSaved={() => saved(r.id)} />
    );
    const detail = (rows || []).find(r => r.id === detailId) || null;

    return (
        <Paper withBorder radius="md" p="md" id="genre-pending">
            <Group justify="space-between" mb="xs">
                <Title order={4}>세부 판정 대기 {rows ? `${rows.length}건` : ""}</Title>
                <Text size="xs" c="dimmed">규칙으로 갈래를 못 정한 진행 중·예정 행사 · 고르면 운영자 확정</Text>
            </Group>
            {error && <Text size="sm" className="pica-err">불러오지 못했습니다: {error}</Text>}
            {rows && rows.length === 0 && <Text size="sm" c="dimmed">대기 중인 행사가 없습니다.</Text>}
            <Stack gap="md">
                {(rows || []).slice(0, shown).map(r => (
                    <AdminEventCard key={r.id} {...eventCardFields(r)} onOpen={() => setDetailId(r.id)}
                        reason={r.subcategory_evidence ? { label: "판정 근거", text: r.subcategory_evidence.replace(/^판정 대기:\s*/, "") } : undefined}
                        actions={control(r)} />
                ))}
                {rows && rows.length > shown && (
                    <button type="button" onClick={() => setShown(n => n + PAGE)} className="h-9 rounded-full border border-line bg-card px-4 text-[13.5px] font-semibold text-ink">
                        더 보기 ({shown}/{rows.length})
                    </button>
                )}
            </Stack>
            <AdminEventDetail ev={detail} onClose={() => setDetailId(null)}>
                {detail && <><span className="text-[13px] font-semibold text-ink-soft">세부 갈래 고르기</span>{control(detail)}</>}
            </AdminEventDetail>
        </Paper>
    );
}
