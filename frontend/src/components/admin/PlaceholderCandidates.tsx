"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { Card, Empty, ErrorNote, Loading, Pill, ResultLine, useNotice } from "@/components/admin/ui";

type Row = { sha256: string; n: number; sample_url: string | null; marked: boolean };

/**
 * «안내 그림 후보» (specs/014 US2): 같은 그림(지문)을 4건 이상 쓰는 공개 행사(p_min 4).
 * 포스터 자리에 올라온 «공연 이미지 준비 중»·기관 로고 같은 그림을 찾아 표시하면, 그 그림을 쓰는 행사는 글자 포스터로 보인다.
 * 실제 포스터를 시리즈로 같이 쓰는 경우(예: 강좌 시리즈)도 있으니 그림을 보고 판단한다.
 * onCount: 아직 표시하지 않은 수(메뉴 숫자와 같은 기준)를 화면 탭에 알린다.
 */
export function PlaceholderCandidates({ onCount }: { onCount?: (n: number) => void }) {
    const [rows, setRows] = useState<Row[] | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const notice = useNotice();

    const load = useCallback(async () => {
        const { data, error } = await supabase.rpc("poster_dup_candidates", { p_min: 4 });
        if (error) { setError(error.message); return; }
        setError(null); setRows((data || []) as Row[]);
    }, []);
    useEffect(() => { (async () => { await load(); })(); }, [load]);
    useEffect(() => { if (rows) onCount?.(rows.filter(r => !r.marked).length); }, [rows]);   // eslint-disable-line react-hooks/exhaustive-deps

    const toggle = async (r: Row) => {
        setBusy(r.sha256);
        const { error } = r.marked
            ? await supabase.from("placeholder_images").delete().eq("sha256", r.sha256)
            : await supabase.from("placeholder_images").insert({ sha256: r.sha256, note: "관리자 대시보드에서 표시" });
        setBusy(null);
        if (error) { notice.bad(`${r.marked ? "표시를 풀지" : "표시하지"} 못했습니다: ${error.message}`); return; }
        load();
    };
    const marked = (rows || []).filter(r => r.marked).length;

    return (
        <section id="placeholder-images" aria-label="안내 그림 후보">
            <p className="mt-3 px-1 text-[13px] leading-relaxed text-ink-soft">공개 행사 4건 이상이 같이 쓰는 그림입니다. 포스터가 아니면 «안내 그림으로 표시»를 누르세요 — 그 행사들은 글자 포스터로 보입니다.</p>
            {error && <ErrorNote>안내 그림 후보를 불러오지 못했습니다: {error}</ErrorNote>}
            {!rows ? !error && <Loading /> : rows.length === 0 ? <Empty>후보가 없습니다.</Empty> : <>
                <ResultLine total={rows.length} unit="장" right={marked > 0 && `표시됨 ${marked}장`} />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                    {rows.map(r => (
                        <Card key={r.sha256} className="flex flex-col gap-2 !p-2.5">
                            <div title={`그림 지문 ${r.sha256.slice(0, 12)}`} className="aspect-[4/5] w-full overflow-hidden rounded-[8px] bg-soft">
                                {r.sample_url
                                    // eslint-disable-next-line @next/next/no-img-element -- 공식 출처의 그림 주소를 그대로 보여 준다(관리자만 보는 화면)
                                    ? <img src={r.sample_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                                    : <span className="flex h-full items-center justify-center text-[12.5px] text-ink-soft">그림 없음</span>}
                            </div>
                            <div className="flex min-h-[22px] flex-wrap items-center justify-between gap-1.5 text-[13px] font-bold text-ink">
                                <span>행사 <span className="pica-num">{r.n}</span>건</span>
                                {r.marked && <Pill tone="ok">표시됨</Pill>}
                            </div>
                            <Button size="xs" px={4} variant={r.marked ? "default" : "filled"} loading={busy === r.sha256} onClick={() => toggle(r)}>
                                {r.marked ? "표시 풀기" : "안내 그림으로 표시"}
                            </Button>
                        </Card>
                    ))}
                </div>
            </>}
        </section>
    );
}
