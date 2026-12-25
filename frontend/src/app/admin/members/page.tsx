"use client";

// 현황 › 회원 (specs/019 FR-033, 2026-11-27 운영자 요청). 가입한 회원을 목록으로 본다.
// 보이는 것: 별명, 역할, 가입 방식(구글/카카오 로그인), 가입일, 내 지역, 관심 분야, 휴대폰 알림 설정. 읽기만 한다(고치는 버튼 없음).
// 가입 방식은 로그인 계정 쪽(auth.identities)에만 있어 관리자 전용 함수 admin_member_providers() 로 읽는다(운영자 2026-12-01).
// 보이지 않는 것: 이메일(로그인 계정 쪽에 있어 이 화면이 읽지 않는다), 전화번호, 찜한 행사·장소(본인만 읽는 표).
// profiles 는 관리자만 전체를 읽는다(supabase/migrations/20261101030000_security_rls.sql «Admin read profiles»).
// 탭 넷(운영자 2026-11-29 «회원 안에는 가입자 / 파트너 / 인스타팔로어 / 카톡채널»):
//   가입자 = 아래 목록, 파트너 = 확정된 협약 신청(개인/단체·분야·맺은 날), 인스타 팔로어·카톡 채널 = 숫자와 추이(ops_snapshots).
//   인스타 팔로어·카톡 채널 친구는 목록을 받을 수 없다: 인스타그램은 팔로어 명단을 내주는 길이 없어 예약 작업이 프로필 화면의 숫자만 읽고,
//   카카오는 채널 친구 명단·통계 API 가 없어(collector/tools/kakao_friends.py) 파트너센터 인사이트의 숫자만 옮겨 적는다.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { PeriodPicker, TrendChart, type TrendPoint } from "@/components/admin/TrendCharts";
import { dayAxis, onAxis } from "@/components/admin/InstaTrends";
import { Empty, ErrorNote, FilterBar, Fold, List, Loading, MoreButton, PageHead, Pill, ResultLine, Row, SearchBox, SelectPill, Tabs } from "@/components/admin/ui";
import { dayTime, kstDay, md } from "@/lib/adminTime";
import { todayKST } from "@/lib/utils";
import { APPLICANT_LABEL } from "@/lib/partnerAgreement";

type Member = {
    id: string; nickname: string | null; role: string | null; region: string | null; auto_region: boolean | null;
    interests: string[] | null; created_at: string;
    push_favorites: boolean | null; push_venues: boolean | null; push_weekend: boolean | null;
};
const COLS = "id,nickname,role,region,auto_region,interests,created_at,push_favorites,push_venues,push_weekend";
const PAGE = 50;
const PROVIDER_LABEL: Record<string, string> = { google: "구글", kakao: "카카오" };
/** 로그인 방식 이름 목록 → «구글 로그인», «카카오 로그인», 둘 다면 «구글·카카오 로그인» */
const providerText = (list: string[] | undefined) =>
    list?.length ? `${list.map(p => PROVIDER_LABEL[p] || p).join("·")} 로그인` : "";
type Role = "" | "admin" | "user";

const LINK = "font-semibold text-accent";
type Tab = "signups" | "partners" | "insta" | "kakao";
const TABS: { key: Tab; label: string; desc: ReactNode; help?: ReactNode }[] = [
    {
        key: "signups", label: "가입자", desc: "가입한 회원을 최근 가입한 순서로 봅니다.",
        help: <div className="grid gap-1.5">
            <p>이메일·전화번호와 찜한 행사·장소는 이 화면에 나오지 않습니다.</p>
            <p>별명 옆 «구글»·«카카오»는 가입한 로그인 방식이고, 숫자는 활동 포인트(제보가 실리면 100P)입니다.</p>
            <p>알림 설정은 회원이 고른 값입니다. 실제로 알림을 받는 기기 수는 <Link href="/admin/status#users" className={LINK}>운영 현황 › 이용자</Link>의 «휴대폰 알림»에 있습니다.</p>
        </div>,
    },
    { key: "partners", label: "파트너", desc: <>협약을 확인한 예술가·단체입니다(상시 동의). 신청 확인·반려와 연락처는 <Link href="/admin/partners" className={LINK}>받은 것 › 협약 신청</Link>에 있습니다.</> },
    { key: "insta", label: "인스타 팔로어", desc: "@picka.news 팔로어 수입니다. 예약 작업이 저녁에 인스타그램 프로필 화면에서 읽어 적습니다." },
    { key: "kakao", label: "카톡 채널", desc: "카카오채널 «피카» 친구 수입니다. 예약 작업이 카카오 파트너센터에서 읽어 적고, 그날 숫자는 다음 날 나옵니다." },
];

