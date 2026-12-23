"use client";

// 운영 현황 «이용자» 묶음 (2026-12-23 운영자 «피카앱의 운영현황을 볼 수 있는 수치를 대시보드에 추가해»).
// 지금 있는 자료만 쓴다(새로 기록하는 것 없음): 회원·접속은 관리자 전용 DB 함수 admin_member_activity(합계만, 누가 언제 왔는지는 내지 않음),
// 로그인 흐름·들어온 곳은 ops_snapshots.site_visits(Vercel 방문 집계, 30일). 접속은 로그인 토큰 흔적으로 낸 추정값이다.
import { useEffect, useState } from "react";
import { Box, Group, Paper, SimpleGrid, Stack, Text } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import type { SiteVisits } from "./SiteVisitsPanel";
import { dailySeries } from "@/lib/eventCounts";
import { COUNT_RULE_CHANGED } from "@/lib/usageRules";

type Week = { week: string; joined: number; joined_no_agreement: number; active: number; active_from_before: number };
type Activity = {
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
    { label: "Threads", keys: /(^|\.)threads\.(net|com)$/ },
];
const LOGIN_TRIP = /^(accounts\.google\.com|kauth\.kakao\.com)$/;

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
    return (
        <Paper withBorder p="md" radius="md" h="100%">
            <Text size="sm" c="dimmed" fw={600}>{label}</Text>
            <Text fz={30} fw={800} lh={1.2} mt={4} style={{ fontVariantNumeric: "tabular-nums" }}>{value}</Text>
            {sub && <Text size="xs" c="dimmed" mt={4}>{sub}</Text>}
        </Paper>
    );
}

