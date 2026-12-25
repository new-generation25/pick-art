"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Activity, Building2, CalendarDays, Inbox, ListChecks, Megaphone, RotateCw, type LucideIcon } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearAdminReadCache } from "@/lib/adminReadCache";
import { isLoggingOut } from "@/lib/logout";
import { Avatar } from "@/components/ui/Avatar";
import { fetchAdminCounts, menuBadges, type AdminCounts, type MenuBadges } from "@/lib/adminCounts";
import { SHOW_SUBCATEGORY } from "@/lib/categories";
import { dayTime } from "@/lib/adminTime";
import { NoticeProvider } from "@/components/admin/ui";

/**
 * 관리자 틀 (specs/019 A1). 메뉴 여섯: 공개 판단 · SNS 관리 · 받은 것 · 행사 · 출처·단체 · 현황
 * («SNS 관리»는 2026-12-23 운영자 «공개판단 옆에 sns관리를 만들고 / 그 안에 인스타그램(<인스타그램 대기열), 쓰레드, 유튜브»)
 * (운영자 2026-11-29 «5개 메뉴로 하고» «할일이 없어도 되지 않아?» — 비교 페이지 docs/design/admin_menu_2026-11-28 의 B안에서 «할 일»을 뺀 것).
 *   «오늘 할 일» 요약 화면은 없앴다. 건수는 각 메뉴 숫자로, 정기 실행 한 줄과 경고는 «현황 › 운영 현황» 맨 위로 옮겼다. /admin 은 공개 판단으로 연다.
 * 맨 위 줄은 공개 화면 머리 줄과 같은 짜임이다(운영자 2026-11-28 «상단은 메인페이지 디자인을 따라가야»):
 *   왼쪽 까치 그림 + pica. + «관리» 꼬리표(누르면 사이트 홈), 오른쪽 관리자 원 하나(누르면 /me — 로그아웃은 거기 있다).
 * 메뉴는 공개 홈의 칩 줄과 같은 흰 알약. PC는 머리 줄 아래 한 줄, 휴대폰은 아래 탭 6칸. 한 메뉴에 화면이 여럿이면 그 아래 줄에 칩으로 보인다.
 * 관리자 확인이 끝나기 전에는 화면(children)을 그리지 않는다 — 화면이 그려지지 않으면 그 화면의 조회도 나가지 않는다.
 * 데이터 보호 자체는 DB 정책(profiles.role='admin')이 맡는다.
 * 메뉴를 옮겨도 DB 를 다시 읽지 않는다(lib/adminReadCache — 운영자 2026-12-23 «새로고침 할때만 읽도록»).
 *   머리 줄 «새로고침»을 누르면 기억을 비우고 지금 화면과 메뉴 숫자를 새로 읽는다. 저장·승인 뒤에는 저절로 새로 읽는다.
 *   화면마다 있던 «다시 읽기»는 뺐다 — 새로 읽는 단추는 여기 하나다(2026-12-24 «너무 통일성이 없고 복잡한데»).
 * 화면 안의 모양(제목·탭·목록·숫자·배지)은 components/admin/ui.tsx 한 벌을 쓴다.
 */
// count: 둘째 줄 칩에 붙이는 숫자 = 그 화면이 처리하는 건수(lib/adminCounts 의 항목 key), alerts = 켜진 경고
// also: 같은 칩으로 묶인 다른 주소(화면 안 탭으로 오간다)
type Page = { href: string; label: string; count?: string[] | "alerts"; also?: string[] };
type SectionKey = keyof MenuBadges | "sources" | "sns";
type Section = { key: SectionKey; label: string; short: string; icon: LucideIcon; pages: Page[] };