export default function AdminMembersPage() {
    const [tab, setTab] = useState<Tab>("signups");
    useEffect(() => {
        const sync = () => { const h = window.location.hash.slice(1) as Tab; setTab(TABS.some(t => t.key === h) ? h : "signups"); };
        sync();
        window.addEventListener("hashchange", sync);
        return () => window.removeEventListener("hashchange", sync);
    }, []);
    const go = (t: Tab) => {
        setTab(t);
        try { history.replaceState(null, "", t === "signups" ? window.location.pathname : `#${t}`); } catch { /* 주소만 못 바꿈 */ }
    };
    const cur = TABS.find(t => t.key === tab)!;
    return (
        <div>
            <PageHead title="회원" desc={cur.desc} help={cur.help} />
            <Tabs label="회원 갈래" items={TABS.map(({ key, label }) => ({ key, label }))} value={tab} onChange={go} />
            {tab === "signups" && <Signups />}
            {tab === "partners" && <Partners />}
            {(tab === "insta" || tab === "kakao") && <Followers key={tab} kind={tab} />}
        </div>
    );
}

type Partner = { id: string; org_name: string; applicant_type: string | null; fields: string[] | null; insta_handle: string | null; created_at: string; handled_at: string | null; org_id: string | null; orgs: { partner_since: string | null } | null };

/** 파트너: 확정된 협약 신청. 연락처·대표자 같은 개인 정보는 이 목록에 넣지 않는다(협약 신청 화면에서 본다) */
function Partners() {
    const [rows, setRows] = useState<Partner[] | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let off = false;
        (async () => {
            const { data, error: err } = await supabase.from("partner_agreements").select("id,org_name,applicant_type,fields,insta_handle,created_at,handled_at,org_id,orgs(partner_since)")
                .eq("status", "confirmed").order("handled_at", { ascending: false, nullsFirst: false });
            if (off) return;
            if (err) { setError(`파트너를 읽지 못했습니다: ${err.message}`); return; }
            setRows((data || []) as unknown as Partner[]);
        })();
        return () => { off = true; };
    }, []);
    if (error) return <ErrorNote>{error}</ErrorNote>;
    if (!rows) return <Loading />;
    if (rows.length === 0) return <Empty>확인한 협약이 아직 없습니다.</Empty>;
    return (
        <>
            <ResultLine total={rows.length} unit="곳" />
            <List>
                {rows.map(r => (
                    <Row key={r.id} title={r.org_name}
                        badges={r.applicant_type && <Pill>{APPLICANT_LABEL[r.applicant_type] || r.applicant_type}</Pill>}
                        meta={<>분야 {r.fields?.length ? r.fields.join(" · ") : "적지 않음"}{r.insta_handle ? ` · @${r.insta_handle}` : ""}</>}
                        right={<span className="pica-num text-[12.5px] text-ink-soft">맺은 날 {r.orgs?.partner_since || kstDay(r.handled_at) || "—"} · 신청 {kstDay(r.created_at)}</span>} />
                ))}
            </List>
        </>
    );
}

