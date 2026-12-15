"use client";

// 인스타그램(@picka.news) 추이 — «운영 현황 › 인스타그램» 탭과 «인스타그램 › 추이·지표»가 같이 쓴다
// (운영자 2026-12-15 «피카와 인스타그램 운영현황을 분리해서 볼수 있도록 탭 형태로 만들고, 인스타그램도 전체적인 데이터 추이를
//  알수 있도록 그래프로 표시해. 예시) 날짜별 팔로어 증가 추이»).
// 날짜 칸은 기간 안 모든 날을 채운다(숫자가 없는 날은 빈칸 — 예전에는 기록이 있는 날만 이어 그려 날짜 간격이 고르지 않았다).
// 게시 수는 업로드 대기열(insta_queue, 2026-12-05~)의 «게시함»을 올라간 날(한국 날짜)로 센다. 대기열 전 기록(posted.json → insta_daily)과
// 같은 날이 겹치면 큰 쪽을 쓴다(12/5 뒤로 posted.json 에 안 적히는 게시가 있어 insta_daily 게시 수가 0으로 남는 날이 있다).

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { TrendChart, type TrendPoint } from "@/components/admin/TrendCharts";

type Stat = { date: string; followers?: number | null; following?: number | null; posts?: number | null; views_7d?: number | null; reached_7d?: number | null; interactions_7d?: number | null; profile_visits_7d?: number | null };
type Daily = { date: string; posts?: number | null; stories?: number | null; follows?: number | null; comments?: number | null; dms?: number | null; feedback?: number | null; new_permits?: number | null; thanks_like?: number | null; ask_comments?: number | null };
type Snap = { name: string; data: { rows?: unknown[] }; updated_at: string };
type Posted = { kind: string; posted_at: string | null };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const rowsOf = <T,>(s: Snap | undefined): T[] => (Array.isArray(s?.data?.rows) ? (s!.data.rows as T[]) : []);
const kstDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
const fmtAt = (iso?: string) => iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" }) : "";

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

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
    return (
        <div className="rounded-[14px] bg-card px-4 py-3 shadow-[0_1px_4px_rgba(30,26,21,.08)]">
            <p className="text-[12.5px] font-semibold text-ink-soft">{label}</p>
            <p className="pica-num mt-0.5 text-[24px] font-bold leading-tight text-ink">{value}</p>
            {sub && <p className="mt-0.5 text-[12px] text-ink-soft">{sub}</p>}
        </div>
    );
}

