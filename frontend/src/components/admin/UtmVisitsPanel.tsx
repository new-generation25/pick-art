"use client";

import { useEffect, useState } from "react";
import { Paper, Table, Text, Title } from "@mantine/core";
import { supabase } from "@/lib/supabase";

// «현황» › utm 유입 (12/20). 인스타 프로필·스토리 링크 스티커 등에 붙인 utm 으로 들어온 창을 날짜·source·medium·campaign 별로 센다
// (utm_visits_daily, count_utm). Vercel 방문 집계는 utm 기준을 유료에서만 줘서 사이트가 직접 센다. 운영자 기기·자동 브라우저는 세지 않는다.

type Row = { day: string; source: string; medium: string; campaign: string; n: number };
const DAYS = 30;

export function UtmVisitsPanel() {
    const [rows, setRows] = useState<Row[] | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const since = new Date(Date.now() - DAYS * 86400000).toISOString().slice(0, 10);
            const { data, error: err } = await supabase.from("utm_visits_daily").select("day,source,medium,campaign,n")
                .gte("day", since).order("day", { ascending: false }).order("n", { ascending: false }).limit(1000);
            if (cancelled) return;
            if (err) { setError(err.message); setRows([]); return; }
            setRows((data || []) as Row[]);
        })();
        return () => { cancelled = true; };
    }, []);

    // source·medium 별 30일 합계
    const totals = new Map<string, number>();
    for (const r of rows || []) {
        // 12/23~ 공유 버튼(share/link)·DM 짧은 주소 /partner(instagram/dm)는 우리말 이름으로
        const k = r.source === "share" && r.medium === "link" ? "공유 링크" : r.source === "instagram" && r.medium === "dm" ? "인스타 DM" : `${r.source} / ${r.medium || "—"}`;
        totals.set(k, (totals.get(k) || 0) + r.n);
    }
    const top = [...totals.entries()].sort((a, b) => b[1] - a[1]);

    return (
        <Paper withBorder radius="md" p="md" id="utm-visits">
            <Title order={4}>utm 유입</Title>
            <Text size="xs" c="dimmed" mb="sm">utm 이 붙은 링크(인스타 프로필·스토리 링크 스티커 등)로 들어온 창 수입니다. 창 하나에 같은 조합은 한 번만 셉니다. 최근 {DAYS}일, 한국 날짜.</Text>
            {error && <Text size="sm" className="pica-err">읽지 못했습니다: {error}</Text>}
            {rows && rows.length === 0 && !error && <Text size="sm" c="dimmed">아직 기록이 없습니다.</Text>}
            {top.length > 0 && (
                <>
                    <Text size="sm" fw={700} mb={4}>source / medium 합계</Text>
                    <Table verticalSpacing={2} fz="xs" mb="sm">
                        <Table.Tbody>
                            {top.map(([k, n]) => <Table.Tr key={k}><Table.Td>{k}</Table.Td><Table.Td ta="right">{n}</Table.Td></Table.Tr>)}
                        </Table.Tbody>
                    </Table>
                    <Text size="sm" fw={700} mb={4}>날짜별</Text>
                    <Table verticalSpacing={2} fz="xs">
                        <Table.Thead>
                            <Table.Tr><Table.Th>날짜</Table.Th><Table.Th>source</Table.Th><Table.Th>medium</Table.Th><Table.Th>campaign</Table.Th><Table.Th ta="right">창</Table.Th></Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                            {(rows || []).map(r => (
                                <Table.Tr key={`${r.day}|${r.source}|${r.medium}|${r.campaign}`}>
                                    <Table.Td>{r.day.slice(5).replace("-", "/")}</Table.Td><Table.Td>{r.source}</Table.Td><Table.Td>{r.medium || "—"}</Table.Td><Table.Td>{r.campaign || "—"}</Table.Td><Table.Td ta="right">{r.n}</Table.Td>
                                </Table.Tr>
                            ))}
                        </Table.Tbody>
                    </Table>
                </>
            )}
        </Paper>
    );
}
