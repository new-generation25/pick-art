"use client";

import { useEffect, useState } from "react";
import { Empty, ErrorNote, Fold, SectionHead, StatBand, Table } from "@/components/admin/ui";
import { md } from "@/lib/adminTime";
import { supabase } from "@/lib/supabase";

// «현황» › 앱 설치 안내 (12/19 운영자 «앱설치에 대한 안내가 없는거 아니야?»). 휴대폰 하단 «앱으로 설치» 띠(InstallBand)가
// 날짜별 숫자만 올린다(site_counts_daily, count_site). 사람·기기는 남기지 않는다. 운영자 기기·자동 브라우저는 세지 않는다.

// 같은 표에서 세는 «특집·골라 줘» 숫자(specs/034)도 아래 틀을 함께 쓴다
type Row = { day: string; kind: string; n: number };
type CountKind = { kind: string; name: string; what: string };
const KINDS: CountKind[] = [
    { kind: "inapp_visit", name: "앱 안 브라우저 방문", what: "인스타·페이스북·카톡 안에서 연 창(창 하나에 한 번)" },
    { kind: "install_band_shown", name: "설치 띠 보임", what: "휴대폰 사파리·크롬에서 하단 띠가 보인 창(창 하나에 한 번)" },
    { kind: "install_click", name: "설치·열기 누름", what: "띠 버튼·꼬리말 «앱 설치»·«크롬으로 열기»를 누른 횟수" },
    { kind: "app_installed", name: "설치 완료", what: "브라우저가 설치 완료를 알린 횟수(안드로이드·PC 크롬·엣지만, 아이폰은 알 수 없음)" },
];
const SPECIAL_KINDS: CountKind[] = [
    { kind: "special_year_end", name: "연말 특집 방문", what: "«크리스마스부터 제야까지»를 연 창(창 하나에 한 번)" },
    { kind: "special_to_event", name: "특집에서 행사로", what: "특집에서 행사 화면으로 들어간 횟수" },
];
const STAMP_KINDS: CountKind[] = [{ kind: "stamp_added", name: "우표 붙임", what: "우표를 붙인 횟수(기기·계정 모두). 무엇을 봤는지는 보내지 않는다" }];
const DAYS = 14;

export function InstallCountsPanel() {
    return <SiteCounts id="install-counts" title="앱 설치 안내" kinds={KINDS} intro="휴대폰 하단 «앱으로 설치» 띠와 꼬리말 «앱 설치»의 숫자입니다." />;
}

export function SpecialCountsPanel() {
    return <SiteCounts id="special-counts" title="특집" kinds={SPECIAL_KINDS} intro="국내에서 사람으로 본 접속만 셉니다. 계정은 남기지 않습니다." />;
}

/** 우표첩(specs/035): 붙인 횟수 + 계정 우표의 합계. «한 달 안 두 번째» 30%가 다음 단계(추천 한 줄)로 가는 기준 */
export function StampCountsPanel() {
    const [s, setS] = useState<{ members: number; stamps: number; first_month: number; second_month: number } | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        void supabase.rpc("admin_stamp_stats").then(({ data, error: e }) => { if (e) setError(e.message); else setS(data?.[0] ?? null); });
    }, []);
    const rate = s && s.first_month > 0 ? `${Math.round((s.second_month / s.first_month) * 100)}%` : "아직 없음";
    return (
        <>
            <SiteCounts id="stamp-counts" title="우표첩" kinds={STAMP_KINDS} intro="국내에서 사람으로 본 접속만 셉니다. 계정은 남기지 않습니다." />
            {error ? <ErrorNote>계정 우표 합계를 읽지 못했습니다: {error}</ErrorNote> : (
                <StatBand items={[
                    { label: "계정에 우표가 있는 회원", value: s ? s.members : "…" },
                    { label: "계정 우표", value: s ? s.stamps : "…" },
                    { label: "한 달 안에 두 번째", title: "첫 우표를 붙인 지 30일이 지난 회원 가운데 30일 안에 두 번째를 붙인 비율. 30%를 넘으면 다음 단계로", value: s ? (s.first_month > 0 ? `${rate} (${s.second_month}/${s.first_month})` : rate) : "…" },
                ]} />
            )}
        </>
    );
}

function SiteCounts({ id, title, kinds, intro }: { id: string; title: string; kinds: CountKind[]; intro: string }) {
    const [rows, setRows] = useState<Row[] | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
            const { data, error: err } = await supabase.from("site_counts_daily").select("day,kind,n").in("kind", kinds.map(k => k.kind)).gte("day", since).order("day", { ascending: false });
            if (cancelled) return;
            if (err) { setError(err.message); setRows([]); return; }
            setRows((data || []) as Row[]);
        })();
        return () => { cancelled = true; };
    }, [kinds]);

    const sum = (k: string) => (rows || []).filter(r => r.kind === k).reduce((a, r) => a + r.n, 0);
    const days = Array.from(new Set((rows || []).map(r => r.day))).slice(0, DAYS);
    const at = (d: string, k: string) => (rows || []).find(r => r.day === d && r.kind === k)?.n ?? 0;

    return (
        <>
            <SectionHead id={id} title={title} sub="최근 30일 합계" />
            {error ? <ErrorNote>{title} 숫자를 읽지 못했습니다: {error}</ErrorNote>
                : rows && days.length === 0 ? <Empty>아직 기록이 없습니다.</Empty>
                    : <StatBand items={kinds.map(k => ({ label: k.name, title: k.what, value: rows ? sum(k.kind) : "…" }))} />}
            {days.length > 0 && (
                <Fold title={`날짜별(기록이 있는 최근 ${DAYS}일)과 세는 방법`}>
                    <Table caption={`${title} 날짜별`} minWidth={520} head={[{ label: "날짜" }, ...kinds.map(k => ({ label: k.name, num: true }))]}>
                        {days.map(d => (
                            <tr key={d}><td>{md(d)}</td>{kinds.map(k => <td key={k.kind} className="pica-num text-right">{at(d, k.kind).toLocaleString("ko-KR")}</td>)}</tr>
                        ))}
                    </Table>
                    <ul className="m-0 mt-2 list-disc space-y-0.5 pl-5 text-[13px] leading-relaxed text-ink-soft">
                        <li>{intro}</li>
                        {kinds.map(k => <li key={k.kind}>{k.name}: {k.what}</li>)}
                    </ul>
                </Fold>
            )}
        </>
    );
}