export default function InstaTrends({ today, period }: { today: string; period: number }) {
    const [snaps, setSnaps] = useState<Record<string, Snap> | null>(null);
    const [posted, setPosted] = useState<Posted[]>([]);
    const [error, setError] = useState("");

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

    if (!snaps || !v) return <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">인스타 숫자를 읽는 중…</p>;
    const { axis, stats, daily, last, weekAgo, first, feed, story } = v;
    const show = (x: unknown) => (num(x) == null ? "—" : (x as number).toLocaleString("ko-KR"));
    const cmp = (key: keyof Stat) => {
        const a = num(last?.[key]), b = num(weekAgo?.[key]);
        return a == null ? "" : b == null ? "견줄 7일 전 숫자 없음" : `${weekAgo!.date.slice(5).replace("-", "/")}보다 ${a - b > 0 ? "+" : ""}${(a - b).toLocaleString("ko-KR")}`;
    };
    const grew = num(last?.followers) != null && num(first?.followers) != null ? (last!.followers as number) - (first!.followers as number) : null;
    const sum = (pts: TrendPoint[]) => pts.reduce((t, p) => t + (p.v || 0), 0);
    const head = "mb-2 mt-7 px-1 text-[15px] font-bold text-ink";
    const updated = snaps.insta_stats?.updated_at || snaps.insta_daily?.updated_at;

    return (
        <div>
            {error && <p className="pica-err mb-3" role="alert">{error}</p>}
            <p className="mb-3 px-1 text-[12.5px] text-ink-soft">
                {updated ? `수집기가 ${fmtAt(updated)}에 올린 값` : "아직 올라온 숫자가 없습니다"}{last ? ` · 계정 숫자는 ${last.date}까지` : ""}
                {" "}· 계정 숫자(팔로워·조회·도달)는 예약 작업이 인스타그램 화면에서 읽어 적은 값이라 읽지 못한 날은 비어 있습니다
            </p>
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-6">
                <Tile label="팔로워" value={show(last?.followers)} sub={cmp("followers")} />
                <Tile label={`최근 ${period}일 늘어난 팔로워`} value={grew == null ? "—" : `${grew > 0 ? "+" : ""}${grew.toLocaleString("ko-KR")}`} sub={first ? `${first.date.slice(5).replace("-", "/")} ${show(first.followers)}명부터` : "기간 안 숫자 없음"} />
                <Tile label="누적 게시물" value={show(last?.posts)} sub={cmp("posts")} />
                <Tile label="최근 7일 조회" value={show(last?.views_7d)} sub={cmp("views_7d")} />
                <Tile label="최근 7일 도달" value={show(last?.reached_7d)} sub={cmp("reached_7d")} />
                <Tile label="최근 7일 프로필 방문" value={show(last?.profile_visits_7d)} sub={cmp("profile_visits_7d")} />
            </div>

            <h2 className={head}>계정 추이 <span className="text-[12.5px] font-medium text-ink-soft">«전날 대비»를 누르면 날짜별로 늘거나 준 수</span></h2>
            <div className="grid gap-2.5 md:grid-cols-2">
                <TrendChart basis="level" title="팔로워" unit="명" points={onAxis(axis, stats, s => s.followers)} sub="그날 저녁 프로필 화면의 팔로워 수" />
                <TrendChart basis="level" title="팔로잉" unit="명" points={onAxis(axis, stats, s => s.following)} />
                <TrendChart basis="level" title="최근 7일 조회" unit="회" points={onAxis(axis, stats, s => s.views_7d)} sub="그날 기준 지난 7일 동안 게시물이 조회된 수" />
                <TrendChart basis="level" title="최근 7일 도달" unit="곳" points={onAxis(axis, stats, s => s.reached_7d)} sub="그날 기준 지난 7일 동안 게시물을 본 계정 수" />
                <TrendChart basis="level" title="최근 7일 반응" unit="회" points={onAxis(axis, stats, s => s.interactions_7d)} sub="좋아요·댓글·저장·공유" />
                <TrendChart basis="level" title="최근 7일 프로필 방문" unit="회" points={onAxis(axis, stats, s => s.profile_visits_7d)} />
            </div>

            <h2 className={head}>게시 <span className="text-[12.5px] font-medium text-ink-soft">기간 합계 피드 {sum(feed).toLocaleString("ko-KR")}건 · 스토리 {sum(story).toLocaleString("ko-KR")}건</span></h2>
            <div className="grid gap-2.5 md:grid-cols-2">
                <TrendChart basis="daily" kind="bar" headline="sum" title="피드 게시" unit="건" points={feed} sub="그날 올라간 피드(업로드 대기열 «게시함» · 대기열 전은 게시 기록)" />
                <TrendChart basis="daily" kind="bar" headline="sum" title="스토리 게시" unit="건" points={story} sub="그날 올라간 스토리" />
            </div>

            <h2 className={head}>하루 활동 <span className="text-[12.5px] font-medium text-ink-soft">예약 작업이 그날 한 일 · 회차가 돌지 않은 날은 빈칸</span></h2>
            <div className="grid gap-2.5 md:grid-cols-2">
                <TrendChart basis="daily" kind="bar" headline="sum" title="받은 반응" unit="건" points={onAxis(axis, daily, d => d.feedback)} sub="알림에 온 좋아요·댓글·팔로우" />
                <TrendChart basis="daily" kind="bar" headline="sum" title="새 허락" unit="건" points={onAxis(axis, daily, d => d.new_permits)} sub="그날 새로 받은 게시 허락" />
                <TrendChart basis="daily" kind="bar" headline="sum" title="팔로우" unit="곳" points={onAxis(axis, daily, d => d.follows)} />
                <TrendChart basis="daily" kind="bar" headline="sum" title="허락 DM" unit="건" points={onAxis(axis, daily, d => d.dms)} sub="소규모 단체·예술인에게 게시 허락을 물은 DM" />
                <TrendChart basis="daily" kind="bar" headline="sum" title="댓글" unit="개" points={onAxis(axis, daily, d => d.comments)} />
                <TrendChart basis="daily" kind="bar" headline="sum" title="답례 좋아요" unit="개" points={onAxis(axis, daily, d => d.thanks_like)} sub="받은 좋아요·댓글에 돌려준 좋아요" />
            </div>
        </div>
    );
}
