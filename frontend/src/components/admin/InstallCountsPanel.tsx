"use client";

import { useEffect, useState } from "react";
import { Empty, ErrorNote, Fold, SectionHead, StatBand, Table } from "@/components/admin/ui";
import { md } from "@/lib/adminTime";
import { supabase } from "@/lib/supabase";

// «현황» › 앱 설치 안내 (12/19 운영자 «앱설치에 대한 안내가 없는거 아니야?»). 휴대폰 하단 «앱으로 설치» 띠(InstallBand)가
// 날짜별 숫자만 올린다(site_counts_daily, count_site). 사람·기기는 남기지 않는다. 운영자 기기·자동 브라우저는 세지 않는다.

type Kind = "install_band_shown" | "install_click" | "app_installed" | "inapp_visit";
type Row = { day: string; kind: Kind; n: number };
const KINDS: { kind: Kind; name: string; what: string }[] = [
    { kind: "inapp_visit", name: "앱 안 브라우저 방문", what: "인스타·페이스북·카톡 안에서 연 창(창 하나에 한 번)" },
    { kind: "install_band_shown", name: "설치 띠 보임", what: "휴대폰 사파리·크롬에서 하단 띠가 보인 창(창 하나에 한 번)" },
    { kind: "install_click", name: "설치·열기 누름", what: "띠 버튼·꼬리말 «앱 설치»·«크롬으로 열기»를 누른 횟수" },
    { kind: "app_installed", name: "설치 완료", what: "브라우저가 설치 완료를 알린 횟수(안드로이드·PC 크롬·엣지만, 아이폰은 알 수 없음)" },
];
const DAYS = 14;

export function InstallCountsPanel() {
    const [rows, setRows] = useState<Row[] | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
            const { data, error: err } = await supabase.from("site_counts_daily").select("day,kind,n").gte("day", since).order("day", { ascending: false });
            if (cancelled) return;
            if (err) { setError(err.message); setRows([]); return; }
            setRows((data || []) as Row[]);
        })();
        return () => { cancelled = true; };
    }, []);

    const sum = (k: Kind) => (rows || []).filter(r => r.kind === k).reduce((a, r) => a + r.n, 0);
    const days = Array.from(new Set((rows || []).map(r => r.day))).slice(0, DAYS);
    const at = (d: string, k: Kind) => (rows || []).find(r => r.day === d && r.kind === k)?.n ?? 0;

    return (
        <>
            <SectionHead id="install-counts" title="앱 설치 안내" sub="최근 30일 합계" />
            {error ? <ErrorNote>앱 설치 숫자를 읽지 못했습니다: {error}</ErrorNote>
                : rows && days.length === 0 ? <Empty>아직 기록이 없습니다.</Empty>
                    : <StatBand items={KINDS.map(k => ({ label: k.name, title: k.what, value: rows ? sum(k.kind) : "…" }))} />}
            {days.length > 0 && (
                <Fold title={`날짜별(기록이 있는 최근 ${DAYS}일)과 세는 방법`}>
                    <Table caption="앱 설치 안내 날짜별" minWidth={520} head={[{ label: "날짜" }, ...KINDS.map(k => ({ label: k.name, num: true }))]}>
                        {days.map(d => (
                            <tr key={d}><td>{md(d)}</td>{KINDS.map(k => <td key={k.kind} className="pica-num text-right">{at(d, k.kind).toLocaleString("ko-KR")}</td>)}</tr>
                        ))}
                    </Table>
                    <ul className="m-0 mt-2 list-disc space-y-0.5 pl-5 text-[13px] leading-relaxed text-ink-soft">
                        <li>휴대폰 하단 «앱으로 설치» 띠와 꼬리말 «앱 설치»의 숫자입니다.</li>
                        {KINDS.map(k => <li key={k.kind}>{k.name}: {k.what}</li>)}
                    </ul>
                </Fold>
            )}
        </>
    );
}
