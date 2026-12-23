"use client";

// SNS 관리 › 유튜브 (2026-12-23 운영자 «… 그 안에 인스타그램, 쓰레드, 유튜브»). 보기 전용: 예정(준비·예약)과 게시한 것, 게시한 것은 링크.
// 자료: ops_snapshots sns_youtube(lib/snsPlan.ts) — 예약한 세션이 docs/plan/youtube_schedule.json 에 적고 PC 가 올린다
// 2026-12-24 관리자 화면 통일: 인스타그램·쓰레드와 같은 짜임(단계 탭 → 흰 목록의 줄 → 더 보기)
import { useMemo, useState } from "react";
import { Button } from "@mantine/core";
import { ExternalLink } from "lucide-react";
import { md, weekday } from "@/lib/adminTime";
import { readYoutube, type YoutubePost } from "@/lib/snsPlan";
import { Empty, ErrorNote, LinkPill, List, Loading, MoreButton, PageHead, Pill, Row, StageTabs, type Tone } from "@/components/admin/ui";
import { basisLabel, useSnapshot } from "../snapshot";

type Tab = "next" | "posted";
const PAGE = 20;
const TONE: Record<string, Tone> = { 준비: "warn", 예약: "ok" };
const at = (p: YoutubePost) => `${p.date || "9999-99-99"} ${p.time || ""}`;
const dur = (s?: number | null) => (s ? `${Math.floor(s / 60) ? `${Math.floor(s / 60)}분 ` : ""}${s % 60}초` : "");

function VideoRow({ p }: { p: YoutubePost }) {
    return (
        <Row title={p.title || "(제목 없음)"} meta={p.note ? <span className="whitespace-pre-wrap">{p.note}</span> : undefined}
            left={<div className="flex w-full flex-wrap items-baseline gap-x-2 sm:block sm:w-[96px]">
                <b className="pica-num block text-[18px] leading-tight text-ink sm:text-[22px]">{md(p.date) || "날짜 미정"}</b>
                {md(p.date) && <span className="block text-[13px] text-ink-soft">{weekday(p.date)}요일{p.time ? ` ${p.time.slice(0, 5)}` : ""}</span>}
            </div>}
            right={<>
                {p.seconds ? <span className="pica-num text-[13px] text-ink-soft">{dur(p.seconds)}</span> : null}
                <Pill tone={TONE[p.status || ""] || "plain"}>{p.status || "상태 없음"}</Pill>
                {p.status === "게시" && p.url && <Button component="a" href={p.url} target="_blank" rel="noopener noreferrer" variant="default" size="xs" radius="xl" rightSection={<ExternalLink size={12} aria-hidden />}>영상 보기</Button>}
            </>} />
    );
}

export default function AdminSnsYoutubePage() {
    const snap = useSnapshot("sns_youtube");
    const plan = useMemo(() => readYoutube(snap.data), [snap.data]);
    const planned = useMemo(() => plan.posts.filter(p => p.status !== "게시").sort((a, b) => at(a).localeCompare(at(b))), [plan.posts]);
    const posted = useMemo(() => plan.posts.filter(p => p.status === "게시").sort((a, b) => at(b).localeCompare(at(a))), [plan.posts]);
    const [tab, setTab] = useState<Tab>("next");
    const [shown, setShown] = useState(PAGE);
    const TABS: { key: Tab; label: string; n: number; d: string }[] = [
        { key: "next", label: "예정", n: planned.length, d: "준비하거나 예약한 영상입니다. 가까운 날부터." },
        { key: "posted", label: "게시함", n: posted.length, d: "유튜브에 올라간 영상입니다. 최근 날부터." },
    ];
    const cur = TABS.find(x => x.key === tab) || TABS[0];

    return (
        <div>
            <PageHead title="유튜브" desc={<>예정과 게시한 영상을 보기만 합니다. {snap.loading || snap.error ? "" : basisLabel(snap.updatedAt)}</>}
                right={<>
                    {plan.manage && <LinkPill external href={plan.manage}>스튜디오</LinkPill>}
                    {plan.profile && <LinkPill external href={plan.profile}>채널</LinkPill>}
                </>} />
            {snap.error ? <ErrorNote>유튜브 자료를 읽지 못했습니다: {snap.error}</ErrorNote> : <>
                <StageTabs items={TABS} value={cur.key} onChange={setTab} label="단계" loading={snap.loading} />
                <p className="my-3 px-1 text-[13px] text-ink-soft">{cur.d}</p>
                {snap.loading ? <Loading /> : <>
                    {cur.key === "next" && (planned.length ? <List>{planned.map((p, i) => <VideoRow key={`u-${i}`} p={p} />)}</List>
                        : <Empty>준비·예약 중인 영상이 없습니다.</Empty>)}
                    {cur.key === "posted" && (posted.length ? <>
                        <List>{posted.slice(0, shown).map((p, i) => <VideoRow key={`p-${i}`} p={p} />)}</List>
                        <MoreButton left={posted.length - shown} onClick={() => setShown(shown + PAGE)} />
                    </> : <Empty>게시한 영상이 없습니다.</Empty>)}
                </>}
            </>}
        </div>
    );
}
