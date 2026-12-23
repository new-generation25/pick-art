"use client";

// 운영 현황 «이용자» 묶음 (2026-12-23 운영자 «피카앱의 운영현황을 볼 수 있는 수치를 대시보드에 추가해»).
// 지금 있는 자료만 쓴다(새로 기록하는 것 없음): 회원·접속은 관리자 전용 DB 함수 admin_member_activity(합계만, 누가 언제 왔는지는 내지 않음),
// 로그인 흐름·들어온 곳은 ops_snapshots.site_visits(Vercel 방문 집계, 30일). 접속은 로그인 토큰 흔적으로 낸 추정값이다.
import { useEffect, useState } from "react";
import { BarList, CardTitle, Legend, softInk } from "@/app/admin/status/parts";
import { CHART_GREEN } from "@/components/admin/TrendCharts";
import { Card, ErrorNote, Fold, Loading, SectionHead, StatGrid } from "@/components/admin/ui";
import { md } from "@/lib/adminTime";
import { supabase } from "@/lib/supabase";
import type { SiteVisits } from "./SiteVisitsPanel";
import { dailySeries } from "@/lib/eventCounts";
import { COUNT_RULE_CHANGED } from "@/lib/usageRules";

type Week = { week: string; joined: number; joined_no_agreement: number; active: number; active_from_before: number };
export type Activity = {
    members: number; agreement: number; no_agreement: number; incomplete: number;
    active7: number; active7_agreement: number; active7_before: number; returned: number;
    push_members: number; favorites_members: number; views7: number; outbound7: number; weekly: Week[];
};

// 들어온 곳 묶기: 인스타 = instagram.com + l.instagram.com, 페이스북 = facebook.com·m.·l., 로그인 왕복(accounts.google.com·kauth.kakao.com)은 뺀다
const REF_GROUPS: { label: string; keys: RegExp }[] = [
    { label: "직접", keys: /^\(직접\)$/ },
    { label: "인스타그램", keys: /(^|\.)instagram\.com$/ },
    { label: "구글 검색", keys: /^(www\.)?google\.[a-z.]+$/ },
    { label: "페이스북", keys: /(^|\.)facebook\.com$/ },
    { label: "쓰레드", keys: /(^|\.)threads\.(net|com)$/ },
];
const LOGIN_TRIP = /^(accounts\.google\.com|kauth\.kakao\.com)$/;
// 묶음 이름이 영어로 온 때 보일 말(지금 수집기는 우리말 이름을 올린다)
const CHANNEL: Record<string, string> = { instagram: "인스타그램", direct: "직접", search: "검색", threads: "쓰레드", Threads: "쓰레드", facebook: "페이스북", kakao: "카카오", naver: "네이버", youtube: "유튜브" };

