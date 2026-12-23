"use client";

// 관리자 화면의 공통 조각 한 벌 (2026-12-24 운영자 «앱 관리자 대시보드가 너무 통일성이 없고 복잡한데»).
// 제목·탭·거르기·목록·숫자·배지·빈 상태·오류의 모양은 여기서만 정한다. 화면 파일에서 h1·카드·칩·배지의 클래스를 직접 쓰지 않는다.
//   화면 짜임: PageHead(제목 + 설명 한 문장 + 접힌 «쓰는 법») → Tabs/StageTabs → Chips·FilterBar → ResultLine → List/카드 → MoreButton
//   고른 표시: 1단(Tabs·StageTabs) = 짙은 초록 채움, 2단(Chips) = 옅은 초록 면 + 초록 글자. 검정 채움은 쓰지 않는다(BRAND_GUIDE)
//   색의 뜻: ok 초록 = 정상·결정 / warn 갈색 = 주의 / bad 빨강 = 이상·되돌리기 어려운 일 / plain 종이색 = 보통
//   단추는 Mantine Button size="xs": 결정 = 채움(카드에 하나), 보통 = variant="default", PC에 시키는 것 = variant="light",
//   지우기·반려 = color="red" variant="light", 글자 단추 = variant="subtle" color="gray"
//   펼침·접힘: 처리할 것·이상은 펼치고, 기록·날짜별 표·풀이는 Fold 로 접는다(접힌 줄에 건수를 적는다)

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Modal, type ModalProps } from "@mantine/core";
import { ChevronRight, ExternalLink, Search, X } from "lucide-react";
import { opensDetail } from "@/app/admin/inbox/notes";

export type Tone = "ok" | "warn" | "bad" | "plain";
const SHADOW = "shadow-[0_1px_4px_rgba(30,26,21,.08)]";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

// ───────────────────────── 제목 ─────────────────────────

/** 화면 제목. desc 는 한 문장, 긴 풀이는 help(접힌 «쓰는 법»)로 */
export function PageHead({ title, desc, help, helpLabel = "쓰는 법", right }: { title: string; desc?: ReactNode; help?: ReactNode; helpLabel?: string; right?: ReactNode }) {
    return (
        <div className="pt-4">
            <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
                <div className="min-w-0">
                    <h1 className="pica-display text-[25px] leading-tight text-ink">{title}</h1>
                    {desc && <p className="mt-0.5 text-[13px] leading-relaxed text-ink-soft">{desc}</p>}
                </div>
                {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
            </div>
            {help && <Fold title={helpLabel} className="mt-0.5"><div className="max-w-3xl text-[13px] leading-relaxed text-ink-soft">{help}</div></Fold>}
        </div>
    );
}

/** 묶음 제목(고딕 15px). id 를 주면 주소 #id 로 올 때 머리 줄에 가리지 않는다(globals.css scroll-margin) */
export function SectionHead({ title, n, sub, right, id }: { title: ReactNode; n?: number | string | null; sub?: ReactNode; right?: ReactNode; id?: string }) {
    return (
        <div id={id} className="mb-2 mt-7 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-1">
            <h2 className="text-[15px] font-bold text-ink">{title}{n != null && <span className="pica-num ml-1.5 text-accent">{typeof n === "number" ? n.toLocaleString("ko-KR") : n}</span>}
                {sub && <span className="ml-2 text-[12.5px] font-normal text-ink-soft">{sub}</span>}</h2>
            {right && <div className="flex flex-wrap items-center gap-1.5">{right}</div>}
        </div>
    );
}

// ───────────────────────── 고르기 ─────────────────────────

export type TabItem<K extends string = string> = { key: K; label: string; n?: number | string | null; href?: string };

/** 1단 탭: 화면 안의 큰 보기 전환. href 가 있으면 다른 주소로 간다 */
export function Tabs<K extends string>({ items, value, onChange, label }: { items: TabItem<K>[]; value: K; onChange?: (k: K) => void; label: string }) {
    const cls = (on: boolean) => `flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-semibold no-underline ${FOCUS} ${on ? "bg-accent text-on-accent" : `bg-card text-ink hover:bg-soft ${SHADOW}`}`;
    const inner = (t: TabItem<K>, on: boolean) => <>{t.label}{t.n != null && <span className={`pica-num text-[12.5px] ${on ? "text-on-accent" : "text-accent"}`}>{typeof t.n === "number" ? t.n.toLocaleString("ko-KR") : t.n}</span>}</>;
    // 휴대폰에서 옆으로 넘치면 고른 탭이 보이는 자리로 민다
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const el = box.current, on = el?.querySelector<HTMLElement>("[aria-pressed=true],[aria-current=page]");
        if (el && on) el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
    }, [value]);
    return (
        <div ref={box} className="relative -mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 pb-1.5 pt-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label={label}>
            {items.map(t => t.href
                ? <Link key={t.key} href={t.href} aria-current={t.key === value ? "page" : undefined} className={cls(t.key === value)}>{inner(t, t.key === value)}</Link>
                : <button key={t.key} type="button" aria-pressed={t.key === value} onClick={() => onChange?.(t.key)} className={cls(t.key === value)}>{inner(t, t.key === value)}</button>)}
        </div>
    );
}

