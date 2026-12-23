"use client";

// 인스타그램(@picka.news) 추이 — «현황 › 운영 현황 › 인스타그램» 탭(compact)과 «현황 › 인스타 활동 › 추이»가 같이 쓴다
// (운영자 2026-12-15 «피카와 인스타그램 운영현황을 분리해서 볼수 있도록 탭 형태로 만들고, 인스타그램도 전체적인 데이터 추이를
//  알수 있도록 그래프로 표시해. 예시) 날짜별 팔로어 증가 추이»).
// compact: 숫자 띠 + 핵심 그래프 4개(팔로워·7일 조회·7일 도달·피드 게시)만 펼치고 나머지 그래프는 접는다(2026-12-24 관리자 화면 통일).
// 날짜 칸은 기간 안 모든 날을 채운다(숫자가 없는 날은 빈칸 — 예전에는 기록이 있는 날만 이어 그려 날짜 간격이 고르지 않았다).
// 게시 수는 업로드 대기열(insta_queue, 2026-12-05~)의 «게시함»을 올라간 날(한국 날짜)로 센다. 대기열 전 기록(posted.json → insta_daily)과
// 같은 날이 겹치면 큰 쪽을 쓴다(12/5 뒤로 posted.json 에 안 적히는 게시가 있어 insta_daily 게시 수가 0으로 남는 날이 있다).

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { TrendChart, type TrendPoint } from "@/components/admin/TrendCharts";
import { ErrorNote, Fold, Loading, SectionHead, StatBand, StatGrid, type Stat as StatItem } from "@/components/admin/ui";
import { dayTime, kstDay, md } from "@/lib/adminTime";

type Stat = { date: string; followers?: number | null; following?: number | null; posts?: number | null; views_7d?: number | null; reached_7d?: number | null; interactions_7d?: number | null; profile_visits_7d?: number | null };
type Daily = { date: string; posts?: number | null; posts_small?: number | null; posts_public?: number | null; stories?: number | null; follows?: number | null; comments?: number | null; dms?: number | null; feedback?: number | null; new_permits?: number | null; thanks_like?: number | null; ask_comments?: number | null };
type Snap = { name: string; data: { rows?: unknown[] }; updated_at: string };
type Posted = { kind: string; posted_at: string | null };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const rowsOf = <T,>(s: Snap | undefined): T[] => (Array.isArray(s?.data?.rows) ? (s!.data.rows as T[]) : []);

/** today 를 끝으로 n일(오래된 날부터) */
export function dayAxis(today: string, n: number): string[] {
    const end = Date.parse(`${today}T00:00:00Z`);
    return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
}

/** 날짜 칸마다 값을 채운다(없는 날은 null) */
export function onAxis<T extends { date: string }>(axis: string[], rows: T[], pick: (r: T) => unknown): TrendPoint[] {
    const by = new Map(rows.filter(r => r?.date).map(r => [r.date, r]));
    return axis.map(day => { const r = by.get(day); return { day, v: r ? num(pick(r)) : null }; });
}

