"use client";

// 출처·단체 › 부산·경남 외 (2026-12-23 운영자 «출처,단체 메뉴에서 '부산경남 외' 라는 것을 만들고 지금까지 취합한 타지역 정보 보이도록 정리해서 넣어»).
// 다른 지역 단체·예술인·공간의 이름과 계정을 지역 확장 때 쓰려고 모아 둔 표(expansion_sources)를 보기만 한다.
// 수집·연락 대상이 아니다(docs/INSTA_ENGAGE.md, 운영자 2026-12-17). 묶는 규칙은 lib/expansion.ts.

import { useEffect, useMemo, useState } from "react";
import { Button } from "@mantine/core";
import { ExternalLink } from "lucide-react";
import { Chips, Empty, ErrorNote, FilterBar, List, Loading, MoreButton, PageHead, Pill, ResultLine, Row, SearchBox, SelectPill } from "@/components/admin/ui";
import { supabase } from "@/lib/supabase";
import { md } from "@/lib/adminTime";
import { EXPANSION_COLS, FIELDS, fieldOf, KINDS, kindOf, regionCounts, regionOf, splitEvidence, type ExpansionRow } from "@/lib/expansion";

const SHOW = 60;
const REGION_CHIPS = 6;   // 칩으로 바로 고르는 지역 수(많은 순). 나머지는 «그 밖의 지역»에서 고른다

async function readRows(): Promise<ExpansionRow[]> {
    const out: ExpansionRow[] = [];
    for (let from = 0; from < 20000; from += 1000) {
        const { data, error } = await supabase.from("expansion_sources").select(EXPANSION_COLS)
            .order("found_at", { ascending: false }).order("id").range(from, from + 999);
        if (error) throw new Error(error.message);
        out.push(...((data || []) as ExpansionRow[]));
        if (!data || data.length < 1000) break;
    }
    return out;
}

export default function AdminExpansionPage() {
    const [rows, setRows] = useState<ExpansionRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [typed, setTyped] = useState("");
    const [region, setRegion] = useState("");
    const [kind, setKind] = useState("");
    const [field, setField] = useState("");
    const [shown, setShown] = useState(SHOW);

    useEffect(() => {
        let off = false;
        readRows()
            .then(r => { if (!off) setRows(r); })
            .catch(e => { if (!off) setError(`읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}`); })
            .finally(() => { if (!off) setLoading(false); });
        return () => { off = true; };
    }, []);

    // 지역마다 붙는 숫자는 찾기·종류·분야로 거른 뒤의 수
    const base = useMemo(() => {
        const t = typed.trim().toLowerCase().replace(/^@/, "");
        return rows.filter(r => (!t || `${r.name || ""} ${r.value} ${r.region_evidence || ""}`.toLowerCase().includes(t))
            && (!kind || kindOf(r.kind) === kind) && (!field || fieldOf(r.field) === field));
    }, [rows, typed, kind, field]);
    const regions = useMemo(() => {
        const n = new Map(regionCounts(base).map(x => [x.region, x.n]));
        return regionCounts(rows).map(x => ({ region: x.region, n: n.get(x.region) || 0 }));
    }, [rows, base]);
    const list = region ? base.filter(r => regionOf(r) === region) : base;

    const failed = !!error && !rows.length;
    const top = regions.slice(0, REGION_CHIPS), rest = regions.slice(REGION_CHIPS);
    const pickRegion = (r: string) => { setRegion(r); setShown(SHOW); };
    const link = (href: string, label: string) => <Button component="a" href={href} target="_blank" rel="noreferrer" size="xs" variant="subtle" color="gray" rightSection={<ExternalLink size={12} aria-hidden />}>{label}</Button>;

    return (
        <div className="pb-10">
            <PageHead title="부산·경남 외" desc="피카 지역을 넓힐 때 쓰려고 이름과 계정만 모아 둔 다른 지역 단체·예술인·공간입니다. 지금은 소식을 수집하거나 연락하지 않습니다."
                right={<Pill>보기 전용</Pill>} />

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Chips label="지역" className="" value={region} onChange={pickRegion}
                    items={[{ key: "", label: "전체", n: loading || failed ? null : base.length }, ...top.map(r => ({ key: r.region, label: r.region, n: r.n }))]} />
                {rest.length > 0 && <SelectPill label="그 밖의 지역" value={rest.some(r => r.region === region) ? region : ""} onChange={pickRegion}
                    options={[{ value: "", label: "그 밖의 지역" }, ...rest.map(r => ({ value: r.region, label: `${r.region} ${r.n}` }))]} />}
            </div>
            <FilterBar>
                <SearchBox value={typed} onChange={v => { setTyped(v); setShown(SHOW); }} placeholder="이름·계정·근거로 찾기" />
                <SelectPill label="종류" value={kind} onChange={v => { setKind(v); setShown(SHOW); }} options={[{ value: "", label: "종류 전체" }, ...KINDS.map(k => ({ value: k, label: k }))]} />
                <SelectPill label="분야" value={field} onChange={v => { setField(v); setShown(SHOW); }} options={[{ value: "", label: "분야 전체" }, ...FIELDS.map(f => ({ value: f, label: f }))]} />
            </FilterBar>

            {error && <ErrorNote>{error}</ErrorNote>}
            {loading ? <Loading /> : !error && <>
                <ResultLine total={list.length} shown={Math.min(shown, list.length)} unit="곳" right="최근에 찾은 순" />
                {list.length === 0 ? <Empty>조건에 맞는 곳이 없습니다.</Empty> : (
                    <List>
                        {list.slice(0, shown).map(r => {
                            const ev = splitEvidence(r.region_evidence);
                            const insta = r.type === "instagram";
                            return (
                                <Row key={r.id} title={r.name || (insta ? `@${r.value}` : r.value)}
                                    meta={<>
                                        {regionOf(r)} · {kindOf(r.kind)}{r.field ? ` · ${r.field}` : ""}{insta && r.name ? ` · @${r.value}` : ""}{r.found_at ? ` · ${md(r.found_at)} 찾음` : ""}
                                        {ev.text && <span className="block text-ink">{ev.text}</span>}
                                        {r.note && <span className="block">{r.note}</span>}
                                    </>}
                                    badges={<span className="-my-1 ml-auto flex items-center">
                                        {ev.link && ev.link !== r.url && link(ev.link, "근거")}
                                        {r.url && link(r.url, insta ? "인스타" : "보기")}
                                    </span>} />
                            );
                        })}
                    </List>
                )}
                <MoreButton left={list.length - shown} unit="곳" onClick={() => setShown(n => n + SHOW)} />
            </>}
        </div>
    );
}