/** visitsRead: 방문 숫자를 읽었는지. 읽지 못했으면 그 카드들을 그리지 않는다(오류는 화면 위에 적힌다) */
export function MemberActivityPanel({ visits, visitsRead = true }: { visits?: SiteVisits; visitsRead?: boolean }) {
    const [a, setA] = useState<Activity | null>(null);
    const [err, setErr] = useState("");
    const [partErr, setPartErr] = useState<string[]>([]);   // 카드 안 숫자 중 읽지 못한 것
    // 이름표(utm)로 센 창: 공유 버튼(share/link)·DM 짧은 주소(instagram/dm), 30일 (12/23)
    const [tagged, setTagged] = useState<{ share: number; dm: number } | null>(null);
    useEffect(() => {
        const since = new Date(Date.now() - 29 * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
        supabase.from("utm_visits_daily").select("source,medium,n").gte("day", since).in("source", ["share", "instagram"]).limit(1000).then(({ data, error }) => {
            if (error) { setPartErr(e => [...e, `이름표로 센 창: ${error.message}`]); return; }
            const rows = (data || []) as { source: string; medium: string; n: number }[];
            setTagged({ share: rows.filter(r => r.source === "share" && r.medium === "link").reduce((t, r) => t + r.n, 0),
                dm: rows.filter(r => r.source === "instagram" && r.medium === "dm").reduce((t, r) => t + r.n, 0) });
        });
    }, []);
    // 행사 조회 추이(30일)와 «자동 접속으로 보고 뺀 수»(2026-12-23 «로봇이 들어오면 감지해서 통계에서 빼자»). 날짜별 숫자만
    const [trend, setTrend] = useState<{ day: string; n: number }[] | null>(null);
    const [filtered, setFiltered] = useState<{ bot: number; fast: number } | null>(null);
    useEffect(() => {
        let alive = true;
        const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
        const since = new Date(Date.now() - 29 * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
        (async () => {
            const fail = (what: string, m: string) => { if (alive) setPartErr(e => [...e, `${what}: ${m}`]); };
            const rows: { day: string; n: number }[] = [];
            let whole = true;
            for (let p = 0; p < 20; p++) {
                const { data, error } = await supabase.from("event_counts_daily").select("day,n").eq("kind", "view").gte("day", since).range(p * 1000, p * 1000 + 999);
                if (error) { whole = false; fail("행사 조회 추이", error.message); break; }
                rows.push(...((data || []) as { day: string; n: number }[]));
                if (!data || data.length < 1000) break;
            }
            if (alive && whole) setTrend(dailySeries(rows, since, today));
            const { data, error } = await supabase.from("site_filter_daily").select("kind,n").gte("day", since).limit(200);
            if (error) { fail("자동 접속으로 뺀 수", error.message); return; }
            if (!alive) return;
            const f = (data || []) as { kind: string; n: number }[];
            setFiltered({ bot: f.filter(r => r.kind === "bot_ua").reduce((t, r) => t + r.n, 0), fast: f.filter(r => r.kind === "left_fast").reduce((t, r) => t + r.n, 0) });
        })();
        return () => { alive = false; };
    }, []);
    useEffect(() => {
        let alive = true;
        supabase.rpc("admin_member_activity").then(({ data, error }) => {
            if (!alive) return;
            if (error || !data) setErr(error?.message || "받은 숫자가 비어 있습니다"); else setA(data as Activity);
        });
        return () => { alive = false; };
    }, []);

    const page = (k: string) => visits?.pages.find(p => p.key === k)?.visitors ?? null;
    const flow = [["로그인 화면", page("/login")], ["로그인 마침", page("/auth/callback")], ["가입 화면", page("/welcome")]] as const;
    const refs = visits?.referrers || [];
    const grouped = REF_GROUPS.map(g => ({ label: g.label, n: refs.filter(r => g.keys.test(r.key)).reduce((t, r) => t + r.visitors, 0) }));
    const others = refs.filter(r => r.key !== "Others" && !LOGIN_TRIP.test(r.key) && !REF_GROUPS.some(g => g.keys.test(r.key))).reduce((t, r) => t + r.visitors, 0);
    // 12/23~ PC 가 국내 접속만으로 묶어 올린 channels 를 먼저 쓴다(인스타 = 인스타 앱 안 브라우저 포함). 없으면 예전처럼 referrer 로 묶는다
    const refRows = visits?.channels?.length
        ? visits.channels.map(c => ({ label: CHANNEL[c.key] || c.key, n: c.visitors })).filter(r => r.n > 0).sort((x, y) => y.n - x.n)
        : [...grouped, { label: "그 밖", n: others }].filter(r => r.n > 0);
    const weekMax = Math.max(1, ...(a?.weekly || []).map(w => Math.max(w.joined, w.active)));

    const trendMax = Math.max(1, ...(trend || []).map(t => t.n));
    const n = (v: number) => v.toLocaleString("ko-KR");

    return (
        <>
            <SectionHead id="members" title="회원" sub="운영자를 뺀 가입 계정 · 접속은 로그인 기록으로 추정한 값" />
            {err && <ErrorNote>이용자 수치를 읽지 못했습니다: {err}</ErrorNote>}
            {partErr.length > 0 && <ErrorNote className="mb-2.5">읽지 못한 것이 있습니다 — {partErr.join(" · ")}</ErrorNote>}
            {!a && !err && <Loading />}
            {a && (
                <StatGrid items={[
                    { label: "회원", value: a.members, sub: `협약 신청 ${a.agreement} · 협약 없음 ${a.no_agreement}${a.incomplete ? ` · 가입 화면 미완료 ${a.incomplete}` : ""}` },
                    { label: "최근 7일 접속", value: a.active7, sub: `그중 7일보다 전에 가입한 회원 ${a.active7_before} · 협약 신청 ${a.active7_agreement}` },
                    { label: "가입 뒤 다시 온 회원", value: a.returned, sub: `가입한 날 뒤 한 번이라도 · 회원의 ${a.members ? Math.round(a.returned / a.members * 100) : 0}%` },
                    { label: "알림 받는 회원", value: a.push_members, sub: `휴대폰 알림 구독 · 찜 ${a.favorites_members}건` },
                ]} />
            )}
            <div className="mt-2.5 grid items-start gap-2.5 md:grid-cols-2">
                <div className="grid min-w-0 gap-2.5">
                    {a && (
                        <Card>
                            <CardTitle sub="월요일부터, 마지막 주는 오늘까지">주별 회원</CardTitle>
                            <Legend items={[{ label: "새 가입", color: CHART_GREEN }, { label: "전부터 있던 회원 중 접속", color: softInk(60) }]} />
                            <ul className="m-0 mt-2.5 grid list-none gap-1.5 p-0">
                                {a.weekly.map(w => (
                                    <li key={w.week} className="flex items-center gap-2 text-[12.5px] text-ink" title={`${md(w.week)} 주: 새 가입 ${w.joined}(협약 없음 ${w.joined_no_agreement}) · 접속 ${w.active} · 전부터 있던 회원 ${w.active_from_before}`}>
                                        <span className="pica-num w-10 shrink-0">{md(w.week)}</span>
                                        <span className="min-w-0 flex-1">
                                            <span className="block h-2 rounded-[2px]" style={{ width: `${w.joined / weekMax * 100}%`, minWidth: w.joined ? 2 : 0, background: CHART_GREEN }} />
                                            <span className="mt-0.5 block h-2 rounded-[2px]" style={{ width: `${w.active_from_before / weekMax * 100}%`, minWidth: w.active_from_before ? 2 : 0, background: softInk(60) }} />
                                        </span>
                                        <span className="pica-num w-14 shrink-0 text-right">{w.joined} · {w.active_from_before}</span>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    )}
                    {visitsRead && <Card>
                        <CardTitle sub="30일 국내 방문자">로그인 흐름</CardTitle>
                        <ol className="m-0 mt-2 flex list-none flex-wrap items-center gap-x-3 gap-y-1 p-0">
                            {flow.map(([l, v], i) => (
                                <li key={l} className="flex items-center gap-3">
                                    {i > 0 && <span className="text-ink-soft" aria-hidden>→</span>}
                                    <span><span className="block text-[12.5px] text-ink-soft">{l}</span><b className="pica-num text-[19px] leading-tight text-ink">{v == null ? "—" : n(v)}</b></span>
                                </li>
                            ))}
                        </ol>
                    </Card>}
                </div>
                <div className="grid min-w-0 gap-2.5">
                    {visitsRead && <Card>
                        <CardTitle sub="30일 국내 방문자, 로그인 왕복 뺌">들어온 곳</CardTitle>
                        {refRows.length === 0 ? <p className="mt-2 text-[13px] text-ink-soft">방문 자료가 아직 없습니다</p> : <BarList rows={refRows} labelWidth={92} />}
                        {tagged && <p className="mt-2.5 text-[13px] text-ink">이름표로 센 창(30일) · 공유 링크 <b>{n(tagged.share)}</b> · 인스타 DM <b>{n(tagged.dm)}</b></p>}
                    </Card>}
                    {(a || trend || filtered) && (
                        <Card>
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                                <CardTitle sub="최근 7일">행사 조회 → 원본 안내 누름</CardTitle>
                                {a && <p className="text-[13px] text-ink-soft"><b className="pica-num text-[19px] text-ink">{n(a.views7)} → {n(a.outbound7)}</b> ({a.views7 ? Math.round(a.outbound7 / a.views7 * 100) : 0}%)</p>}
                            </div>
                            {trend && trend.length > 0 && <>
                                <p className="mt-2 text-[12px] text-ink-soft">행사 조회, 30일 하루 합계 · {md(COUNT_RULE_CHANGED)}부터(초록) 국내에서 사람이 본 것만</p>
                                <div className="mt-1.5 flex h-14 items-end gap-px" role="img" aria-label={`행사 조회 30일 추이, 가장 많은 날 ${n(trendMax)}회`}>
                                    {trend.map(t => (
                                        <span key={t.day} title={`${md(t.day)} 조회 ${t.n}`} className="min-w-0 flex-1 rounded-[1px]" style={{
                                            height: `${Math.max(t.n ? 4 : 1, t.n / trendMax * 100)}%`,
                                            background: t.day >= COUNT_RULE_CHANGED ? CHART_GREEN : softInk(45),
                                            boxShadow: t.day === COUNT_RULE_CHANGED ? "-2px 0 0 var(--pk-ink)" : undefined,   // 세로 선: 기준이 바뀐 날
                                        }} />
                                    ))}
                                </div>
                            </>}
                            {filtered && <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">자동 접속으로 보고 뺀 수(30일) · 로봇 이름 {n(filtered.bot)} · 5초 안에 행동 없이 나감 {n(filtered.fast)}</p>}
                        </Card>
                    )}
                </div>
            </div>
            <Fold title="숫자를 세는 기준">
                <ul className="m-0 max-w-3xl list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-ink-soft">
                    <li>접속은 로그인 기록(토큰 갱신)으로 추정한 값이라 짧은 방문은 빠지고, 열어 둔 창은 잡힐 수 있습니다. 누가 왔는지는 보이지 않고 합계만 셉니다.</li>
                    <li>행사 조회는 {md(COUNT_RULE_CHANGED)}부터(초록) 국내 접속이면서 사람으로 본 접속만 셉니다(화면을 움직이거나 5초 넘게 봄). 그 전(회색)은 해외·자동 접속이 섞인 값이고 다시 거를 수 없습니다. 세로 선이 기준이 바뀐 날입니다.</li>
                    <li>5초 전에 나간 사람도 «5초 안에 행동 없이 나감»에 들어갑니다.</li>
                    <li>들어온 곳의 «출처 표시 없음»은 카톡·문자로 받은 링크, 주소 직접 입력처럼 브라우저가 어디서 왔는지 보내지 않은 방문입니다.{visits?.summary?.abroad_d30 ? ` 해외 접속 ${n(visits.summary.abroad_d30.visitors)}명은 뺐습니다(메타 링크 검사 등 자동 접속).` : ""}</li>
                </ul>
            </Fold>
        </>
    );
}