export function MemberActivityPanel({ visits }: { visits?: SiteVisits }) {
    const [a, setA] = useState<Activity | null>(null);
    const [err, setErr] = useState("");
    // 이름표(utm)로 센 창: 공유 버튼(share/link)·DM 짧은 주소(instagram/dm), 30일 (12/23)
    const [tagged, setTagged] = useState<{ share: number; dm: number } | null>(null);
    useEffect(() => {
        const since = new Date(Date.now() - 29 * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
        supabase.from("utm_visits_daily").select("source,medium,n").gte("day", since).in("source", ["share", "instagram"]).limit(1000).then(({ data }) => {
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
            const rows: { day: string; n: number }[] = [];
            for (let p = 0; p < 20; p++) {
                const { data, error } = await supabase.from("event_counts_daily").select("day,n").eq("kind", "view").gte("day", since).range(p * 1000, p * 1000 + 999);
                if (error) break;
                rows.push(...((data || []) as { day: string; n: number }[]));
                if (!data || data.length < 1000) break;
            }
            if (alive) setTrend(dailySeries(rows, since, today));
            // 표가 아직 없으면(마이그레이션 적용 전) 숫자를 보이지 않는다
            const { data, error } = await supabase.from("site_filter_daily").select("kind,n").gte("day", since).limit(200);
            if (!alive || error) return;
            const f = (data || []) as { kind: string; n: number }[];
            setFiltered({ bot: f.filter(r => r.kind === "bot_ua").reduce((t, r) => t + r.n, 0), fast: f.filter(r => r.kind === "left_fast").reduce((t, r) => t + r.n, 0) });
        })();
        return () => { alive = false; };
    }, []);
    useEffect(() => {
        let alive = true;
        supabase.rpc("admin_member_activity").then(({ data, error }) => {
            if (!alive) return;
            if (error) setErr(error.message); else setA(data as Activity);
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
        ? visits.channels.map(c => ({ label: c.key, n: c.visitors })).filter(r => r.n > 0).sort((x, y) => y.n - x.n)
        : [...grouped, { label: "그 밖", n: others }].filter(r => r.n > 0);
    const refMax = Math.max(1, ...refRows.map(r => r.n));
    const weekMax = Math.max(1, ...(a?.weekly || []).map(w => Math.max(w.joined, w.active)));

    return (
        <Box id="members">
            <Text fw={800} fz={18}>이용자</Text>
            <Text size="xs" c="dimmed" mb="sm">회원은 운영자를 뺀 가입 계정. 접속은 로그인 기록(토큰 갱신)으로 추정한 값이라 짧은 방문은 빠지고 열어 둔 창은 잡힐 수 있습니다 · 누가 왔는지는 보이지 않고 합계만 셉니다</Text>
            {err && <Text size="sm" c="red">이용자 수치를 읽지 못했습니다: {err}</Text>}
            {!a && !err && <Text size="sm" c="dimmed">불러오는 중…</Text>}
            {a && (
                <Stack gap="md">
                    <SimpleGrid cols={{ base: 2, md: 4 }} spacing="md">
                        <Tile label="회원" value={a.members.toLocaleString()} sub={`협약 신청 ${a.agreement} · 협약 없음 ${a.no_agreement}${a.incomplete ? ` · 가입 화면 미완료 ${a.incomplete}` : ""}`} />
                        <Tile label="최근 7일 접속" value={a.active7.toLocaleString()} sub={`그중 7일보다 전에 가입한 회원 ${a.active7_before} · 협약 신청 ${a.active7_agreement}`} />
                        <Tile label="가입 뒤 다시 온 회원" value={a.returned.toLocaleString()} sub={`가입한 날 뒤 한 번이라도 · 회원의 ${a.members ? Math.round(a.returned / a.members * 100) : 0}%`} />
                        <Tile label="알림 받는 회원" value={a.push_members.toLocaleString()} sub={`휴대폰 알림 구독 · 찜 ${a.favorites_members}건`} />
                    </SimpleGrid>

                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                        <Paper withBorder p="md" radius="md">
                            <Text size="sm" fw={700}>주별 회원</Text>
                            <Group gap={12} mt={4} mb={8}>
                                <Group gap={4}><Box w={10} h={10} style={{ background: "#4f8f6f", borderRadius: 2 }} /><Text size="xs" c="dimmed">새 가입</Text></Group>
                                <Group gap={4}><Box w={10} h={10} style={{ background: "#d6893a", borderRadius: 2 }} /><Text size="xs" c="dimmed">전부터 있던 회원 중 접속</Text></Group>
                            </Group>
                            <Stack gap={6}>
                                {a.weekly.map(w => (
                                    <Group key={w.week} gap={8} wrap="nowrap" title={`${w.week} 주: 새 가입 ${w.joined}(협약 없음 ${w.joined_no_agreement}) · 접속 ${w.active} · 전부터 있던 회원 ${w.active_from_before}`}>
                                        <Text size="xs" w={42} style={{ flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{w.week.slice(5).replace("-", "/")}</Text>
                                        <Box style={{ flex: 1, minWidth: 0 }}>
                                            <Box h={8} style={{ width: `${w.joined / weekMax * 100}%`, minWidth: w.joined ? 2 : 0, background: "#4f8f6f", borderRadius: 2 }} />
                                            <Box h={8} mt={2} style={{ width: `${w.active_from_before / weekMax * 100}%`, minWidth: w.active_from_before ? 2 : 0, background: "#d6893a", borderRadius: 2 }} />
                                        </Box>
                                        <Text size="xs" w={56} ta="right" style={{ fontVariantNumeric: "tabular-nums" }}>{w.joined} · {w.active_from_before}</Text>
                                    </Group>
                                ))}
                            </Stack>
                            <Text size="xs" c="dimmed" mt={6}>주는 월요일부터. 마지막 주는 오늘까지</Text>
                        </Paper>

                        <Stack gap="md">
                            <Paper withBorder p="md" radius="md">
                                <Text size="sm" fw={700}>로그인 흐름 <Text span size="xs" c="dimmed">(30일 국내 방문자)</Text></Text>
                                <Group gap={6} mt={8} wrap="wrap">
                                    {flow.map(([l, n], i) => (
                                        <Group key={l} gap={6} wrap="nowrap">
                                            {i > 0 && <Text c="dimmed">→</Text>}
                                            <Box><Text size="xs" c="dimmed">{l}</Text><Text fw={800} fz={20} style={{ fontVariantNumeric: "tabular-nums" }}>{n ?? "—"}</Text></Box>
                                        </Group>
                                    ))}
                                </Group>
                            </Paper>
                            <Paper withBorder p="md" radius="md">
                                <Text size="sm" fw={700}>행사 조회 → 원본 안내 누름 <Text span size="xs" c="dimmed">(최근 7일)</Text></Text>
                                <Text fw={800} fz={20} mt={6} style={{ fontVariantNumeric: "tabular-nums" }}>{a.views7} → {a.outbound7}
                                    <Text span size="sm" c="dimmed" fw={600}> ({a.views7 ? Math.round(a.outbound7 / a.views7 * 100) : 0}%)</Text></Text>
                                {trend && trend.length > 0 && (() => {
                                    const max = Math.max(1, ...trend.map(t => t.n));
                                    return (
                                        <Box mt={10}>
                                            <Text size="xs" c="dimmed">행사 조회 추이(30일, 하루 합계) · 세로 선: 기준이 바뀐 날 {COUNT_RULE_CHANGED.slice(5).replace("-", "/")}</Text>
                                            <Group gap={1} align="flex-end" h={56} mt={4} wrap="nowrap">
                                                {trend.map(t => (
                                                    <Box key={t.day} title={`${t.day} 조회 ${t.n}`} style={{
                                                        flex: 1, minWidth: 0, height: `${Math.max(t.n ? 4 : 1, t.n / max * 100)}%`,
                                                        background: t.day >= COUNT_RULE_CHANGED ? "#4f8f6f" : "#b9b1a3", borderRadius: 1,
                                                        boxShadow: t.day === COUNT_RULE_CHANGED ? "-2px 0 0 #d6893a" : undefined,
                                                    }} />
                                                ))}
                                            </Group>
                                            <Text size="xs" c="dimmed" mt={4}>{COUNT_RULE_CHANGED.slice(5).replace("-", "/")}부터(초록) 국내 접속이면서 사람으로 본 접속만 셉니다(화면을 움직이거나 5초 넘게 봄). 그 전(회색)은 해외·자동 접속이 섞인 값이고 다시 거를 수 없습니다</Text>
                                        </Box>
                                    );
                                })()}
                                {filtered && (
                                    <Text size="xs" c="dimmed" mt={6}>자동 접속으로 보고 뺀 수(30일) · 로봇 이름 {filtered.bot.toLocaleString()} · 5초 안에 행동 없이 나감 {filtered.fast.toLocaleString()}
                                        <br />5초 전에 나간 사람도 «5초 안에 행동 없이 나감»에 들어갑니다</Text>
                                )}
                            </Paper>
                            <Paper withBorder p="md" radius="md">
                                <Text size="sm" fw={700} mb={6}>들어온 곳 <Text span size="xs" c="dimmed">(30일 국내 방문자, 로그인 왕복 뺌)</Text></Text>
                                {refRows.length === 0 ? <Text size="xs" c="dimmed">방문 자료가 아직 없습니다</Text> : (
                                    <Stack gap={4}>
                                        {refRows.map(r => (
                                            <Group key={r.label} gap={8} wrap="nowrap">
                                                <Text size="sm" w={76} style={{ flexShrink: 0 }}>{r.label}</Text>
                                                <Box style={{ flex: 1, minWidth: 0 }}><Box h={10} style={{ width: `${r.n / refMax * 100}%`, minWidth: 2, background: "#4f8f6f", borderRadius: 2 }} /></Box>
                                                <Text size="sm" w={40} ta="right" style={{ fontVariantNumeric: "tabular-nums" }}>{r.n}</Text>
                                            </Group>
                                        ))}
                                    </Stack>
                                )}
                                {tagged && <Text size="sm" mt={8}>이름표로 센 창(30일) · 공유 링크 <b>{tagged.share}</b> · 인스타 DM <b>{tagged.dm}</b></Text>}
                                <Text size="xs" c="dimmed" mt={6}>«출처 표시 없음»: 카톡·문자로 받은 링크, 주소 직접 입력처럼 브라우저가 어디서 왔는지 보내지 않은 방문{visits?.summary.abroad_d30 ? ` · 해외 접속 ${visits.summary.abroad_d30.visitors}명은 뺐습니다(메타 링크 검사 등 자동 접속)` : ""}</Text>
                            </Paper>
                        </Stack>
                    </SimpleGrid>
                </Stack>
            )}
        </Box>
    );
}