export const ADMIN_SECTIONS: Section[] = [
    // 하위 갈래(공개 후보·사람 판단·동의 필요·자동 공개 대기·최근 결과·반영 안 한 것)는 화면 안의 탭이다
    // 인스타 업로드 대기열은 현황에서 공개 판단으로 옮김(운영자 2026-12-05 «인스타 업로드 대기열 메뉴를 공개판단 으로 이동시켜»)
    {
        key: "publish", label: "공개 판단", short: "공개 판단", icon: ListChecks, pages: [
            { href: "/admin/inbox", label: "공개 판단" },
        ],
    },
    // SNS 관리(2026-12-23 운영자 «피카앱에서 예정된 쓰레드 글을 볼 수 있도록 공개판단 옆에 sns관리를 만들고 / 그 안에 인스타그램(<인스타그램 대기열),
    // 쓰레드, 유튜브»): 인스타그램 = 공개 판단에 있던 업로드 대기열(주소 그대로). 쓰레드·유튜브는 보기 전용(자료 ops_snapshots sns_threads·sns_youtube).
    // /admin/insta/queue 가 «현황 › 인스타그램»(/admin/insta)보다 먼저 잡히도록 이 칸이 현황보다 앞에 있어야 한다(sectionOf 는 앞에서부터 찾는다)
    {
        key: "sns", label: "SNS 관리", short: "SNS", icon: Megaphone, pages: [
            { href: "/admin/insta/queue", label: "인스타그램" },
            { href: "/admin/sns/threads", label: "쓰레드" },
            { href: "/admin/sns/youtube", label: "유튜브" },
            // 고치면 실제로 나가는 글이 바뀌는 작업 화면이라 보기만 하는 «현황»에서 옮김(2026-12-24)
            { href: "/admin/insta/templates", label: "인스타 문안" },
        ],
    },
    {
        key: "received", label: "받은 것", short: "받은 것", icon: Inbox, pages: [
            { href: "/admin/leaflets", label: "리플렛", count: ["leaflets"] },
            { href: "/admin/reports", label: "신고·제보", count: ["reports"] },
            { href: "/admin/partners", label: "협약 신청", count: ["partners"] },
        ],
    },
    // 이미 공개된 행사의 정보를 다듬는 일(세부 갈래·안내 그림·장소 확인)도 여기(운영자 2026-11-28 A안). 화면 주소와 화면 안 코드는 그대로
    {
        key: "events", label: "행사", short: "행사", icon: CalendarDays, pages: [
            { href: "/admin/events", label: "찾기·고치기" },
            { href: "/admin/events/new", label: "새 행사" },
            { href: "/admin/refine", label: "안내 그림·세부 갈래", count: SHOW_SUBCATEGORY ? ["genre", "placeholders"] : ["placeholders"] },
            { href: "/admin/venues", label: "공간·장소 확인", count: ["venues"] },
        ],
    },
    {
        key: "sources", label: "출처·단체", short: "출처·단체", icon: Building2, pages: [
            { href: "/admin/sources", label: "출처" },
            { href: "/admin/orgs", label: "단체" },
            { href: "/admin/people", label: "개인" },
            // 공간 설문 결과(2026-12-23 운영자 «이 항목이 출처 단체에 들어가야 하지 않겠어?») — «행사 › 공간·장소 확인»의 탭에서 옮김
            { href: "/admin/venue-survey", label: "공간 설문", count: ["spaces"] },
            // 지역 확장 후보(운영자 2026-12-23 «'부산경남 외' 라는 것을 만들고»). 보기 전용, 수집·연락하지 않는다
            { href: "/admin/expansion", label: "부산·경남 외" },
        ],
    },
    {
        key: "status", label: "현황", short: "현황", icon: Activity, pages: [
            { href: "/admin/status", label: "운영 현황", count: "alerts" },
            // SNS 관리의 «인스타그램»(올릴 카드)과 이름이 같아 구분함(2026-12-24)
            { href: "/admin/insta", label: "인스타 활동" },
            { href: "/admin/members", label: "회원" },
            { href: "/admin/counts", label: "노출·클릭" },
            // Supabase 전송량(무료 한도·유예) — 운영자 2026-12-23 «이 내용을 '현황' 아래에 메뉴로 추가해 넣어». 저장공간과 화면 안 탭으로 오간다
            { href: "/admin/usage", label: "전송량·저장공간", also: ["/admin/storage"] },
            { href: "/admin/flow", label: "수집·공개 흐름" },
        ],
    },
];

const pagePaths = (pg: Page) => [pg.href, ...(pg.also || [])];

function sectionOf(pathname: string | null): Section {
    const p = pathname || "/admin";
    return ADMIN_SECTIONS.find(s => s.pages.some(pg => pagePaths(pg).some(h => p === h || p.startsWith(h + "/")))) || ADMIN_SECTIONS[0];
}

type Ctx = { counts: AdminCounts | null; reload: () => Promise<void>; email: string };
const AdminContext = createContext<Ctx>({ counts: null, reload: async () => { }, email: "" });
export const useAdmin = () => useContext(AdminContext);

