"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, Select } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { monthRange, totalsByEvent, toCsv, type CountRow, type EventTotal } from "@/lib/eventCounts";
import { COUNT_RULE_CHANGED } from "@/lib/usageRules";
import { Empty, ErrorNote, FilterBar, InfoNote, LinkPill, Loading, MoreButton, PageHead, ResultLine, SelectPill, StatBand, Table } from "@/components/admin/ui";
import { md } from "@/lib/adminTime";

// 행사별 노출·클릭 (specs/011·012). event_counts_daily 는 관리자만 읽는다(RLS).
// 표기는 «노출(상세 조회)·클릭(원본 열기·캘린더·공유)». 관객 수·예매가 아니다. 누구나 부를 수 있는 집계라 근사치다
const VERCEL_ANALYTICS = "https://vercel.com/new-generation25s-projects/pick-art/analytics";
const PAGE = 50;   // 표에 한 번에 그리는 줄(CSV 는 늘 전부)

type EventInfo = { id: string; title: string; venue: string | null; event_date_start: string | null; event_date_end: string | null };
type Org = { id: string; name: string; kind: string };

function thisMonth() {
    const d = new Date(Date.now() + 9 * 3600 * 1000); // 한국 날짜
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function recentMonths(n: number) {
    const [y, m] = thisMonth().split("-").map(Number);
    return Array.from({ length: n }, (_, i) => {
        const d = new Date(Date.UTC(y, m - 1 - i, 1));
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    });
}

export default function AdminCountsPage() {
    const [month, setMonth] = useState(thisMonth());
    const [orgId, setOrgId] = useState<string | null>(null);
    const [orgs, setOrgs] = useState<Org[]>([]);
    const [orgEvents, setOrgEvents] = useState<Set<string> | null>(null);
    const [totals, setTotals] = useState<EventTotal[] | null>(null);
    const [info, setInfo] = useState<Map<string, EventInfo>>(new Map());
    const [error, setError] = useState<string | null>(null);
    const [sideErr, setSideErr] = useState("");   // 단체·행사 이름을 못 읽음
    const [orgErr, setOrgErr] = useState("");     // 고른 단체의 행사를 못 읽음
    const [limit, setLimit] = useState(PAGE);

    useEffect(() => {
        supabase.from("orgs").select("id, name, kind").order("name").limit(2000)
            .then(({ data, error }) => { if (error) setSideErr(`단체 목록을 읽지 못했습니다: ${error.message}`); setOrgs((data || []) as Org[]); });
    }, []);

    useEffect(() => {
        if (!orgId) return;
        let cancelled = false;
        supabase.from("event_orgs").select("event_id").eq("org_id", orgId).limit(5000)
            .then(({ data, error }) => {
                if (cancelled) return;
                if (error) setOrgErr(`이 단체의 행사를 읽지 못했습니다: ${error.message}`);
                else setOrgEvents(new Set((data || []).map(r => r.event_id as string)));
            });
        return () => { cancelled = true; };
    }, [orgId]);
    // 단체를 바꾸면 그 단체의 행사가 올 때까지 표와 CSV 를 비워 둔다(이름은 단체인데 내용은 전체인 CSV 가 나가지 않게)
    const pickOrg = (v: string | null) => { setOrgId(v); setOrgEvents(null); setOrgErr(""); setLimit(PAGE); };
    const waitingOrg = !!orgId && !orgEvents;

    const load = useCallback(async () => {
        setTotals(null); setError(null); setSideErr("");
        const { from, to } = monthRange(month);
        const rows: CountRow[] = [];
        for (let page = 0; ; page++) {
            const { data, error } = await supabase.from("event_counts_daily").select("event_id, day, kind, n")
                .gte("day", from).lte("day", to).range(page * 1000, page * 1000 + 999);
            if (error) { setError(error.message); return; }   // 일부만 센 숫자는 보이지 않는다
            rows.push(...((data || []) as CountRow[]));
            if (!data || data.length < 1000) break;
        }
        const t = totalsByEvent(rows);
        setTotals(t);
        const ids = t.map(x => x.event_id);
        const map = new Map<string, EventInfo>();
        for (let i = 0; i < ids.length; i += 200) {
            const { data, error } = await supabase.from("events").select("id, title, venue, event_date_start, event_date_end").in("id", ids.slice(i, i + 200));
            if (error) setSideErr(`행사 이름을 읽지 못했습니다: ${error.message}`);
            for (const e of (data || []) as EventInfo[]) map.set(e.id, e);
        }
        setInfo(map);
    }, [month]);

    useEffect(() => { load(); }, [load]);

    const shown = useMemo(() => waitingOrg ? [] : (totals || []).filter(t => !orgEvents || orgEvents.has(t.event_id)), [totals, orgEvents, waitingOrg]);
    const sum = useMemo(() => shown.reduce((a, t) => ({ view: a.view + t.view, clicks: a.clicks + t.clicks }), { view: 0, clicks: 0 }), [shown]);
    const orgName = orgs.find(o => o.id === orgId)?.name;

    const download = () => {
        const header = ["행사", "장소", "기간", "노출(상세 조회)", "원본 안내 열기", "캘린더 추가", "공유", "클릭 합계", "피카 상세 주소"];
        const rows = shown.map(t => {
            const e = info.get(t.event_id);
            return [e?.title ?? t.event_id, e?.venue ?? "", [e?.event_date_start, e?.event_date_end].filter(Boolean).join("~"),
                t.view, t.outbound, t.calendar, t.share, t.clicks, `https://picka.news/events/${t.event_id}`];
        });
        const blob = new Blob([toCsv(header, rows)], { type: "text/csv;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `pica_노출클릭_${month}${orgName ? `_${orgName}` : ""}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    };

    return (
        <div>
            <PageHead title="노출·클릭" desc="행사마다 상세 화면을 몇 번 봤고 무엇을 눌렀는지 달별로 봅니다."
                right={<><LinkPill href="/admin/status#users">이용자 숫자</LinkPill><LinkPill href={VERCEL_ANALYTICS} external>사이트 방문자(Vercel)</LinkPill></>}
                help={<div className="grid gap-1.5">
                    <p>«노출»은 행사 상세를 연 횟수, «클릭»은 원본 안내 열기·캘린더 추가·공유를 더한 수입니다. 날짜별 숫자만 세고 사람은 구분하지 않습니다(근사치, 관리자 접속 제외).</p>
                    <p>CSV는 표에 보이는 줄 수와 상관없이 고른 달·단체의 행사를 모두 담습니다. 사이트 전체 방문자는 Vercel에서 봅니다.</p>
                </div>} />
            <FilterBar right={<Button size="xs" variant="default" onClick={download} disabled={!shown.length}>CSV 내려받기</Button>}>
                <SelectPill label="달" value={month} onChange={v => { setMonth(v); setLimit(PAGE); }} options={recentMonths(12).map(m => ({ value: m, label: `${m.slice(0, 4)}년 ${+m.slice(5)}월` }))} />
                <Select aria-label="단체" placeholder="단체 전체" radius="xl" searchable clearable value={orgId} onChange={pickOrg}
                    data={orgs.map(o => ({ value: o.id, label: `${o.name} (${o.kind})` }))} w={260} nothingFoundMessage="없음" />
            </FilterBar>
            {month === COUNT_RULE_CHANGED.slice(0, 7) && <InfoNote>{md(COUNT_RULE_CHANGED)}부터 국내·사람 접속만 셉니다. 그 전 숫자에는 해외·자동 접속이 섞여 있습니다.</InfoNote>}
            {sideErr && !error && <ErrorNote>{sideErr}</ErrorNote>}
            {orgErr && !error && <ErrorNote>{orgErr}</ErrorNote>}
            {error ? <ErrorNote>숫자를 읽지 못했습니다: {error}</ErrorNote>
                : totals === null || (waitingOrg && !orgErr) ? <Loading />
                    : waitingOrg ? null
                        : shown.length === 0 ? <Empty>이 달에 센 숫자가 없습니다.</Empty> : (
                            <>
                                <div className="mt-3"><StatBand items={[{ label: "행사", value: `${shown.length.toLocaleString("ko-KR")}건` }, { label: "노출", value: sum.view }, { label: "클릭", value: sum.clicks }]} /></div>
                                <ResultLine total={shown.length} shown={Math.min(limit, shown.length)} right="노출이 많은 순서" />
                                <Table caption={`${month} 행사별 노출·클릭`} minWidth={640} head={[{ label: "행사" }, { label: "노출", num: true }, { label: "원본 안내 열기", num: true }, { label: "캘린더 추가", num: true }, { label: "공유", num: true }, { label: "클릭 합계", num: true }]}>
                                    {shown.slice(0, limit).map(t => {
                                        const e = info.get(t.event_id);
                                        return (
                                            <tr key={t.event_id}>
                                                <td><Link href={`/events/${t.event_id}`} className="font-semibold text-accent no-underline hover:underline">{e?.title ?? t.event_id}</Link>{e?.venue && <span className="block text-[12px] text-ink-soft">{e.venue}</span>}</td>
                                                {[t.view, t.outbound, t.calendar, t.share].map((n, i) => <td key={i} className="pica-num text-right">{n.toLocaleString("ko-KR")}</td>)}
                                                <td className="pica-num text-right font-bold">{t.clicks.toLocaleString("ko-KR")}</td>
                                            </tr>
                                        );
                                    })}
                                </Table>
                                <MoreButton left={shown.length - limit} onClick={() => setLimit(n => n + PAGE)} />
                            </>
                        )}
        </div>
    );
}