/** 2단 거르기 칩: 탭 아래에서 목록을 거르거나 기간·정렬을 바꾼다 */
export function Chips<K extends string | number>({ items, value, onChange, label, showLabel, right, className = "mt-2.5" }: {
    items: { key: K; label: string; n?: number | null; disabled?: boolean; title?: string }[]; value: K; onChange: (k: K) => void; label: string; showLabel?: boolean; right?: ReactNode; className?: string;
}) {
    return (
        <div className={`flex flex-wrap items-center gap-1.5 ${className}`} role="group" aria-label={label}>
            {showLabel && <span className="mr-0.5 text-[12.5px] text-ink-soft">{label}</span>}
            {items.map(t => <Chip key={String(t.key)} on={t.key === value} disabled={t.disabled} title={t.title} onClick={() => onChange(t.key)}>{t.label}{t.n != null && <span className="pica-num ml-1 text-[12px]">{t.n.toLocaleString("ko-KR")}</span>}</Chip>)}
            {right && <div className="ml-auto flex flex-wrap items-center gap-1.5">{right}</div>}
        </div>
    );
}

/** 칩 하나(켜고 끄기) */
export function Chip({ on, onClick, disabled, title, children }: { on: boolean; onClick: () => void; disabled?: boolean; title?: string; children: ReactNode }) {
    return (
        <button type="button" aria-pressed={on} onClick={onClick} disabled={disabled} title={title}
            className={`inline-flex h-8 items-center rounded-full px-3 text-[13px] disabled:opacity-45 ${FOCUS} ${on ? "bg-accent-soft font-bold text-accent shadow-[inset_0_0_0_1px_var(--pk-accent)]" : `bg-card font-semibold text-ink hover:bg-soft ${SHADOW}`}`}>{children}</button>
    );
}

/** 단계가 이어지는 SNS 화면(인스타그램·쓰레드·유튜브)의 큰 탭 */
export function StageTabs<K extends string>({ items, value, onChange, label, loading }: { items: { key: K; label: string; n: number; warn?: boolean }[]; value: K; onChange: (k: K) => void; label: string; loading?: boolean }) {
    const cols = items.length === 2 ? "grid-cols-2" : items.length === 3 ? "grid-cols-3" : "grid-cols-2 lg:grid-cols-4";
    return (
        <nav className={`mt-4 grid gap-2 ${cols}`} aria-label={label}>
            {items.map(t => {
                const on = t.key === value;
                return (
                    <button key={t.key} type="button" aria-pressed={on} onClick={() => onChange(t.key)}
                        className={`flex min-w-0 flex-col items-start rounded-[14px] px-3.5 py-2.5 text-left ${FOCUS} ${on ? "bg-accent text-on-accent" : `bg-card text-ink hover:bg-soft ${SHADOW}`}`}>
                        <span className="text-[13px] font-bold">{t.label}</span>
                        <span className={`pica-num text-[22px] font-bold leading-tight ${!on && t.warn && t.n > 0 ? "text-warn" : ""}`}>{loading ? "…" : t.n.toLocaleString("ko-KR")}<span className="ml-0.5 text-[13px] font-semibold">건</span></span>
                    </button>
                );
            })}
        </nav>
    );
}