/** 인스타 팔로어·카톡 채널 친구: 목록은 받을 수 없어 숫자와 추이만 */
function Followers({ kind }: { kind: "insta" | "kakao" }) {
    const [rows, setRows] = useState<{ date: string; v: number | null }[] | null>(null);
    const [at, setAt] = useState("");
    const [error, setError] = useState("");
    const [period, setPeriod] = useState(30);
    useEffect(() => {
        let off = false;
        (async () => {
            const name = kind === "insta" ? "insta_stats" : "app_daily";
            const { data, error: err } = await supabase.from("ops_snapshots").select("data,updated_at").eq("name", name).maybeSingle();
            if (off) return;
            if (err) { setError(`숫자를 읽지 못했습니다: ${err.message}`); return; }
            const list = (((data?.data as { rows?: Record<string, unknown>[] } | null)?.rows) || []).filter(r => typeof r.date === "string").sort((a, b) => String(a.date).localeCompare(String(b.date)));
            const key = kind === "insta" ? "followers" : "kakao_friends";
            setRows(list.map(r => ({ date: String(r.date), v: typeof r[key] === "number" ? (r[key] as number) : null })));
            setAt((data?.updated_at as string) || "");
        })();
        return () => { off = true; };
    }, [kind]);
    if (error) return <ErrorNote>{error}</ErrorNote>;
    if (!rows) return <Loading />;
    const last = [...rows].reverse().find(p => p.v != null);
    const points: TrendPoint[] = onAxis(dayAxis(todayKST(), period), rows, r => r.v);
    return (
        <>
            {last?.v == null ? <Empty>아직 읽어 온 숫자가 없습니다.</Empty> : <>
                <ResultLine total={last.v} unit="명" right={<PeriodPicker value={period} onChange={setPeriod} />} />
                <div className="max-w-2xl"><TrendChart basis="level" title={kind === "insta" ? "팔로어" : "카카오채널 친구"} unit="명" points={points}
                    sub={`마지막 숫자 ${md(last.date)}${at ? ` · 수집기가 ${dayTime(at)}에 올린 값` : ""}`} /></div>
            </>}
            <Fold title="목록은 볼 수 없는 이유" className="mt-3">
                <p className="max-w-3xl text-[13px] leading-relaxed text-ink-soft">
                    {kind === "insta"
                        ? "인스타그램은 팔로어 명단을 다른 프로그램에 내주지 않아 숫자만 읽습니다. 누가 팔로우했는지는 인스타그램 앱의 팔로워 화면에서 보세요."
                        : "카카오는 채널 친구 명단·통계를 다른 프로그램에 내주지 않아 숫자만 옮겨 적습니다. 친구 명단은 카카오 파트너센터에서도 보이지 않습니다(친구 수·추가 수만)."}
                </p>
            </Fold>
        </>
    );
}

