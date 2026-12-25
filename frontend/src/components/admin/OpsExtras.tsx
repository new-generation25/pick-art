"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Card, Empty, ErrorNote, Fold, LinkPill, Loading, SectionHead, StatBand, Table } from "@/components/admin/ui";
import { dayTime } from "@/lib/adminTime";
import { supabase } from "@/lib/supabase";

// «현황»에 더한 것 (specs/019 A6): 회차 요약(자동화가 한 일), 휴대폰 알림·회원 숫자.
// 회차 요약은 수집기가 정기 실행 끝에 남긴다(ops_snapshots.routine_steps, collector/ops_log.py record_steps).
// 알림·회원은 관리자만 부를 수 있는 집계 함수가 숫자만 돌려준다(누구인지는 돌려주지 않는다).

type Step = { name: string; text: string };
type Run = { run_at: string; head?: string; steps: Step[] };

// 수집기 요약 줄 앞의 표시(✅ ⚠️ ❌)는 겹쳐 붙어 있어 하나만 남긴다
const clean = (t: string) => t.replace(/^((✅|⚠️|❌)\s*)+/u, m => m.trim().split(/\s+/)[0] + " ").trim();
const headOf = (r: Run) => r.head ? clean(r.head).replace(/^(✅|⚠️|❌)\s*/u, "") : "";

function Steps({ steps }: { steps: Step[] }) {
    return (
        <dl className="m-0 grid gap-x-3 text-[13.5px] leading-relaxed text-ink sm:grid-cols-[132px_minmax(0,1fr)] sm:gap-y-1">
            {steps.map((s, k) => (
                <div key={k} className="mb-1.5 sm:contents">
                    <dt className="font-bold">{s.name || "기타"}</dt>
                    <dd className="m-0 min-w-0 [overflow-wrap:anywhere]">{clean(s.text)}</dd>
                </div>
            ))}
        </dl>
    );
}

export function RoutineSteps() {
    const [runs, setRuns] = useState<Run[] | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const { data, error: err } = await supabase.from("ops_snapshots").select("data").eq("name", "routine_steps").maybeSingle();
            if (cancelled) return;
            if (err) { setError(err.message); setRuns([]); return; }
            const rows = (data?.data as { rows?: Run[] } | undefined)?.rows;
            setRuns(Array.isArray(rows) ? rows : []);
        })();
        return () => { cancelled = true; };
    }, []);

    const [last, ...past] = runs || [];
    return (
        <>
            <SectionHead id="routine-steps" title="회차 요약" sub="정기 실행(매일 10:00·16:00)이 끝날 때 단계마다 한 줄씩" />
            {error && <ErrorNote>회차 요약을 읽지 못했습니다: {error}</ErrorNote>}
            {!runs && <Loading />}
            {runs && !last && !error && <Empty>아직 남긴 회차가 없습니다. 다음 정기 실행부터 쌓입니다.</Empty>}
            {last && (
                <Card>
                    <h3 className="mb-2 text-[14px] font-bold text-ink">{dayTime(last.run_at)} 회차{last.head && <span className="ml-2 text-[13px] font-normal text-ink-soft">{headOf(last)}</span>}</h3>
                    <Steps steps={last.steps} />
                    {past.length > 0 && (
                        <Fold title="지난 회차" n={`${past.length}회`} className="mt-3">
                            {past.map(r => (
                                <Fold key={r.run_at} className="border-t border-line py-1" lazy
                                    title={<><span className="text-ink">{dayTime(r.run_at)} 회차</span>{r.head && <span className="ml-2 font-normal">{headOf(r)}</span>}</>}>
                                    <Steps steps={r.steps} />
                                </Fold>
                            ))}
                        </Fold>
                    )}
                </Card>
            )}
        </>
    );
}