/** 거르기 한 줄: SearchBox·SelectPill 을 넣는다 */
export function FilterBar({ children, right }: { children: ReactNode; right?: ReactNode }) {
    return <div className="mt-3 flex flex-wrap items-center gap-2">{children}{right && <div className="ml-auto flex flex-wrap items-center gap-2">{right}</div>}</div>;
}

export function SearchBox({ value, onChange, placeholder, onSubmit }: { value: string; onChange: (v: string) => void; placeholder: string; onSubmit?: () => void }) {
    return (
        <span className="flex h-9 min-w-0 max-w-[380px] flex-1 basis-[220px] items-center gap-2 rounded-full border border-line bg-card px-3.5 focus-within:border-accent">
            <Search size={16} className="shrink-0 text-ink-soft" aria-hidden />
            <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
                onKeyDown={onSubmit ? e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) onSubmit(); } : undefined}
                className="w-full min-w-0 bg-transparent text-[16px] text-ink outline-none placeholder:text-ink-soft/70 sm:text-[14px]" />
        </span>
    );
}

export function SelectPill<K extends string>({ label, value, onChange, options }: { label: string; value: K; onChange: (v: K) => void; options: { value: K; label: string }[] }) {
    return (
        <select aria-label={label} title={label} value={value} onChange={e => onChange(e.target.value as K)}
            className={`h-9 max-w-full rounded-full border bg-card px-3 text-[13.5px] text-ink ${FOCUS} ${value ? "border-accent font-semibold" : "border-line"}`}>
            {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
    );
}

/** 바깥 주소·다른 화면으로 가는 흰 알약(제목 오른쪽) */
export function LinkPill({ href, children, external }: { href: string; children: ReactNode; external?: boolean }) {
    const cls = `inline-flex h-9 items-center gap-1.5 rounded-full bg-card px-3.5 text-[13px] font-semibold text-ink no-underline hover:bg-soft ${SHADOW} ${FOCUS}`;
    return external
        ? <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{children}<ExternalLink size={14} aria-hidden /></a>
        : <Link href={href} className={cls}>{children}</Link>;
}

// ───────────────────────── 상자·목록 ─────────────────────────

export function Card({ children, className = "", id, label }: { children: ReactNode; className?: string; id?: string; label?: string }) {
    return <section id={id} aria-label={label} className={`rounded-[14px] bg-card p-4 ${SHADOW} ${className}`}>{children}</section>;
}

/** 카드 안의 상자(그림자 없음) */
export function Inset({ children, className = "" }: { children: ReactNode; className?: string }) {
    return <div className={`rounded-[10px] bg-paper px-3 py-2 text-[13px] leading-relaxed text-ink ${className}`}>{children}</div>;
}

/** 흰 목록 상자. 안에 Row(또는 줄)를 넣는다 */
export function List({ children, className = "" }: { children: ReactNode; className?: string }) {
    return <div className={`divide-y divide-line overflow-hidden rounded-[14px] bg-card ${SHADOW} ${className}`}>{children}</div>;
}

/** 목록의 줄. onOpen 을 주면 줄(빈 곳)과 제목이 눌린다. 줄 안의 링크·단추를 누른 것은 빼고 연다 */
export function Row({ left, title, titleLabel, expanded, badges, meta, body, right, onOpen, children }: {
    /** 줄을 눌러 그 자리에서 펼치는 쓰임이면 지금 펼쳐졌는지(aria-expanded) */
    expanded?: boolean;
    left?: ReactNode; title: ReactNode; titleLabel?: string; badges?: ReactNode; meta?: ReactNode; body?: ReactNode; right?: ReactNode; onOpen?: () => void; children?: ReactNode;
}) {
    return (
        <article className={`px-4 py-3 ${onOpen ? "cursor-pointer hover:bg-paper/60" : ""}`} onClick={onOpen ? (e: MouseEvent) => { if (opensDetail(e)) onOpen(); } : undefined}>
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2 sm:flex-nowrap">
                {left && <div className="shrink-0">{left}</div>}
                <div className="min-w-0 flex-1 basis-[180px]">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="min-w-0 text-[15px] font-bold leading-snug text-ink [overflow-wrap:anywhere]">
                            {onOpen ? <button type="button" onClick={onOpen} aria-label={titleLabel} aria-expanded={expanded} className={`cursor-pointer text-left ${FOCUS}`}>{title}</button> : title}
                        </h3>
                        {badges}
                    </div>
                    {meta && <div className="mt-0.5 text-[13px] leading-relaxed text-ink-soft [overflow-wrap:anywhere]">{meta}</div>}
                    {body && <div className="mt-1 line-clamp-2 text-[13.5px] leading-relaxed text-ink [overflow-wrap:anywhere]">{body}</div>}
                </div>
                {right && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:justify-end">{right}</div>}
            </div>
            {children}
        </article>
    );
}

/** 표. 넘치면 표 안에서만 옆으로 넘긴다(FR-006) */
export function Table({ head, children, caption, minWidth }: { head: { label: ReactNode; num?: boolean; key?: string }[]; children: ReactNode; caption: string; minWidth?: number }) {
    return (
        <div className={`overflow-x-auto rounded-[14px] bg-card ${SHADOW}`}>
            <table className="w-full text-[13.5px] text-ink [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_tbody_tr]:border-t [&_tbody_tr]:border-line" style={minWidth ? { minWidth } : undefined}>
                <caption className="sr-only">{caption}</caption>
                <thead><tr>{head.map((h, i) => <th key={h.key || i} scope="col" className={`whitespace-nowrap px-3 py-2 text-[12px] font-bold text-ink-soft ${h.num ? "text-right" : "text-left"}`}>{h.label}</th>)}</tr></thead>
                <tbody>{children}</tbody>
            </table>
        </div>
    );
}

// ───────────────────────── 숫자 ─────────────────────────

export type Stat = { label: string; value: ReactNode; sub?: ReactNode; href?: string; tone?: "warn" | "bad"; title?: string };
const STAT_TONE = { warn: "text-warn", bad: "text-bad" } as const;
const num = (v: ReactNode) => typeof v === "number" ? v.toLocaleString("ko-KR") : v ?? "—";

function StatBody({ s, size }: { s: Stat; size: string }) {
    return <>
        <span className="block text-[12.5px] font-semibold text-ink-soft">{s.label}</span>
        <span className={`pica-num mt-0.5 block font-bold leading-tight ${size} ${s.tone ? STAT_TONE[s.tone] : "text-ink"}`}>{num(s.value)}</span>
        {s.sub && <span className="mt-0.5 block text-[12px] leading-snug text-ink-soft">{s.sub}</span>}
    </>;
}

/** 숫자 칸 격자: 화면에서 가장 중요한 숫자(한 화면에 한 번) */
export function StatGrid({ items, cols = "md:grid-cols-3 lg:grid-cols-4" }: { items: Stat[]; cols?: string }) {
    const cls = `block min-w-0 rounded-[14px] bg-card px-4 py-3 no-underline ${SHADOW}`;
    return (
        <div className={`grid grid-cols-2 gap-2.5 ${cols}`}>
            {items.map((s, i) => s.href
                ? <Link key={i} href={s.href} title={s.title} className={`${cls} hover:bg-soft ${FOCUS}`}><StatBody s={s} size="text-[24px]" /></Link>
                : <div key={i} title={s.title} className={cls}><StatBody s={s} size="text-[24px]" /></div>)}
        </div>
    );
}

/** 숫자 한 띠: 곁들이는 숫자 여러 개를 흰 상자 하나에 */
export function StatBand({ items }: { items: Stat[] }) {
    return (
        <div className={`grid grid-cols-2 overflow-hidden rounded-[14px] bg-card md:flex ${SHADOW}`}>
            {items.map((s, i) => {
                const cls = `block min-w-0 border-line px-3.5 py-2.5 no-underline md:flex-1 md:py-3 ${i % 2 ? "border-l" : ""} ${i > 1 ? "border-t" : ""} ${i % 2 === 0 && i === items.length - 1 ? "col-span-2" : ""} md:border-t-0 ${i ? "md:border-l" : "md:border-l-0"}`;
                return s.href
                    ? <Link key={i} href={s.href} title={s.title} className={`${cls} hover:bg-soft ${FOCUS}`}><StatBody s={s} size="text-[19px]" /></Link>
                    : <div key={i} title={s.title} className={cls}><StatBody s={s} size="text-[19px]" /></div>;
            })}
        </div>
    );
}

// ───────────────────────── 상태 ─────────────────────────

const PILL: Record<Tone, string> = { ok: "bg-accent-soft text-accent", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", plain: "bg-soft text-[#51493f]" };

/** 상태 배지. 누를 수 없는 상태는 단추 모양으로 그리지 않고 이것을 쓴다 */
export function Pill({ tone = "plain", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
    return <span title={title} className={`inline-flex max-w-full items-center gap-1 rounded-[11px] px-2 py-[3px] text-[12px] font-bold leading-[16px] ${PILL[tone]}`}>{children}</span>;
}

export function Loading({ children = "불러오는 중…" }: { children?: ReactNode }) {
    return <p className="py-8 text-center text-[14px] text-ink-soft" role="status">{children}</p>;
}
export function Empty({ children }: { children: ReactNode }) {
    return <p className="pica-empty mt-3">{children}</p>;
}
/** 읽기·저장이 실패했을 때. 실패를 «0건»이나 빈 상태로 보이지 않는다 */
export function ErrorNote({ children, className = "mt-3" }: { children: ReactNode; className?: string }) {
    return <p className={`pica-err ${className}`} role="alert">{children}</p>;
}
export function InfoNote({ children, className = "mt-3" }: { children: ReactNode; className?: string }) {
    return <p className={`pica-info ${className}`}>{children}</p>;
}

/** «1,390곳 중 60곳» */
export function ResultLine({ total, shown, unit = "건", right }: { total: number; shown?: number; unit?: string; right?: ReactNode }) {
    const n = (v: number) => v.toLocaleString("ko-KR");
    return (
        <div className="mb-2 mt-3 flex flex-wrap items-center justify-between gap-2 px-1 text-[13px] text-ink-soft">
            <span role="status">{shown != null && shown < total ? <><b className="pica-num text-ink">{n(total)}</b>{unit} 중 {n(shown)}{unit}</> : <><b className="pica-num text-ink">{n(total)}</b>{unit}</>}</span>
            {right && <span className="flex flex-wrap items-center gap-1.5">{right}</span>}
        </div>
    );
}

export function MoreButton({ left, onClick, unit = "건" }: { left: number; onClick: () => void; unit?: string }) {
    if (left <= 0) return null;
    return (
        <button type="button" onClick={onClick} className={`mx-auto mt-4 flex h-10 items-center rounded-full bg-card px-[22px] text-[14px] font-bold text-ink hover:bg-soft ${SHADOW} ${FOCUS}`}>
            더 보기 · {left.toLocaleString("ko-KR")}{unit} 남음
        </button>
    );
}

/** 접는 묶음. lazy 면 처음 열 때 안을 그린다(그때 자료를 읽는다) */
export function Fold({ title, n, defaultOpen = false, lazy = false, onOpen, children, className = "mt-2" }: { title: ReactNode; n?: number | string | null; defaultOpen?: boolean; lazy?: boolean; onOpen?: () => void; children: ReactNode; className?: string }) {
    const [opened, setOpened] = useState(defaultOpen);
    return (
        <details className={`group/fold ${className}`} open={defaultOpen || undefined} onToggle={e => { if (e.currentTarget.open && !opened) { setOpened(true); onOpen?.(); } }}>
            <summary className={`inline-flex min-h-8 cursor-pointer list-none items-center gap-1 rounded-md text-[13px] font-semibold text-ink-soft hover:text-ink [&::-webkit-details-marker]:hidden ${FOCUS}`}>
                <ChevronRight size={15} aria-hidden className="shrink-0 transition-transform group-open/fold:rotate-90 motion-reduce:transition-none" />
                <span>{title}{n != null && <span className="pica-num ml-1 text-accent">{n}</span>}</span>
            </summary>
            <div className="mt-2">{(!lazy || opened) && children}</div>
        </details>
    );
}

// ───────────────────────── 창 ─────────────────────────

/** 관리자 화면의 창. Mantine 창은 화면 맨 바깥에 그려지므로 종이 테마 색(pica-portal)을 늘 붙인다. error 는 창 안 맨 위에 */
export function AdminModal({ error, children, size = "lg", ...p }: Omit<ModalProps, "title"> & { title: string; error?: string }) {
    return (
        <Modal centered size={size} closeButtonProps={{ "aria-label": "창 닫기" }} {...p} title={<span className="text-[15px] font-bold text-ink">{p.title}</span>} classNames={{ content: "pica-portal" }} styles={{ body: { paddingTop: 0 } }}>
            {error && <ErrorNote className="mb-3">{error}</ErrorNote>}
            {children}
        </Modal>
    );
}

// ───────────────────────── 결과 알림 ─────────────────────────

type Notice = { id: number; text: string; bad: boolean };
type Notify = { ok: (text: string) => void; bad: (text: string) => void };
const NoticeContext = createContext<Notify>({ ok: () => { }, bad: () => { } });

/** 저장·처리 결과 한 줄: const notice = useNotice(); notice.ok("저장했습니다") / notice.bad("저장하지 못했습니다: …").
 *  성공은 4초(긴 글은 더 오래) 뒤 사라지고, 실패는 닫을 때까지 남는다. 답을 받아야 하는 확인 창(confirm)은 이것으로 바꾸지 않는다 */
export const useNotice = () => useContext(NoticeContext);

export function NoticeProvider({ children }: { children: ReactNode }) {
    const [n, setN] = useState<Notice | null>(null);
    const seq = useRef(0);
    const show = useCallback((text: string, bad: boolean) => { seq.current += 1; setN({ id: seq.current, text, bad }); }, []);
    const api = useMemo<Notify>(() => ({ ok: t => show(t, false), bad: t => show(t, true) }), [show]);
    useEffect(() => {
        if (!n || n.bad) return;
        const t = setTimeout(() => setN(cur => cur?.id === n.id ? null : cur), Math.max(4000, n.text.length * 90));   // 긴 글은 읽을 시간만큼 더
        return () => clearTimeout(t);
    }, [n]);
    return (
        <NoticeContext.Provider value={api}>
            {children}
            <div className="pointer-events-none fixed inset-x-4 bottom-[76px] z-[500] flex justify-center md:bottom-6" aria-live="polite">
                {n && (
                    <div role={n.bad ? "alert" : "status"} className={`${n.bad ? "pica-err" : "pica-info"} pointer-events-auto flex items-start gap-2 shadow-[0_4px_18px_rgba(30,26,21,.18)]`} style={{ display: "flex", maxWidth: 560 }}>
                        <span className="min-w-0 whitespace-pre-line">{n.text}</span>
                        <button type="button" onClick={() => setN(null)} aria-label="알림 닫기" className="shrink-0 rounded-full p-0.5"><X size={15} aria-hidden /></button>
                    </div>
                )}
            </div>
        </NoticeContext.Provider>
    );
}
