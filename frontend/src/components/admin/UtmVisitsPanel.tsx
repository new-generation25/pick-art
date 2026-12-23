"use client";

import { useEffect, useState } from "react";
import { Empty, ErrorNote, Loading, MoreButton, Table } from "@/components/admin/ui";
import { md } from "@/lib/adminTime";
import { supabase } from "@/lib/supabase";

// «현황» › 이용자 › 링크 이름표로 들어온 수 (utm, 12/20). 인스타 프로필·스토리 링크 스티커 등에 붙인 utm 으로 들어온 창을 날짜·source·medium·campaign 별로 센다
// (utm_visits_daily, count_utm). Vercel 방문 집계는 utm 기준을 유료에서만 줘서 사이트가 직접 센다. 운영자 기기·자동 브라우저는 세지 않는다.

type Row = { day: string; source: string; medium: string; campaign: string; n: number };
const DAYS = 30, STEP = 30;

// 링크에 붙인 영어 이름표 → 화면에 보이는 말. 모르는 것은 적힌 그대로 보인다(원래 값은 title 에)
const SOURCE: Record<string, string> = { instagram: "인스타그램", threads: "쓰레드", facebook: "페이스북", youtube: "유튜브", share: "공유 단추", dm: "DM", qr: "QR" };
const MEDIUM: Record<string, string> = { post: "글", social: "SNS 링크", bio: "계정 소개 링크", profile: "계정 소개 링크", story: "스토리", reply: "답글", dm: "DM", message: "DM", link: "링크", shorts: "쇼츠" };
const CAMPAIGN: Record<string, string> = { profile: "계정 소개", bio: "계정 소개", partners: "협약 안내", event: "행사", list: "목록", daily: "날마다", consent: "허락" };
const campaignName = (c: string) => {
    const m = c.match(/^(\d{2})(\d{2})_(.+)$/);   // «1224_event» = 12/24 행사 글
    return m ? `${+m[1]}/${+m[2]} ${CAMPAIGN[m[3]] || m[3]}` : CAMPAIGN[c] || c || "—";
};

export function UtmVisitsPanel() {
    const [rows, setRows] = useState<Row[] | null>(null);
    const [error, setError] = useState("");
    const [shown, setShown] = useState(STEP);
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

    // 어디서·방식별 30일 합계
    const totals = new Map<string, number>();
    for (const r of rows || []) {
        // 12/23~ 공유 버튼(share/link)·DM 짧은 주소 /partner(instagram/dm)는 우리말 이름으로
        const k = r.source === "share" && r.medium === "link" ? "공유 링크" : r.source === "instagram" && r.medium === "dm" ? "인스타 DM" : `${SOURCE[r.source] || r.source} · ${MEDIUM[r.medium] || r.medium || "—"}`;
        totals.set(k, (totals.get(k) || 0) + r.n);
    }
    const top = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const n = (v: number) => v.toLocaleString("ko-KR");

    if (error) return <ErrorNote>링크 이름표 숫자를 읽지 못했습니다: {error}</ErrorNote>;
    if (!rows) return <Loading />;
    return (
        <>
            <p className="mb-2 max-w-3xl text-[13px] leading-relaxed text-ink-soft">인스타 프로필·스토리 링크처럼 이름표(utm)를 붙인 주소로 들어온 창 수입니다. 창 하나에 같은 조합은 한 번만 셉니다. 최근 {DAYS}일, 한국 날짜.</p>
            {top.length === 0 ? <Empty>아직 기록이 없습니다.</Empty> : (
                <div className="grid items-start gap-2.5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                    <Table caption="어디서·방식별 합계" head={[{ label: `${DAYS}일 합계` }, { label: "창", num: true }]}>
                        {top.map(([k, v]) => <tr key={k}><td>{k}</td><td className="pica-num text-right">{n(v)}</td></tr>)}
                    </Table>
                    <div className="min-w-0">
                        <Table caption="날짜별" head={[{ label: "날짜" }, { label: "어디서" }, { label: "방식" }, { label: "이름" }, { label: "창", num: true }]}>
                            {rows.slice(0, shown).map(r => (
                                <tr key={`${r.day}|${r.source}|${r.medium}|${r.campaign}`} title={`${r.source} / ${r.medium} / ${r.campaign}`}>
                                    <td>{md(r.day)}</td><td>{SOURCE[r.source] || r.source}</td><td>{MEDIUM[r.medium] || r.medium || "—"}</td><td className="[overflow-wrap:anywhere]">{campaignName(r.campaign)}</td><td className="pica-num text-right">{n(r.n)}</td>
                                </tr>
                            ))}
                        </Table>
                        <MoreButton left={rows.length - shown} unit="줄" onClick={() => setShown(s => s + STEP)} />
                    </div>
                </div>
            )}
        </>
    );
}