export default function InstaTrends({ today, period, compact = false }: { today: string; period: number; compact?: boolean }) {
    const [snaps, setSnaps] = useState<Record<string, Snap> | null>(null);
    const [posted, setPosted] = useState<Posted[]>([]);
    const [error, setError] = useState("");
    const [queueErr, setQueueErr] = useState("");

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const since = new Date(Date.parse(`${today}T00:00:00+09:00`) - 120 * 86400000).toISOString();
            const [s, q] = await Promise.all([
                supabase.from("ops_snapshots").select("name,data,updated_at").in("name", ["insta_stats", "insta_daily"]),
                supabase.from("insta_queue").select("kind,posted_at").eq("status", "posted").gte("posted_at", since).limit(2000),
            ]);
            if (cancelled) return;
            if (s.error) setError(`인스타 숫자를 읽지 못했습니다: ${s.error.message}`);
            if (q.error) setQueueErr(`업로드 대기열을 읽지 못해 게시 수가 실제보다 적을 수 있습니다: ${q.error.message}`);
            setSnaps(Object.fromEntries(((s.data || []) as Snap[]).map(x => [x.name, x])));
            setPosted(((q.data || []) as Posted[]).filter(r => r.posted_at && Date.parse(r.posted_at) <= Date.now()));   // 예약만 걸린(아직 안 올라간) 줄은 빼기
        })();
        return () => { cancelled = true; };
    }, [today]);

    const v = useMemo(() => {
        if (!snaps) return null;
        const axis = dayAxis(today, period);
        const stats = rowsOf<Stat>(snaps.insta_stats).filter(r => r?.date).sort((a, b) => a.date.localeCompare(b.date));
        const daily = rowsOf<Daily>(snaps.insta_daily).filter(r => r?.date);
        const qCount = (kind: string) => { const m = new Map<string, number>(); for (const r of posted) if (r.kind === kind) { const d = kstDay(r.posted_at!); m.set(d, (m.get(d) || 0) + 1); } return m; };
        const qFeed = qCount("feed"), qStory = qCount("story");
        const dailyBy = new Map(daily.map(d => [d.date, d]));
        const postsOn = (day: string, kind: "feed" | "story") => {
            const d = dailyBy.get(day);
            const fromLog = kind === "story" ? num(d?.stories) : (num(d?.posts) == null ? null : Math.max(0, (d!.posts as number) - (num(d?.stories) || 0)));
            const fromQueue = (kind === "story" ? qStory : qFeed).get(day) ?? null;
            return fromLog == null && fromQueue == null && day > today ? null : Math.max(fromLog || 0, fromQueue || 0);
        };
        const last = stats[stats.length - 1];
        const weekAgo = last ? [...stats].reverse().find(s => s.date <= new Date(Date.parse(`${last.date}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10)) : undefined;
        const inPeriod = stats.filter(s => s.date >= axis[0]);
        const first = inPeriod[0];
        const feed = axis.map(day => ({ day, v: postsOn(day, "feed") }));
        const story = axis.map(day => ({ day, v: postsOn(day, "story") }));
        return { axis, stats, daily, last, weekAgo, first, feed, story };
    }, [snaps, posted, today, period]);

    if (error) return <ErrorNote>{error}</ErrorNote>;
    if (!snaps || !v) return <Loading />;
    const { axis, stats, daily, last, weekAgo, first, feed, story } = v;
    const show = (x: unknown) => (num(x) == null ? "—" : (x as number).toLocaleString("ko-KR"));
    const cmp = (key: keyof Stat) => {
        const a = num(last?.[key]), b = num(weekAgo?.[key]);
        return a == null ? "" : b == null ? "견줄 7일 전 숫자 없음" : `${md(weekAgo!.date)}보다 ${a - b > 0 ? "+" : ""}${(a - b).toLocaleString("ko-KR")}`;
    };
    const grew = num(last?.followers) != null && num(first?.followers) != null ? (last!.followers as number) - (first!.followers as number) : null;
    const sum = (pts: TrendPoint[]) => pts.reduce((t, p) => t + (p.v || 0), 0).toLocaleString("ko-KR");
    const updated = snaps.insta_stats?.updated_at || snaps.insta_daily?.updated_at;
    const basis = `${updated ? `수집기가 ${dayTime(updated)}에 올린 값` : "아직 올라온 숫자가 없습니다"}${last ? ` · 계정 숫자는 ${md(last.date)}까지` : ""}`;
    const READ_NOTE = "계정 숫자(팔로워·조회·도달)는 예약 작업이 저녁에 인스타그램 화면에서 읽어 적습니다. 읽지 못한 날은 비어 있습니다.";

    const numbers: StatItem[] = [
        { label: "팔로워", value: show(last?.followers), sub: cmp("followers") },
        { label: `팔로워 증가(${period}일)`, value: grew == null ? "—" : `${grew > 0 ? "+" : ""}${grew.toLocaleString("ko-KR")}`, sub: first ? `${md(first.date)} ${show(first.followers)}명부터` : "기간 안 숫자 없음" },
        { label: "누적 게시물", value: show(last?.posts), sub: cmp("posts") },
        { label: "최근 7일 조회", value: show(last?.views_7d), sub: cmp("views_7d") },
        { label: "최근 7일 도달", value: show(last?.reached_7d), sub: cmp("reached_7d") },
        { label: "최근 7일 프로필 방문", value: show(last?.profile_visits_7d), sub: cmp("profile_visits_7d") },
    ];

    // 계정 숫자(그날 값)·하루에 한 일(날짜별 막대)
    const level = (title: string, unit: string, pick: (s: Stat) => unknown, sub?: string) =>
        <TrendChart key={title} basis="level" title={title} unit={unit} points={onAxis(axis, stats, pick)} sub={sub} />;
    const bars = (title: string, unit: string, points: TrendPoint[], sub?: string) =>
        <TrendChart key={title} basis="daily" kind="bar" headline="sum" title={title} unit={unit} points={points} sub={sub} />;
    const did = (pick: (d: Daily) => unknown) => onAxis(axis, daily, pick);

    const followers = level("팔로워", "명", s => s.followers, "그날 저녁 프로필 화면의 팔로워 수");
    const views = level("최근 7일 조회", "회", s => s.views_7d, "그날 기준 지난 7일 동안 게시물이 조회된 수");
    const reached = level("최근 7일 도달", "곳", s => s.reached_7d, "그날 기준 지난 7일 동안 게시물을 본 계정 수");
    const accountRest = [
        level("팔로잉", "명", s => s.following),
        level("최근 7일 반응", "회", s => s.interactions_7d, "좋아요·댓글·저장·공유"),
        level("최근 7일 프로필 방문", "회", s => s.profile_visits_7d),
    ];
    const feedChart = bars("피드 게시", "건", feed, "그날 올라간 피드(업로드 대기열 «게시함» · 대기열 전은 게시 기록)");
    const postRest = [
        bars("스토리 게시", "건", story, "그날 올라간 스토리"),
        bars("소규모 행사 게시", "건", did(d => d.posts_small), "작은 무대를 같은 무게로 — 공공 행사 게시와 견줍니다"),
        bars("공공 행사 게시", "건", did(d => d.posts_public)),
    ];
    const activity = [
        bars("받은 반응", "건", did(d => d.feedback), "알림에 온 좋아요·댓글·팔로우"),
        bars("새 허락", "건", did(d => d.new_permits), "그날 새로 받은 게시 허락"),
        bars("팔로우", "곳", did(d => d.follows)),
        bars("허락 DM", "건", did(d => d.dms), "소규모 단체·예술인에게 게시 허락을 물은 DM"),
        bars("댓글", "개", did(d => d.comments)),
        bars("허락 댓글", "개", did(d => d.ask_comments), "게시 허락을 물은 댓글(DM을 막아 둔 계정)"),
        bars("답례 좋아요", "개", did(d => d.thanks_like), "받은 좋아요·댓글에 돌려준 좋아요"),
    ];
    const grid = "grid gap-2.5 md:grid-cols-2";

    if (compact) {
        const rest = [...accountRest, ...postRest, ...activity];
        return (
            <div>
                <p className="mb-2 mt-3 px-1 text-[12.5px] text-ink-soft">{basis}</p>
                <StatBand items={numbers} />
                {queueErr && <ErrorNote>{queueErr}</ErrorNote>}
                <div className={`mt-2.5 ${grid}`}>{followers}{views}{reached}{feedChart}</div>
                <Fold title="그래프 더 보기 — 팔로잉·반응·프로필 방문, 스토리·소규모·공공 게시, 하루 활동" n={`${rest.length}개`} lazy className="mt-3">
                    <p className="mb-2 px-1 text-[12.5px] text-ink-soft">{READ_NOTE}</p>
                    <div className={grid}>{rest}</div>
                </Fold>
            </div>
        );
    }

    return (
        <div>
            <p className="mb-2 mt-3 px-1 text-[12.5px] text-ink-soft">{basis}</p>
            <StatGrid items={numbers} cols="md:grid-cols-3 lg:grid-cols-6" />

            <SectionHead title="계정 추이" sub="«전날 대비»를 누르면 날짜별로 늘거나 준 수" />
            <div className={grid}>{followers}{accountRest[0]}{views}{reached}{accountRest.slice(1)}</div>
            <p className="mt-2 px-1 text-[12.5px] text-ink-soft">{READ_NOTE} 숫자가 며칠째 멈춰 있으면 계정 접속부터 확인해 주세요.</p>

            <SectionHead title="게시" sub={`기간 합계 피드 ${sum(feed)}건 · 스토리 ${sum(story)}건`} />
            {queueErr && <ErrorNote className="mb-2.5">{queueErr}</ErrorNote>}
            <div className={grid}>{feedChart}{postRest}</div>

            <SectionHead title="하루 활동" sub="예약 작업이 그날 한 일 · 회차가 돌지 않은 날은 빈칸" />
            <div className={grid}>{activity}</div>
        </div>
    );
}
