"use client";

// 출처·단체 › 부산·경남 외 (2026-12-23 운영자 «출처,단체 메뉴에서 '부산경남 외' 라는 것을 만들고 지금까지 취합한 타지역 정보 보이도록 정리해서 넣어»).
// 다른 지역 단체·예술인·공간의 이름과 계정을 지역 확장 때 쓰려고 모아 둔 표(expansion_sources)를 보기만 한다.
// 수집·연락 대상이 아니다(docs/INSTA_ENGAGE.md, 운영자 2026-12-17). 묶는 규칙은 lib/expansion.ts.

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { EXPANSION_COLS, FIELDS, fieldOf, KINDS, kindOf, regionCounts, regionOf, splitEvidence, type ExpansionRow } from "@/lib/expansion";

const SHOW = 60;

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

    // 지역 칩의 숫자는 찾기·종류·분야로 거른 뒤의 수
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

    const sel = "h-9 max-w-full rounded-full border-0 bg-card px-3 text-[13.5px] font-semibold text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]";
    const chip = (key: string, label: string, n: number) => (
        <button key={key || "all"} type="button" aria-pressed={region === key} onClick={() => { setRegion(key); setShown(SHOW); }}
            className={`h-9 shrink-0 rounded-full px-3.5 text-[13.5px] font-semibold ${region === key ? "bg-accent text-on-accent" : "bg-card text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]"}`}>
            {label} <span className="pica-num">{loading ? "…" : n}</span>
        </button>
    );

    return (
        <div className="pt-4">
            <h1 className="pica-display text-[25px] leading-tight text-ink">부산·경남 외</h1>
            <p className="mt-0.5 text-[13px] text-ink-soft">다른 지역에서 활동하는 단체·예술인·공간입니다. 피카 지역을 넓힐 때 쓰려고 이름과 계정만 모아 둡니다. 지금은 소식을 수집하거나 연락하지 않습니다.</p>

            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="지역">
                {chip("", "전체", base.length)}
                {regions.map(r => chip(r.region, r.region, r.n))}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <label className="flex h-9 min-w-0 flex-1 basis-[220px] items-center gap-2 rounded-full bg-card px-3 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
                    <Search size={15} className="shrink-0 text-ink-soft" aria-hidden />
                    <input className="min-w-0 flex-1 bg-transparent text-[14px] text-ink !outline-none" placeholder="이름·계정·근거로 찾기" value={typed}
                        onChange={e => { setTyped(e.currentTarget.value); setShown(SHOW); }} aria-label="부산·경남 외 찾기" />
                </label>
                <select className={sel} value={kind} onChange={e => { setKind(e.currentTarget.value); setShown(SHOW); }} aria-label="종류">
                    <option value="">종류 전체</option>{KINDS.map(k => <option key={k} value={k}>{k}</option>)}
                </select>
                <select className={sel} value={field} onChange={e => { setField(e.currentTarget.value); setShown(SHOW); }} aria-label="분야">
                    <option value="">분야 전체</option>{FIELDS.map(f => <option key={f} value={f}>{f}</option>)}
                </select>
            </div>

            {error && <p className="pica-err mt-3" role="alert">{error}</p>}
            {loading ? <p className="mt-3 px-1 text-[13px] text-ink-soft" role="status">읽는 중…</p> : !error && (
                <>
                    <p className="mt-3 px-1 text-[13px] text-ink-soft" role="status">
                        <b className="pica-num text-ink">{list.length.toLocaleString("ko-KR")}</b>곳{list.length > shown ? ` 중 ${shown}곳 보는 중` : ""} · 최근에 찾은 순
                    </p>
                    {list.length === 0 && <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">조건에 맞는 곳이 없습니다.</p>}
                    {list.length > 0 && (
                        <ul className="mt-2 list-none overflow-hidden rounded-[14px] bg-card p-0 shadow-[0_1px_4px_rgba(30,26,21,.08)]">
                            {list.slice(0, shown).map(r => {
                                const ev = splitEvidence(r.region_evidence);
                                const insta = r.type === "instagram";
                                return (
                                    <li key={r.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-line px-4 py-2.5 last:border-b-0">
                                        <span className="min-w-0 flex-1 basis-[220px]">
                                            <span className="block break-words text-[15px] font-semibold text-ink">{r.name || (insta ? `@${r.value}` : r.value)}</span>
                                            <span className="block break-words text-[12.5px] text-ink-soft">
                                                {regionOf(r)} · {kindOf(r.kind)}{r.field ? ` · ${r.field}` : ""}{insta && r.name ? ` · @${r.value}` : ""}{r.found_at ? ` · ${r.found_at.slice(5, 10).replace("-", "/")} 찾음` : ""}
                                            </span>
                                            {ev.text && <span className="mt-0.5 block break-words text-[13px] text-ink">{ev.text}</span>}
                                            {r.note && <span className="block break-words text-[12.5px] text-ink-soft">{r.note}</span>}
                                        </span>
                                        <span className="flex shrink-0 items-center gap-1">
                                            {ev.link && ev.link !== r.url && <a href={ev.link} target="_blank" rel="noreferrer" className="flex h-8 items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-accent no-underline">근거 <ExternalLink size={12} aria-hidden /></a>}
                                            {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="flex h-8 items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-accent no-underline">{insta ? "인스타" : "보기"} <ExternalLink size={12} aria-hidden /></a>}
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {list.length > shown && (
                        <div className="mt-3 text-center">
                            <button type="button" onClick={() => setShown(n => n + SHOW)} className="h-9 rounded-full border border-line bg-card px-4 text-[13.5px] font-semibold text-ink">더 보기 ({shown}/{list.length})</button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
