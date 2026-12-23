"use client";

// 현황 › 전송량·저장공간 › 저장공간. 전송량(/admin/usage)과 메뉴 칩 하나로 묶여 맨 위 탭으로 오간다.
// 한도 두 칸과 «끝난 행사 정리»만 펼치고 묶음별·월별·표별·큰 파일은 «자세히»로 접는다(2026-12-24 관리자 화면 통일).

import { useState, useEffect } from "react";
import { Button } from "@mantine/core";
import { Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { AdminModal, Card, Empty, ErrorNote, Fold, InfoNote, Loading, PageHead, Pill, SectionHead, StatBand, Table, Tabs } from "@/components/admin/ui";
const VIEWS = [{ key: "usage", label: "전송량", href: "/admin/usage" }, { key: "storage", label: "저장공간", href: "/admin/storage" }];

// Supabase 무료 플랜 한도 (supabase.com/pricing, 2026-11-01 확인). 플랜을 바꾸면 여기만 고친다.
const STORAGE_LIMIT = 1024 ** 3;       // 파일 저장 1 GB
const DB_LIMIT = 500 * 1024 ** 2;      // 데이터베이스 500 MB

interface Usage {
    buckets: { bucket: string; files: number; bytes: number; unused_files: number; unused_bytes: number }[];
    storage_bytes: number;
    db_bytes: number;
    tables: { name: string; bytes: number; rows_estimate: number }[];
    largest: { bucket: string; name: string; bytes: number; used: boolean; created_at: string }[];
    by_month: { month: string; files: number; bytes: number }[];
}

interface EndedReport {
    today: string; cut_1m: string; cut_3m: string;
    ongoing: number; ended_recent: number; ended_hidden: number;
    purge_events: number; purge_raw_posts: number; purge_files: number; purge_bytes: number;
    items: { kind: "event" | "raw_post"; id: string; title: string | null; date_end: string | null }[];
}

function formatBytes(n: number): string {
    if (n < 1024) return `${n} B`;
    if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
    return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** 찬 정도의 색: 90%부터 이상, 70%부터 주의 */
const barTone = (pct: number) => pct >= 90 ? { bar: "bg-bad", text: "text-bad" } : pct >= 70 ? { bar: "bg-warn", text: "text-warn" } : { bar: "bg-accent", text: "text-accent" };

/** 저장 묶음·DB 표의 영어 이름 → 화면 글. 없는 이름은 그대로 보인다 */
const KO: Record<string, string> = {
    posters: "포스터", "event-images": "행사 그림", leaflets: "받은 리플렛", avatars: "회원 그림", "venue-photos": "공간 사진", "venue-survey-photos": "공간 설문 사진",
    raw_posts: "수집 원본", events: "공개 행사", event_counts_daily: "행사별 노출·클릭", ops_snapshots: "운영 숫자 묶음", crawl_logs: "수집 기록", whitelist: "출처",
    venues: "공간", orgs: "단체", event_orgs: "행사·단체 연결", insta_queue: "인스타 대기열", profiles: "회원", venue_surveys: "공간 설문 답", push_sent: "보낸 알림",
};
function Name({ v }: { v: string }) {
    return KO[v] ? <>{KO[v]} <span className="text-[12px] text-ink-soft">{v}</span></> : <>{v}</>;
}

const publicUrl = (bucket: string, name: string) =>
    `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${bucket}/${name}`;

export default function AdminStoragePage() {
    const [usage, setUsage] = useState<Usage | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);

    const [ended, setEnded] = useState<EndedReport | null>(null);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [purging, setPurging] = useState(false);
    const [purgeResult, setPurgeResult] = useState<string | null>(null);
    const [purgeError, setPurgeError] = useState<string | null>(null);   // 삭제 실패·일부 이미지 실패(용량 읽기 실패와 따로 보인다)

    const fetchUsage = async () => {
        setLoading(true);
        setError(null);
        // supabase/migrations/20261101000000_storage_usage.sql, 20261101010000_ended_events_purge.sql 의 함수
        const [u, e] = await Promise.all([supabase.rpc("storage_usage"), supabase.rpc("ended_events_report")]);
        if (u.error || e.error) setError((u.error || e.error)!.message);
        if (u.data) setUsage(u.data as Usage);
        if (e.data) setEnded(e.data as EndedReport);
        setLoading(false);
    };

    // 관리자 확인 후 실행. DB 함수가 관리자 여부를 다시 검사하고, 지울 이미지 목록을 돌려준다.
    const purge = async () => {
        setPurging(true);
        setPurgeResult(null);
        setPurgeError(null);
        const { data, error } = await supabase.rpc("purge_ended_events");
        if (error) {
            setPurgeError(`삭제하지 못했습니다: ${error.message}`);
            setPurging(false);
            setConfirmOpen(false);
            return;
        }
        const files: { bucket: string; name: string; bytes: number }[] = data.files || [];
        const byBucket = new Map<string, string[]>();
        files.forEach(f => byBucket.set(f.bucket, [...(byBucket.get(f.bucket) || []), f.name]));
        let removed = 0;
        const failures: string[] = [];
        for (const [bucket, names] of byBucket) {
            const { data: gone, error: rmError } = await supabase.storage.from(bucket).remove(names);
            if (rmError) failures.push(`${bucket}: ${rmError.message}`);
            removed += gone?.length ?? 0;
        }
        const freed = files.reduce((s, f) => s + f.bytes, 0);
        setPurgeResult(`행사 ${data.events}건 삭제, 원본 ${data.raw_posts}건 정리, 이미지 ${removed}/${files.length}개 삭제 (${formatBytes(freed)})`);
        if (failures.length) setPurgeError(`이미지 삭제 실패: ${failures.join(", ")}`);
        setPurging(false);
        setConfirmOpen(false);
        fetchUsage();
    };

    useEffect(() => {
        (async () => { await fetchUsage(); })();
    }, []);

    const storagePct = usage ? (usage.storage_bytes / STORAGE_LIMIT) * 100 : 0;
    const dbPct = usage ? (usage.db_bytes / DB_LIMIT) * 100 : 0;
    const totalFiles = usage?.buckets.reduce((s, b) => s + b.files, 0) ?? 0;
    const unusedFiles = usage?.buckets.reduce((s, b) => s + b.unused_files, 0) ?? 0;
    const unusedBytes = usage?.buckets.reduce((s, b) => s + b.unused_bytes, 0) ?? 0;

    const meters = [
        { title: "이미지 저장공간", used: usage?.storage_bytes ?? 0, limit: STORAGE_LIMIT, pct: storagePct },
        { title: "데이터베이스", used: usage?.db_bytes ?? 0, limit: DB_LIMIT, pct: dbPct },
    ];

    return (
        <div>
            {/* 제목 앞 그림은 뺐다: 다른 관리자 화면처럼 제목이 본문 왼쪽 선에서 시작한다(운영자 2026-11-28 «너비 맞춰») */}
            <PageHead title="전송량·저장공간" desc="포스터 이미지와 데이터베이스가 무료 플랜 한도를 얼마나 채웠는지 봅니다." />
            <Tabs label="전송량·저장공간 보기" items={VIEWS} value="storage" />

            {error && <ErrorNote>용량을 불러오지 못했습니다: {error}</ErrorNote>}
            {loading && !usage && !error && <Loading />}
            {!loading && !usage && !error && <Empty>아직 용량 자료가 없습니다.</Empty>}

            {/* 한도 대비 사용량 */}
            {usage && (
                <div className="mt-2.5 grid gap-2.5 md:grid-cols-2">
                    {meters.map(m => (
                        <Card key={m.title} label={m.title}>
                            <div className="flex items-baseline justify-between gap-3">
                                <h2 className="text-[14px] font-bold text-ink">{m.title}</h2>
                                <span className={`pica-num text-[24px] font-bold leading-none ${barTone(m.pct).text}`}>{m.pct.toFixed(1)}%</span>
                            </div>
                            <div className="mt-2.5 h-2.5 overflow-hidden rounded-full bg-soft" role="progressbar" aria-label={m.title} aria-valuenow={Math.round(m.pct)} aria-valuemin={0} aria-valuemax={100}>
                                <div className={`h-full rounded-full ${barTone(m.pct).bar}`} style={{ width: `${Math.min(100, Math.max(m.pct, 0.5))}%` }} />
                            </div>
                            <p className="mt-2 text-[13px] text-ink-soft">{formatBytes(m.used)} / {formatBytes(m.limit)}</p>
                        </Card>
                    ))}
                </div>
            )}

            {/* 끝난 행사 정리 */}
            {ended && (
                <>
                    <SectionHead title="끝난 행사 정리" sub={`기준일 ${ended.today}`} />
                    <StatBand items={[
                        { label: "진행 중·예정", value: ended.ongoing, sub: "공개 화면에 보임" },
                        { label: "종료 1개월 이내", value: ended.ended_recent, sub: "«종료» 표시, 이용자가 켜면 보임" },
                        { label: "종료 1~3개월", value: ended.ended_hidden, sub: "공개 화면에서 숨김" },
                        { label: "종료 3개월 초과", value: ended.purge_events + ended.purge_raw_posts, tone: ended.items.length > 0 ? "warn" : undefined, sub: `삭제 후보(행사 ${ended.purge_events} · 원본 ${ended.purge_raw_posts})` },
                    ]} />
                    {purgeError && <ErrorNote className="mt-2.5">{purgeError}</ErrorNote>}
                    {purgeResult && <InfoNote className="mt-2.5">{purgeResult}</InfoNote>}

                    {ended.items.length === 0 ? <Empty>종료 3개월이 지난 행사가 없습니다. 지울 것이 없습니다.</Empty> : (
                        <Card className="mt-2.5" label="지울 행사">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-[14px] font-bold text-ink">{ended.cut_3m} 이전에 끝난 것 {ended.items.length}건 · 이미지 {ended.purge_files}개 · {formatBytes(ended.purge_bytes)}</p>
                                <Button size="xs" color="red" variant="light" leftSection={<Trash2 size={14} aria-hidden />} onClick={() => setConfirmOpen(true)}>완전 삭제</Button>
                            </div>
                            <ul className="mt-2 max-h-[260px] list-none divide-y divide-line overflow-y-auto p-0">
                                {ended.items.map(i => (
                                    <li key={i.kind + i.id} className="flex items-center gap-2.5 py-1.5 text-[13.5px] text-ink">
                                        <span className="shrink-0"><Pill tone={i.kind === "event" ? "ok" : "plain"}>{i.kind === "event" ? "공개 행사" : "수집 원본"}</Pill></span>
                                        <span className="min-w-0 flex-1 truncate">{i.title || "(제목 없음)"}</span>
                                        <span className="shrink-0 text-[12.5px] text-ink-soft">{i.date_end} 종료</span>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    )}
                </>
            )}

            {usage && (
                <Fold title="자세히 — 이미지 묶음별 · 월별 증가 · 데이터베이스 표별 · 큰 파일" className="mt-5">
                    <SectionHead title="묶음별 이미지" sub={`파일 ${totalFiles.toLocaleString()}개 · 평균 ${formatBytes(totalFiles ? Math.round(usage.storage_bytes / totalFiles) : 0)}`} />
                    {usage.buckets.length === 0 ? <Empty>저장된 파일이 없습니다.</Empty> : (
                        <Table caption="묶음별 이미지" minWidth={440} head={[{ label: "묶음" }, { label: "파일 수", num: true }, { label: "용량", num: true }, { label: "쓰이지 않는 파일", num: true }]}>
                            {usage.buckets.map(b => (
                                <tr key={b.bucket}>
                                    <td className="font-bold"><Name v={b.bucket} /></td>
                                    <td className="pica-num text-right">{b.files.toLocaleString()}</td>
                                    <td className="pica-num text-right">{formatBytes(b.bytes)}</td>
                                    <td className="text-right">{b.unused_files > 0 ? <Pill tone="warn">{b.unused_files}개 · {formatBytes(b.unused_bytes)}</Pill> : <span className="text-ink-soft">0</span>}</td>
                                </tr>
                            ))}
                        </Table>
                    )}
                    <p className="mt-2 px-1 text-[12.5px] text-ink-soft">
                        쓰이지 않는 파일: 공개 행사의 포스터에도, 수집 원본의 이미지 목록에도 없는 파일입니다.
                        {unusedFiles > 0 && ` 지금 ${unusedFiles}개, ${formatBytes(unusedBytes)}를 정리할 수 있습니다.`}
                    </p>

                    <div className="grid gap-x-2.5 md:grid-cols-2">
                        <div className="min-w-0">
                            <SectionHead title="월별 이미지 증가" />
                            <Table caption="월별 이미지 증가" head={[{ label: "월" }, { label: "파일", num: true }, { label: "용량", num: true }]}>
                                {usage.by_month.map(m => (
                                    <tr key={m.month}><td className="pica-num">{m.month}</td><td className="pica-num text-right">{m.files.toLocaleString()}</td><td className="pica-num text-right">{formatBytes(m.bytes)}</td></tr>
                                ))}
                            </Table>
                        </div>
                        <div className="min-w-0">
                            <SectionHead title="데이터베이스 표별 용량" sub="큰 것 8개" />
                            <Table caption="데이터베이스 표별 용량" head={[{ label: "표" }, { label: "줄 수(추정)", num: true }, { label: "용량", num: true }]}>
                                {usage.tables.slice(0, 8).map(t => (
                                    <tr key={t.name}><td><Name v={t.name} /></td><td className="pica-num text-right">{t.rows_estimate < 0 ? "-" : t.rows_estimate.toLocaleString()}</td><td className="pica-num text-right">{formatBytes(t.bytes)}</td></tr>
                                ))}
                            </Table>
                        </div>
                    </div>

                    <SectionHead title="가장 큰 파일 10개" />
                    <Table caption="가장 큰 파일 10개" head={[{ label: "파일" }, { label: "용량", num: true }, { label: "상태", num: true }]}>
                        {usage.largest.map(f => (
                            <tr key={f.bucket + f.name}>
                                <td className="[overflow-wrap:anywhere]"><a href={publicUrl(f.bucket, f.name)} target="_blank" rel="noopener noreferrer" className="text-accent">{f.name}</a></td>
                                <td className="pica-num whitespace-nowrap text-right">{formatBytes(f.bytes)}</td>
                                <td className="whitespace-nowrap text-right"><Pill tone={f.used ? "ok" : "warn"}>{f.used ? "사용 중" : "안 쓰임"}</Pill></td>
                            </tr>
                        ))}
                    </Table>
                </Fold>
            )}

            <AdminModal opened={confirmOpen} onClose={() => !purging && setConfirmOpen(false)} title="끝난 행사를 완전히 삭제할까요?" size="md">
                {ended && (
                    <div className="grid gap-2 text-[14px] leading-relaxed text-ink">
                        <p>{ended.cut_3m} 이전에 끝난 행사를 정리합니다. 되돌릴 수 없습니다.</p>
                        <p>· 공개 행사 {ended.purge_events}건을 삭제합니다.</p>
                        <p>· 수집 원본 {ended.purge_raw_posts}건은 제목과 종료일만 남기고 비웁니다. 같은 글을 다시 수집하지 않게 하기 위해서입니다.</p>
                        <p>· 이미지 {ended.purge_files}개를 Storage에서 지워 {formatBytes(ended.purge_bytes)}를 확보합니다.</p>
                        <div className="mt-2 flex justify-end gap-2">
                            <Button size="xs" variant="default" onClick={() => setConfirmOpen(false)} disabled={purging}>취소</Button>
                            <Button size="xs" color="red" onClick={purge} loading={purging}>완전 삭제</Button>
                        </div>
                    </div>
                )}
            </AdminModal>
        </div>
    );
}
