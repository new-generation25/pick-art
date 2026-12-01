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

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { TrendChart, type TrendPoint } from "@/components/admin/TrendCharts";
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

const day = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("ko-KR", { year: "numeric", month: "numeric", day: "numeric", timeZone: "Asia/Seoul" });
};

type Tab = "signups" | "partners" | "insta" | "kakao";
const TABS: { key: Tab; label: string }[] = [
    { key: "signups", label: "가입자" }, { key: "partners", label: "파트너" }, { key: "insta", label: "인스타 팔로어" }, { key: "kakao", label: "카톡 채널" },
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
    return (
        <div className="pt-4">
            <h1 className="pica-display text-[25px] leading-tight text-ink">회원</h1>
            <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="회원 갈래">
                {TABS.map(t => (
                    <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => go(t.key)}
                        className={`h-9 shrink-0 rounded-full px-3.5 text-[13.5px] font-semibold ${tab === t.key ? "bg-accent text-on-accent" : "bg-card text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]"}`}>{t.label}</button>
                ))}
            </div>
            {tab === "signups" && <Signups />}
            {tab === "partners" && <Partners />}
            {(tab === "insta" || tab === "kakao") && <Followers kind={tab} />}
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
            setError(err ? `읽지 못했습니다: ${err.message}` : "");
            setRows((data || []) as unknown as Partner[]);
        })();
        return () => { off = true; };
    }, []);
    if (!rows) return <p className="mt-3 px-1 text-[13px] text-ink-soft" role="status">읽는 중…</p>;
    return (
        <>
            <p className="mt-3 text-[13px] text-ink-soft">협약을 확인한 예술가·단체입니다(상시 동의). 신청을 확인·반려하거나 연락처를 보려면 <Link href="/admin/partners" className="font-semibold text-accent">받은 것 › 협약 신청</Link>으로 가세요.</p>
            {error && <p className="pica-err mt-3" role="alert">{error}</p>}
            <p className="mt-3 px-1 text-[13px] text-ink-soft" role="status"><b className="pica-num text-ink">{rows.length}</b>곳</p>
            {rows.length === 0 ? <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">확인한 협약이 아직 없습니다.</p> : (
                <div className="mt-2 overflow-hidden rounded-[14px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.08)]">
                    {rows.map((r, i) => (
                        <div key={r.id} className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 ${i < rows.length - 1 ? "border-b border-line" : ""}`}>
                            <span className="min-w-0 flex-1 basis-[200px]">
                                <span className="text-[15px] font-semibold text-ink">{r.org_name}</span>
                                {r.applicant_type && <span className="ml-2 rounded-md bg-[var(--pk-accent-soft)] px-1.5 py-0.5 text-[11.5px] font-bold text-accent">{APPLICANT_LABEL[r.applicant_type] || r.applicant_type}</span>}
                                <span className="mt-0.5 block text-[12.5px] text-ink-soft">
                                    분야 {r.fields?.length ? r.fields.join(" · ") : "적지 않음"}{r.insta_handle ? ` · @${r.insta_handle}` : ""}
                                </span>
                            </span>
                            <span className="pica-num shrink-0 text-[12.5px] text-ink-soft">
                                맺은 날 {r.orgs?.partner_since || (r.handled_at ? day(r.handled_at) : "—")} · 신청 {day(r.created_at)}
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </>
    );
}

/** 인스타 팔로어·카톡 채널 친구: 목록은 받을 수 없어 숫자와 추이만 */
function Followers({ kind }: { kind: "insta" | "kakao" }) {
    const [pts, setPts] = useState<TrendPoint[] | null>(null);
    const [at, setAt] = useState("");
    useEffect(() => {
        let off = false;
        (async () => {
            const name = kind === "insta" ? "insta_stats" : "app_daily";
            const { data } = await supabase.from("ops_snapshots").select("data,updated_at").eq("name", name).maybeSingle();
            if (off) return;
            const rows = (((data?.data as { rows?: Record<string, unknown>[] } | null)?.rows) || []).filter(r => typeof r.date === "string").sort((a, b) => String(a.date).localeCompare(String(b.date)));
            const key = kind === "insta" ? "followers" : "kakao_friends";
            setPts(rows.map(r => ({ day: String(r.date), v: typeof r[key] === "number" ? (r[key] as number) : null })));
            setAt((data?.updated_at as string) || "");
        })();
        return () => { off = true; };
    }, [kind]);
    const last = [...(pts || [])].reverse().find(p => p.v != null);
    return (
        <>
            <p className="mt-3 text-[13px] text-ink-soft">
                {kind === "insta"
                    ? "@picka.news 팔로어 수입니다. 예약 작업이 저녁에 인스타그램 프로필 화면에서 읽어 적습니다."
                    : "카카오채널 «피카» 친구 수입니다. 예약 작업이 카카오 파트너센터 인사이트에서 읽어 적고, 그날 숫자는 다음 날 나옵니다."}
                {at ? ` 수집기가 ${new Date(at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" })}에 올린 값.` : ""}
            </p>
            <div className="mt-3 rounded-[14px] bg-card px-4 py-3 shadow-[0_1px_4px_rgba(30,26,21,.08)]">
                <p className="text-[12.5px] font-semibold text-ink-soft">{kind === "insta" ? "팔로어" : "채널 친구"}</p>
                <p className="pica-num text-[24px] font-bold leading-tight text-ink">{last?.v != null ? `${last.v.toLocaleString("ko-KR")}명` : "—"}</p>
                {last && <p className="text-[12px] text-ink-soft">{last.day} 숫자</p>}
            </div>
            <div className="mt-2.5">{pts && <TrendChart title={kind === "insta" ? "팔로어" : "카카오채널 친구"} unit="명" points={pts} />}</div>
            <p className="mt-3 rounded-[12px] bg-[var(--pk-accent-soft)] px-3 py-2 text-[13px] text-ink">
                <b>목록은 받을 수 없음</b> — {kind === "insta"
                    ? "인스타그램은 팔로어 명단을 다른 프로그램에 내주지 않아 숫자만 읽습니다. 누가 팔로우했는지는 인스타그램 앱의 팔로워 화면에서 보세요."
                    : "카카오는 채널 친구 명단·통계를 내주는 API 가 없어 숫자만 옮겨 적습니다. 친구 명단은 카카오 파트너센터에서도 보이지 않습니다(친구 수·추가 수만)."}
            </p>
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
    // 활동 포인트 (specs/021): 회원 id → 합계. 포인트가 있는 회원만 들어 있다
    const [points, setPoints] = useState<Record<string, number>>({});
    // 가입 방식: 회원 id → 로그인 방식 이름 목록(처음 연결한 순서)
    const [providers, setProviders] = useState<Record<string, string[]>>({});

    useEffect(() => {
        supabase.rpc("admin_member_points").then(({ data }) => {
            const map: Record<string, number> = {};
            for (const r of (data || []) as { user_id: string; points: number }[]) map[r.user_id] = Number(r.points);
            setPoints(map);
        });
        supabase.rpc("admin_member_providers").then(({ data }) => {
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
            setError(err ? `읽지 못했습니다: ${err.message}` : "");
            setRows((data || []) as Member[]); setTotal(count || 0); setLoading(false);
        })();
        return () => { cancelled = true; };
    }, [fetchRows]);

    const more = async () => {
        setBusy(true);
        const { data } = await fetchRows(rows.length);
        setBusy(false);
        setRows(prev => [...prev, ...((data || []) as Member[])]);
    };

    const sel = "h-9 max-w-full rounded-full border-0 bg-card px-3 text-[13.5px] font-semibold text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]";
    return (
        <div>
            <p className="mt-3 text-[13px] text-ink-soft">가입한 회원입니다. 최근 가입한 순서로 보입니다. 이메일·전화번호와 찜한 행사·장소는 이 화면에 나오지 않습니다. 별명 옆 숫자는 활동 포인트(제보가 실리면 100P)입니다. 별명 옆 «구글»·«카카오»는 가입한 로그인 방식입니다.</p>

            <form className="mt-3 flex flex-wrap items-center gap-1.5" onSubmit={e => { e.preventDefault(); setLoading(true); setQ(typed); }}>
                <label className="flex h-9 min-w-0 flex-1 basis-[220px] items-center gap-2 rounded-full bg-card px-3 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
                    <Search size={15} className="shrink-0 text-ink-soft" aria-hidden />
                    <input className="min-w-0 flex-1 bg-transparent text-[14px] text-ink !outline-none" placeholder="별명으로 찾기" value={typed} onChange={e => setTyped(e.currentTarget.value)} aria-label="회원 찾기" />
                </label>
                <select className={sel} value={role} onChange={e => { setLoading(true); setRole(e.currentTarget.value as Role); }} aria-label="역할">
                    <option value="">역할 전체</option><option value="user">일반 회원</option><option value="admin">관리자</option>
                </select>
                <button type="submit" className="h-9 rounded-full bg-ink px-3.5 text-[13.5px] font-bold text-paper">찾기</button>
            </form>

            {error && <p className="pica-err mt-3" role="alert">{error}</p>}
            <p className="mt-3 px-1 text-[13px] text-ink-soft" role="status">
                {loading ? "찾는 중…" : <><b className="pica-num text-ink">{total.toLocaleString("ko-KR")}</b>명{rows.length < total ? ` 중 ${rows.length}명 보는 중` : ""}</>}
            </p>
            {!loading && rows.length === 0 && <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">조건에 맞는 회원이 없습니다.</p>}

            <div className="mt-2 overflow-hidden rounded-[14px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.08)]">
                {rows.map((m, i) => {
                    const push = [m.push_favorites && "찜한 행사 전날", m.push_venues && "찜한 장소 새 행사", m.push_weekend && "주말 요약"].filter(Boolean) as string[];
                    return (
                        <div key={m.id} className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 ${i < rows.length - 1 ? "border-b border-line" : ""}`}>
                            <span className="min-w-0 flex-1 basis-[200px]">
                                <span className="text-[15px] font-semibold text-ink" style={{ wordBreak: "break-word" }}>{m.nickname?.trim() || "별명 없음"}</span>
                                {m.role === "admin" && <span className="ml-2 rounded-md bg-[var(--pk-accent-soft)] px-1.5 py-0.5 text-[11.5px] font-bold text-accent">관리자</span>}
                                {providerText(providers[m.id]) && <span className="ml-2 rounded-md border border-line px-1.5 py-0.5 text-[11.5px] font-semibold text-ink-soft">{providerText(providers[m.id])}</span>}
                                {points[m.id] ? <span className="pica-num ml-2 text-[13px] font-bold text-accent">{points[m.id].toLocaleString("ko-KR")}P</span> : null}
                                <span className="mt-0.5 block text-[12.5px] text-ink-soft">
                                    가입 {day(m.created_at)} · 내 지역 {m.region || "정하지 않음"}{m.region && m.auto_region ? " (먼저 보기 켬)" : ""}
                                </span>
                            </span>
                            <span className="min-w-0 basis-[260px] text-[12.5px] text-ink-soft">
                                <span className="block">관심 분야: <span className="text-ink">{m.interests?.length ? m.interests.join(" · ") : "고르지 않음"}</span></span>
                                <span className="block">휴대폰 알림 설정: <span className="text-ink">{push.length ? push.join(" · ") : "모두 끔"}</span></span>
                            </span>
                        </div>
                    );
                })}
            </div>
            {rows.length < total && !loading && (
                <div className="mt-3 text-center">
                    <button type="button" disabled={busy} onClick={more} className="h-9 rounded-full border border-line bg-card px-4 text-[13.5px] font-semibold text-ink disabled:opacity-50">더 보기 ({rows.length}/{total})</button>
                </div>
            )}
            <p className="mt-4 px-1 text-[12.5px] text-ink-soft">알림 설정은 회원이 고른 값입니다. 실제로 알림을 받는 기기 수는 «운영 현황»의 «휴대폰 알림»에 있습니다.</p>
        </div>
    );
}