export function AdminShell({ children }: { children: React.ReactNode }) {
    const router = useRouter();
    const pathname = usePathname();
    const [state, setState] = useState<"checking" | "admin">("checking");
    const [email, setEmail] = useState("");
    const [counts, setCounts] = useState<AdminCounts | null>(null);

    const reload = useCallback(async () => { setCounts(await fetchAdminCounts()); }, []);
    const [fresh, setFresh] = useState(0);   // 올리면 지금 화면(children)을 처음부터 다시 그린다
    const refreshAll = useCallback(() => { clearAdminReadCache(); setFresh(n => n + 1); void reload(); }, [reload]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (cancelled) return;
            if (!session?.user) { router.replace("/login?next=/admin"); return; }
            const { data: profile } = await supabase.from("profiles").select("role").eq("id", session.user.id).maybeSingle();
            if (cancelled) return;
            if (profile?.role !== "admin") { router.replace("/"); return; }   // 관리자가 아니면 관리자 화면에 머물 수 없다
            setEmail(session.user.email || "");
            setState("admin");
            setCounts(await fetchAdminCounts());
        })();
        return () => { cancelled = true; };
    }, [router]);

    // 다른 탭에서 로그아웃했거나 로그인 기한이 끝나면 관리자 화면에 머물지 않는다. 그대로 두면 화면은 남고
    // 저장만 «row-level security» 오류로 실패한다(운영자 2026-11-27 «협약확인 선택했는데 확정이 안됨»)
    // 휴대폰에서 둘째 줄이 옆으로 넘칠 때 지금 화면의 칩이 보이게 한다
    const subNav = useRef<HTMLElement>(null);
    useEffect(() => {
        const nav = subNav.current, on = nav?.querySelector<HTMLElement>("[aria-current=page]");
        if (nav && on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
    }, [pathname, state]);

    useEffect(() => {
        const { data } = supabase.auth.onAuthStateChange((event) => {
            if (event === "SIGNED_OUT" && !isLoggingOut()) window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
        });
        return () => data.subscription.unsubscribe();
    }, []);

    if (state !== "admin") {
        return (
            <div className="pica-public flex min-h-screen items-center justify-center" data-pica-theme="paper">
                <p className="text-[15px] font-semibold text-ink-soft" role="status">관리자 확인 중…</p>
            </div>
        );
    }

    const current = sectionOf(pathname);
    const badges = menuBadges(counts);
    const badgeOf = (key: SectionKey) => key === "sns" ? 0 : badges[key];
    // 메뉴 숫자에 붙는 글자와 풀이: 건수, 현황은 «경고 n»(숫자만 있으면 뜻을 알 수 없다 — 운영자 11/27)
    const badgeText = (key: SectionKey, n: number) => key === "status" ? `경고 ${n}` : String(n);
    const firstAlert = counts?.routine.openAlerts[0]?.text || (counts?.routine.missed.state === "missed" ? "정기 실행이 제때 돌지 않았습니다" : "");
    const HINT: Record<string, string> = {
        publish: "판단을 기다리는 것 (공개 후보·사람 판단·동의 필요·자동 공개 대기)",
        received: "받고 기다리는 것 (리플렛·신고·제보·협약 신청)",
        events: "다듬을 것 (세부 갈래 미정·장소 확인·안내 그림 후보)",
        sources: "살펴볼 것 (공간 설문 › 고치기: 공간이 알려 준 것·고친 것)",
    };
    const badgeHint = (key: SectionKey, n: number) => key === "status"
        ? `켜진 경고 ${n}건${firstAlert ? ` — ${firstAlert}` : ""} (운영 현황 맨 위에서 확인)`
        : `${HINT[key] || ""} ${n}건`;
    const pageCount = (pg: Page) => !pg.count ? 0 : pg.count === "alerts" ? badges.status
        : pg.count.reduce((t, k) => t + (counts?.items.find(i => i.key === k)?.count || 0), 0);
    // 둘째 줄 칩은 주소가 가장 길게 맞는 하나만 켠다(/admin/events/new 에서 «찾기·고치기»까지 켜지지 않게)
    const hit = (pg: Page) => Math.max(0, ...pagePaths(pg).filter(h => pathname === h || pathname?.startsWith(h + "/")).map(h => h.length));
    const best = current.pages.filter(pg => hit(pg) > 0).sort((a, b) => hit(b) - hit(a))[0]?.href;
    const isPage = (href: string) => href === best;

    return (
        <AdminContext.Provider value={{ counts, reload, email }}>
            <NoticeProvider>
                <div className="pica-public pica-admin" data-pica-theme="paper">
                    <header className="fixed inset-x-0 top-0 z-[100] border-b border-line bg-paper">
                        {/* 첫 줄: 공개 화면 머리 줄과 같은 높이(60px)·여백 */}
                        <div className="mx-auto flex h-[60px] max-w-6xl items-center justify-between gap-2 pl-[18px] pr-[10px] sm:px-6">
                            <Link href="/" className="flex shrink-0 items-center gap-2 no-underline" aria-label="pica 홈">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src="/icons/logo-mark.png" alt="" width={40} height={36} className="block h-9 w-auto flex-none" />
                                <span className="pica-num text-[24px] font-bold leading-none tracking-[-0.6px] text-ink">pica<span className="text-accent">.</span></span>
                                <span className="rounded-full bg-[var(--pk-accent-soft)] px-2.5 py-[3px] text-[12.5px] font-bold leading-none text-accent">관리</span>
                            </Link>
                            <div className="flex shrink-0 items-center gap-1.5">
                                {counts && <span className="pica-num mr-1 hidden text-[12.5px] text-ink-soft md:inline">{dayTime(counts.loadedAt)}에 읽음</span>}
                                <button type="button" onClick={refreshAll} title="DB 에서 새로 읽기 — 메뉴를 옮길 때는 처음 읽은 내용을 그대로 씁니다"
                                    className="flex h-9 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-bold text-ink shadow-[0_1px_5px_rgba(30,26,21,.13)] hover:bg-paper">
                                    <RotateCw size={14} aria-hidden />새로고침
                                </button>
                                <Link href="/me" aria-label="내 정보" className="grid h-11 w-11 shrink-0 place-items-center rounded-full">
                                    <Avatar admin size={44} />
                                </Link>
                            </div>
                        </div>
                        {/* 메뉴 줄(PC): 공개 홈의 칩 줄과 같은 흰 알약. 고른 메뉴만 짙은 초록 */}
                        <nav className="mx-auto hidden h-12 max-w-6xl items-center gap-1.5 px-6 md:flex" aria-label="관리자 메뉴">
                            {ADMIN_SECTIONS.map(s => {
                                const on = s.key === current.key;
                                const n = badgeOf(s.key);
                                return (
                                    <Link key={s.key} href={s.pages[0].href} aria-current={on ? "page" : undefined} title={n > 0 ? badgeHint(s.key, n) : undefined}
                                        className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-bold no-underline ${on ? "bg-accent text-white" : "bg-card text-ink shadow-[0_1px_5px_rgba(30,26,21,.13)] hover:bg-paper"}`}>
                                        <s.icon size={15} aria-hidden />{s.label}
                                        {n > 0 && <span className={`pica-num whitespace-nowrap rounded-full px-1.5 text-[11.5px] font-bold leading-[18px] ${on ? "bg-white text-accent" : "bg-accent text-white"}`}>{badgeText(s.key, n)}</span>}
                                    </Link>
                                );
                            })}
                        </nav>
                        {current.pages.length > 1 && (
                            <nav ref={subNav} className="relative mx-auto flex h-11 max-w-6xl items-center gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:px-6" aria-label={`${current.label} 안의 화면`}>
                                {current.pages.map(pg => {
                                    const n = pageCount(pg);
                                    return (
                                        <Link key={pg.href} href={pg.href} aria-current={isPage(pg.href) ? "page" : undefined}
                                            title={n > 0 && pg.count === "alerts" ? badgeHint("status", n) : undefined}
                                            className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] no-underline ${isPage(pg.href) ? "bg-[var(--pk-accent-soft)] font-bold text-accent" : "bg-card font-semibold text-ink shadow-[0_1px_5px_rgba(30,26,21,.13)]"}`}>
                                            {pg.label}
                                            {n > 0 && <span className="pica-num whitespace-nowrap rounded-full bg-accent px-1.5 text-[11px] font-bold leading-[17px] text-white">{pg.count === "alerts" ? `경고 ${n}` : n}</span>}
                                        </Link>
                                    );
                                })}
                            </nav>
                        )}
                    </header>

                    <main className={`${current.pages.length > 1 ? "pt-[104px] md:pt-[152px]" : "pt-[60px] md:pt-[108px]"} pb-[84px] md:pb-10`}>
                        {/* 본문 틀 하나 (운영자 2026-11-28 «너비 맞춰»): 머리 줄과 같은 폭(max-w-6xl)·좌우 여백. 화면마다 폭을 따로 주지 않는다 */}
                        <div key={fresh} className="mx-auto max-w-6xl px-4 sm:px-6">{children}</div>
                    </main>

                    <nav className="fixed inset-x-0 bottom-0 z-[100] grid grid-cols-6 border-t border-line bg-card pb-[env(safe-area-inset-bottom,0px)] md:hidden" aria-label="관리자 메뉴">
                        {ADMIN_SECTIONS.map(s => {
                            const on = s.key === current.key;
                            const n = badgeOf(s.key);
                            return (
                                <Link key={s.key} href={s.pages[0].href} aria-current={on ? "page" : undefined} aria-label={n > 0 ? `${s.label} — ${badgeHint(s.key, n)}` : undefined}
                                    className={`relative flex h-[58px] min-w-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap text-[11px] no-underline ${on ? "font-bold text-accent" : "font-semibold text-ink-soft"}`}>
                                    <s.icon size={20} aria-hidden strokeWidth={on ? 2.4 : 1.9} />
                                    {s.short}
                                    {n > 0 && <span className="pica-num absolute right-[calc(50%-22px)] top-1.5 min-w-[17px] rounded-full bg-accent px-1 text-center text-[10.5px] font-bold leading-[17px] text-white">{n}</span>}
                                </Link>
                            );
                        })}
                    </nav>
                </div>
            </NoticeProvider>
        </AdminContext.Provider>
    );
}