type PushStats = { devices: number; users: number; failing: number; sent: { day: string; kind: string; n: number }[] };
type MemberStats = { members: number; admins: number; new_7d: number; new_30d: number; with_region: number; favorites: number; favorite_users: number; venue_follows: number; venue_follow_users: number };
const KIND_LABEL: Record<string, string> = { favorite_eve: "찜한 행사 전날", favorite_ending: "찜한 전시 끝나기 7일 전", show_after: "찜한 공연 다음 날", weekend: "주말 행사 요약", venue_new: "찜한 장소 새 행사" };

/** 휴대폰 알림과 찜·내 지역. 회원 수는 «회원» 묶음(MemberActivityPanel)에 있어 여기서는 뺐다. beside 는 넓은 화면에서 알림 오른쪽에 놓을 것 */
export function PushMemberStats({ beside }: { beside?: ReactNode }) {
    const [push, setPush] = useState<PushStats | null>(null);
    const [members, setMembers] = useState<MemberStats | null>(null);
    const [error, setError] = useState({ push: "", members: "" });
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const [p, m] = await Promise.all([supabase.rpc("admin_push_stats"), supabase.rpc("admin_member_stats")]);
            if (cancelled) return;
            const why = (r: typeof p) => r.error?.message || (r.data ? "" : "받은 숫자가 비어 있습니다");
            setError({ push: why(p), members: why(m) });
            setPush((p.data as PushStats) || null); setMembers((m.data as MemberStats) || null);
        })();
        return () => { cancelled = true; };
    }, []);

    const [nowMs] = useState(() => Date.now());   // 그리는 동안 시각이 바뀌지 않게 한 번만 읽는다
    const since = (days: number) => new Date(nowMs + 9 * 3600 * 1000 - days * 86400000).toISOString().slice(0, 10);
    const sentIn = (kind: string, days: number) => (push?.sent || []).filter(s => s.kind === kind && s.day >= since(days)).reduce((n, s) => n + s.n, 0);

    return (
        <>
            <div className="grid gap-x-2.5 md:grid-cols-2">
                <div className="min-w-0">
                    <SectionHead id="push-stats" title="휴대폰 알림" sub="누구에게 보냈는지는 나오지 않습니다" />
                    {error.push && <ErrorNote>알림 숫자를 읽지 못했습니다: {error.push}</ErrorNote>}
                    {!push && !error.push && <Loading />}
                    {push && <>
                        <StatBand items={[
                            { label: "알림 켠 기기", value: push.devices },
                            { label: "알림 켠 회원", value: push.users },
                            { label: "보내기 실패 중", value: push.failing, sub: "기기 · 10번 실패하면 구독을 지움", tone: push.failing ? "warn" : undefined },
                        ]} />
                        <div className="mt-2.5">
                            <Table caption="최근 보낸 알림 수" head={[{ label: "보낸 알림(통)" }, { label: "최근 7일", num: true }, { label: "20일", num: true }]}>
                                {Object.keys(KIND_LABEL).map(k => (
                                    <tr key={k}><td>{KIND_LABEL[k]}</td><td className="pica-num text-right">{sentIn(k, 7).toLocaleString("ko-KR")}</td><td className="pica-num text-right">{sentIn(k, 20).toLocaleString("ko-KR")}</td></tr>
                                ))}
                            </Table>
                        </div>
                    </>}
                </div>
                {beside && <div className="min-w-0">{beside}</div>}
            </div>
            <SectionHead id="member-stats" title="찜·내 지역" sub="운영자 포함" right={<LinkPill href="/admin/members">회원 목록</LinkPill>} />
            {error.members && <ErrorNote>회원 숫자를 읽지 못했습니다: {error.members}</ErrorNote>}
            {members && (
                <StatBand items={[
                    { label: "최근 7일 가입", value: members.new_7d, sub: `30일 ${members.new_30d}명` },
                    { label: "내 지역 정함", value: members.with_region, sub: `가입 ${members.members}명 중(운영자 ${members.admins}명)` },
                    { label: "찜한 행사", value: members.favorites, sub: `회원 ${members.favorite_users}명` },
                    { label: "찜한 장소", value: members.venue_follows, sub: `회원 ${members.venue_follow_users}명` },
                ]} />
            )}
        </>
    );
}