function Signups() {
    const [typed, setTyped] = useState("");
    const [q, setQ] = useState("");
    const [role, setRole] = useState<Role>("");
    const [rows, setRows] = useState<Member[]>([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [sideErr, setSideErr] = useState("");   // 포인트·가입 방식을 못 읽음(목록은 그대로 보인다)
    // 활동 포인트 (specs/021): 회원 id → 합계. 포인트가 있는 회원만 들어 있다
    const [points, setPoints] = useState<Record<string, number>>({});
    // 가입 방식: 회원 id → 로그인 방식 이름 목록(처음 연결한 순서)
    const [providers, setProviders] = useState<Record<string, string[]>>({});

    useEffect(() => {
        supabase.rpc("admin_member_points").then(({ data, error: err }) => {
            if (err) setSideErr(err.message);
            const map: Record<string, number> = {};
            for (const r of (data || []) as { user_id: string; points: number }[]) map[r.user_id] = Number(r.points);
            setPoints(map);
        });
        supabase.rpc("admin_member_providers").then(({ data, error: err }) => {
            if (err) setSideErr(err.message);
            const map: Record<string, string[]> = {};
            for (const r of (data || []) as { user_id: string; providers: string[] }[]) map[r.user_id] = r.providers || [];
            setProviders(map);
        });
    }, []);

    const fetchRows = useCallback(async (from: number) => {
        let qy = supabase.from("profiles").select(COLS, { count: "exact" });
        const text = q.replace(/[,()%*\\]/g, " ").trim();
        if (text) qy = qy.ilike("nickname", `%${text}%`);
        if (role) qy = qy.eq("role", role);
        return qy.order("created_at", { ascending: false }).range(from, from + PAGE - 1);
    }, [q, role]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const { data, count, error: err } = await fetchRows(0);
            if (cancelled) return;
            setError(err ? `회원을 읽지 못했습니다: ${err.message}` : "");
            setRows((data || []) as Member[]); setTotal(count || 0); setLoading(false);
        })();
        return () => { cancelled = true; };
    }, [fetchRows]);

    const more = async () => {
        if (busy) return;
        setBusy(true);
        const { data, error: err } = await fetchRows(rows.length);
        setBusy(false);
        setError(err ? `더 읽지 못했습니다: ${err.message}` : "");
        setRows(prev => [...prev, ...((data || []) as Member[])]);
    };
    // 찾는 말이 그대로면 다시 읽지 않으므로 «불러오는 중»으로 바꾸지 않는다
    const search = () => { if (typed === q) return; setLoading(true); setQ(typed); };

    return (
        <>
            <FilterBar>
                <SearchBox value={typed} onChange={setTyped} placeholder="별명으로 찾기" onSubmit={search} />
                <SelectPill<Role> label="역할" value={role} onChange={v => { setLoading(true); setRole(v); }}
                    options={[{ value: "", label: "역할 전체" }, { value: "user", label: "일반 회원" }, { value: "admin", label: "관리자" }]} />
                <Button size="xs" onClick={search}>찾기</Button>
            </FilterBar>

            {error && <ErrorNote>{error}</ErrorNote>}
            {sideErr && !error && <ErrorNote>포인트·가입 방식을 읽지 못해 비어 보일 수 있습니다: {sideErr}</ErrorNote>}
            {loading ? <Loading /> : rows.length === 0 ? (!error && <Empty>조건에 맞는 회원이 없습니다.</Empty>) : (
                <>
                    <ResultLine total={total} shown={rows.length} unit="명" right={role === "" && !q.trim() ? "운영자 포함" : undefined} />
                    <List>
                        {rows.map(m => {
                            const push = [m.push_favorites && "찜한 행사(전날·전시 7일 전·공연 다음 날)", m.push_venues && "찜한 장소 새 행사", m.push_weekend && "주말 요약"].filter(Boolean) as string[];
                            return (
                                <Row key={m.id} title={m.nickname?.trim() || "별명 없음"}
                                    badges={<>
                                        {m.role === "admin" && <Pill tone="ok">관리자</Pill>}
                                        {providerText(providers[m.id]) && <Pill>{providerText(providers[m.id])}</Pill>}
                                        {points[m.id] ? <span className="pica-num text-[13px] font-bold text-accent">{points[m.id].toLocaleString("ko-KR")}P</span> : null}
                                    </>}
                                    meta={<>가입 {kstDay(m.created_at)} · 내 지역 {m.region || "정하지 않음"}{m.region && m.auto_region ? " (먼저 보기 켬)" : ""}</>}
                                    right={<div className="w-full text-[12.5px] leading-relaxed text-ink-soft sm:w-[320px]">
                                        <p>관심 분야: <span className="text-ink">{m.interests?.length ? m.interests.join(" · ") : "고르지 않음"}</span></p>
                                        <p>휴대폰 알림 설정: <span className="text-ink">{push.length ? push.join(" · ") : "모두 끔"}</span></p>
                                    </div>} />
                            );
                        })}
                    </List>
                    <MoreButton left={total - rows.length} onClick={more} unit="명" />
                </>
            )}
        </>
    );
}
