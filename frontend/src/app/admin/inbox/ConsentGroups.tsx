"use client";

// «동의 필요»를 계정별로 묶어 보여 준다 (specs/019 FR-016). 소규모 단체·예술인 게시물은 허락이 있어야 실린다.
//   임시 동의(그 행사 한 건): 그 글에서 «공개 승인»(2026-11-28부터 바로 승인)
//   상시 동의(앞으로의 소식까지): 계정의 동의 단계를 «상시»로 → 다음 정기 실행의 정리가 날짜 있는 글을 공개 후보로 옮긴다
// 동의 단계는 출처(whitelist)의 consent 칸에 남는다. 인스타 세션이 댓글·DM으로 받은 허락도 같은 칸에 적힌다.

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { todayKST } from "@/lib/utils";
import { consentRank, fetchSiteConsents, SITE_CONSENT_HINT, SITE_CONSENT_LABEL, type SiteConsent } from "@/lib/siteConsent";
import { ReviewQueue, type ReviewChange, type ReviewPost } from "./ReviewQueue";
import { askedUrls, askLabels, askState, closedAsks, closedPick, CONTACTS_SNAPSHOT, surveyLabel, type AskedPost, type AskLabel, type AskTone, type ClosedFilter, type DmContact } from "@/lib/consentAsk";
import { Chips, Empty, ErrorNote, Loading, Tabs } from "@/components/admin/ui";

export type Consent = "none" | "temporary" | "standing" | "withdrawn";
export const CONSENT_LABEL: Record<Consent, string> = { none: "동의 없음", temporary: "임시 동의", standing: "상시 동의", withdrawn: "철회" };
export const CONSENT_HINT: Record<Consent, string> = {
    none: "허락을 받은 적이 없습니다.",
    temporary: "그 행사 한 건만 허락했습니다. 다른 글은 다시 물어야 합니다.",
    standing: "앞으로 올리는 소식까지 허락했습니다. 날짜 있는 글은 다음 정리에서 공개 후보로 갑니다.",
    withdrawn: "허락을 거뒀습니다. 다시 묻지 않고, 이 계정 글은 싣지 않습니다.",
};

type Source = { id: string; name: string | null; value: string; consent: Consent; consent_at: string | null; consent_evidence: string | null };

const TONE: Record<AskTone, string> = {
    wait: "bg-[#fbecd9] text-[#9a4b12]", yes: "bg-[var(--pk-accent-soft)] text-accent", no: "bg-soft text-[#8f2218]",
    off: "bg-soft text-ink-soft", todo: "bg-accent text-on-accent",
};

/** 상황 표시(단추 모양) — 진행 중·끝난 행사 두 목록이 같은 것을 쓴다 */
function StateChips({ labels, row = false }: { labels: (AskLabel | null)[]; row?: boolean }) {   // row: 휴대폰에서 이름 아래 한 줄로(끝난 행사 목록)
    return (
        <span className={`flex flex-wrap gap-1 ${row ? "w-full sm:w-auto sm:justify-end" : "max-w-[50%] justify-end sm:max-w-none"}`}>
            {labels.map(x => x && <span key={x.text} title={x.hint} className={`rounded-md px-2 py-0.5 text-[12px] font-bold ${TONE[x.tone]}`}>{x.text}</span>)}
        </span>
    );
}

/** 동의 단계 단추(정식 협약·임시·상시 동의). 두 목록이 같은 것을 쓴다 */
function ConsentBadges({ src, st }: { src?: Source; st?: SiteConsent }) {
    return <>
        {st && <span title={SITE_CONSENT_HINT[st.status]} className={`shrink-0 rounded-md px-2 py-0.5 text-[12px] font-bold ${st.status === "confirmed" ? "bg-accent text-on-accent" : "border border-accent text-accent"}`}>{SITE_CONSENT_LABEL[st.status]}</span>}
        {src && src.consent !== "none" && <span title={CONSENT_HINT[src.consent]} className={`shrink-0 rounded-md px-2 py-0.5 text-[12px] font-bold ${src.consent === "withdrawn" ? "bg-soft text-ink-soft" : "bg-[var(--pk-accent-soft)] text-accent"}`}>{CONSENT_LABEL[src.consent]}</span>}
    </>;
}

const CLOSED_FILTERS: { key: ClosedFilter; label: string }[] = [
    { key: "all", label: "전체" }, { key: "over7", label: "7일 넘음" }, { key: "over14", label: "14일 넘음" }, { key: "replied", label: "답장 있음" }, { key: "survey", label: "공간 설문 보냄" },
];

type Sort = "consent" | "dated" | "count" | "name";
const SORTS: { key: Sort; label: string }[] = [
    { key: "consent", label: "동의 받은 계정 먼저" },
    { key: "dated", label: "날짜 있는 글 많은 순" },
    { key: "count", label: "글 많은 순" },
    { key: "name", label: "계정 이름순" },
];

const accountOf = (p: ReviewPost) => (p.content?.ai_suggestion?.account || "").replace(/^@/, "").toLowerCase();
const handleOf = (value: string) => (value.match(/instagram\.com\/([A-Za-z0-9._]+)/i)?.[1] || "").toLowerCase();

function ConsentBox({ source, onSaved }: { source: Source; onSaved: (s: Source) => void }) {
    const [tier, setTier] = useState<Consent>(source.consent);
    const [evidence, setEvidence] = useState(source.consent_evidence || "");
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState("");

    const save = async () => {
        if (tier !== "none" && !evidence.trim()) { setMsg("근거(받은 댓글·DM 주소나 받은 날의 메모)를 적어 주세요."); return; }
        setBusy(true); setMsg("");
        const patch = { consent: tier, consent_at: tier === "none" ? null : todayKST(), consent_evidence: tier === "none" ? null : evidence.trim().slice(0, 500) };
        const { data, error } = await supabase.from("whitelist").update(patch).eq("id", source.id).select("id");
        setBusy(false);
        if (error || !data?.length) { setMsg(`저장하지 못했습니다: ${error?.message || "권한 확인"}`); return; }
        setMsg("저장했습니다.");
        onSaved({ ...source, ...patch });
    };

    return (
        <div className="mb-3 rounded-xl bg-paper px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold text-ink">계정의 동의 단계</span>
                <select className="h-9 max-w-full rounded-lg border border-line bg-card px-2 text-[14px] text-ink" value={tier} onChange={e => setTier(e.currentTarget.value as Consent)} aria-label="동의 단계">
                    {(Object.keys(CONSENT_LABEL) as Consent[]).map(c => <option key={c} value={c}>{CONSENT_LABEL[c]}</option>)}
                </select>
                <input className="h-9 min-w-0 flex-1 basis-[220px] rounded-lg border border-line bg-card px-2 text-[14px] text-ink" placeholder="근거: 받은 댓글·DM 주소, 받은 날" value={evidence} onChange={e => setEvidence(e.currentTarget.value)} maxLength={500} aria-label="동의 근거" />
                <button type="button" disabled={busy || (tier === source.consent && evidence === (source.consent_evidence || ""))} onClick={save} className="h-9 rounded-full bg-accent px-3.5 text-[13.5px] font-bold text-on-accent disabled:opacity-40">저장</button>
            </div>
            <p className="mt-1.5 text-[12.5px] text-ink-soft" role="status">
                {msg || CONSENT_HINT[tier]}{source.consent_at && tier === source.consent ? ` (${source.consent_at})` : ""}
            </p>
        </div>
    );
}

export function ConsentGroups({ posts, loading, onChanged, actor, onOpen }: { posts: ReviewPost[]; loading: boolean; onChanged: (changes: ReviewChange[]) => void; actor: string; onOpen?: (post: ReviewPost) => void }) {
    const [sources, setSources] = useState<Record<string, Source>>({});
    const [open, setOpen] = useState<string | null>(null);
    const [site, setSite] = useState<Record<string, SiteConsent>>({});   // 사이트에서 받은 동의(정식 협약)
    const [sort, setSort] = useState<Sort>("consent");
    // 계정별 DM 기록(PC의 docs/insta/dm.json). null = 아직 못 읽음 — 그때는 «보낼 차례»를 단정하지 않는다
    const [contacts, setContacts] = useState<Record<string, DmContact> | null>(null);
    const [contactsRead, setContactsRead] = useState(false);
    const [view, setView] = useState<"live" | "closed">("live");
    const [tone, setTone] = useState<"all" | "wait" | "todo" | "yes">("all");
    const [closedFilter, setClosedFilter] = useState<ClosedFilter>("all");
    const [askedPosts, setAskedPosts] = useState<AskedPost[] | null>(null);   // 끝난 행사 탭: 물어본 게시물의 지금 상태
    const [askedError, setAskedError] = useState("");

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const [{ data }, siteMap, { data: snap }] = await Promise.all([
                supabase.from("whitelist").select("id,name,value,consent,consent_at,consent_evidence").eq("type", "instagram").limit(2000),
                fetchSiteConsents(),
                supabase.from("ops_snapshots").select("data").eq("name", CONTACTS_SNAPSHOT).maybeSingle(),
            ]);
            if (cancelled) return;
            const map: Record<string, Source> = {};
            for (const r of (data || []) as Source[]) { const h = handleOf(r.value); if (h) map[h] = r; }
            setSources(map); setSite(siteMap);
            setContacts((snap?.data as { accounts?: Record<string, DmContact> } | undefined)?.accounts || null);
            setContactsRead(true);
        })();
        return () => { cancelled = true; };
    }, []);

    const groups = useMemo(() => {
        const by = new Map<string, ReviewPost[]>();
        for (const p of posts) { const a = accountOf(p) || "(계정 모름)"; by.set(a, [...(by.get(a) || []), p]); }
        const byDated = (x: { dated: number; list: ReviewPost[]; account: string }, y: typeof x) => y.dated - x.dated || y.list.length - x.list.length || x.account.localeCompare(y.account);
        const rank = (account: string) => consentRank(sources[account]?.consent, site[account]);
        return [...by.entries()].map(([account, list]) => ({ account, list, dated: list.filter(p => /^20\d\d-\d\d-\d\d$/.test(p.content?.ai_suggestion?.date_start || "")).length }))
            .sort((x, y) => sort === "consent" ? rank(x.account) - rank(y.account) || byDated(x, y)
                : sort === "count" ? y.list.length - x.list.length || x.account.localeCompare(y.account)
                    : sort === "name" ? x.account.localeCompare(y.account)
                        : byDated(x, y));
    }, [posts, sort, sources, site]);

    // 계정마다 보일 DM 표시(글마다 따져 묶는다)
    const asks = useMemo(() => {
        const today = todayKST();
        return Object.fromEntries(groups.map(g => [g.account, askLabels(g.list.map(p => askState(p, contacts, today)))]));
    }, [groups, contacts]);

    // 끝난 행사: 답이 없는데 이 목록에 글이 남지 않은 계정. 물어본 게시물만 골라 읽는다
    const live = useMemo(() => new Set(posts.flatMap(p => {
        const ai = (p.content?.ai_suggestion || {}) as { account?: string; performer?: string };
        return [ai.account, ai.performer].map(x => (x || "").replace(/^@/, "").toLowerCase()).filter(Boolean);
    })), [posts]);
    const closed = useMemo(() => closedAsks(contacts, live, askedPosts || [], todayKST()), [contacts, live, askedPosts]);
    useEffect(() => {
        if (view !== "closed" || !contacts || askedPosts) return;
        let cancelled = false;
        (async () => {
            const urls = askedUrls(contacts, live), got: AskedPost[] = [];
            for (let i = 0; i < urls.length; i += 60) {
                const { data, error } = await supabase.from("raw_posts")
                    .select("status,source_url,title:content->>title,dstart:content->ai_suggestion->>date_start,dend:content->ai_suggestion->>date_end").in("source_url", urls.slice(i, i + 60));
                if (cancelled) return;
                if (error) { setAskedError(`행사 상태를 읽지 못했습니다: ${error.message}`); return; }
                got.push(...((data || []) as unknown as AskedPost[]));
            }
            setAskedPosts(got);
        })();
        return () => { cancelled = true; };
    }, [view, contacts, live, askedPosts]);

    // 상황별 계정 수(진행 중 목록의 거르기 단추)
    const toneN = (t: AskTone) => groups.filter(g => asks[g.account]?.some(x => x.tone === t)).length;
    const shown = tone === "all" ? groups : groups.filter(g => asks[g.account]?.some(x => x.tone === tone));

    // 동의 단계별 계정 수(이 목록에 글이 있는 계정만)
    const tally = useMemo(() => {
        const t = { confirmed: 0, standing: 0, temporary: 0, applied: 0, none: 0, withdrawn: 0 };
        for (const g of groups) {
            const r = consentRank(sources[g.account]?.consent, site[g.account]);
            t[(["confirmed", "standing", "temporary", "applied", "none", "withdrawn"] as const)[r]]++;
        }
        return t;
    }, [groups, sources, site]);

    // 허락을 받은 계정 전체 수(이 목록에 글이 없는 계정도 센다). 위 tally 만 보이면 «임시 7곳»이 허락 전체로 읽혔다
    // (운영자 2026-11-28 «동의필요 탭에서 임시 동의자수 위에 표시»)
    const overall = useMemo(() => {
        const t = { confirmed: 0, standing: 0, temporary: 0, applied: 0 };
        for (const k of new Set([...Object.keys(sources), ...Object.keys(site)])) {
            const r = consentRank(sources[k]?.consent, site[k]);
            if (r <= 3) t[(["confirmed", "standing", "temporary", "applied"] as const)[r]]++;
        }
        return t;
    }, [sources, site]);

    if (loading) return <Loading />;

    const tabs = (
        <Tabs label="동의 필요 목록" value={view} onChange={setView} items={[
            { key: "live", label: "진행 중인 행사", n: `${groups.length}곳` },
            { key: "closed", label: "끝난 행사", n: contacts ? `${closed.length}곳` : null },
        ]} />
    );
    if (view === "closed") {
        const list = closed.filter(closedPick[closedFilter]);
        return (
            <div>
                {tabs}
                <p className="mt-2 px-1 text-[13px] text-ink-soft">허락 DM 에 답이 없는데 위 목록에 남은 행사가 없는 계정입니다. 허락이나 거절 답이 오면 빠집니다. 오래 기다린 순서입니다.</p>
                {contactsRead && !contacts && <ErrorNote className="mt-3">DM 기록을 읽지 못했습니다. 새로고침해 주세요.</ErrorNote>}
                {askedError && <ErrorNote className="mt-3">{askedError}</ErrorNote>}
                {!contacts || (!askedPosts && !askedError) ? (contactsRead && !contacts ? null : <Loading />) : <>
                    <Chips label="상황" value={closedFilter} onChange={setClosedFilter} items={CLOSED_FILTERS.map(f => ({ ...f, n: closed.filter(closedPick[f.key]).length })).filter(f => f.key === "all" || f.key === closedFilter || f.n > 0)} />
                    {list.length === 0 ? <Empty>해당하는 계정이 없습니다.</Empty> : (
                        <div className="mt-3 overflow-hidden rounded-[14px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.08)]">
                            {list.map((x, i) => (
                                <div key={x.account} className={`flex flex-wrap items-center gap-2 px-4 py-3 ${i < list.length - 1 ? "border-b border-line" : ""}`}>
                                    <span className="min-w-0 flex-1 basis-[240px]">
                                        <span className="block truncate text-[15px] font-semibold text-ink">@{x.account}{sources[x.account]?.name ? <span className="ml-1.5 text-[13px] font-medium text-ink-soft">{sources[x.account].name}</span> : null}</span>
                                        <span className="block truncate text-[12.5px] text-ink-soft" title={x.event}>{x.event || "물어본 행사 기록 없음"}</span>
                                        <span className="mt-0.5 flex gap-3 text-[12.5px] font-semibold">
                                            <a href={`https://www.instagram.com/m/${x.account}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent">DM 열기<ExternalLink size={12} aria-hidden /></a>
                                            {x.url && <a href={x.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent">물어본 글<ExternalLink size={12} aria-hidden /></a>}
                                        </span>
                                    </span>
                                    <ConsentBadges src={sources[x.account]} st={site[x.account]} />
                                    <StateChips labels={x.labels} row />
                                </div>
                            ))}
                        </div>
                    )}
                </>}
            </div>
        );
    }
    if (posts.length === 0) return <div>{tabs}<Empty>동의를 기다리는 글이 없습니다.</Empty></div>;

    return (
        <div>
            {tabs}
            <p className="mt-2 px-1 text-[13px] text-ink-soft">
                소규모 단체·예술인 계정의 글 {posts.length}건, 계정 {groups.length}곳입니다. 허락을 받은 글만 «공개 승인»을 누르고, 앞으로의 소식까지 허락한 계정은 동의 단계를 «상시 동의»로 바꿉니다.
            </p>
            <p className="mt-1 px-1 text-[13px] text-ink">
                <b>허락 받은 계정 전체: 임시 동의 {overall.temporary}곳</b> · 상시 {overall.standing}곳 · 확정 {overall.confirmed}곳{overall.applied ? ` · 사이트 신청(확인 전) ${overall.applied}곳` : ""}
                <span className="ml-1.5 text-[12.5px] text-ink-soft">지금 이 목록에 글이 없는 계정까지 센 수</span>
            </p>
            <p className="mt-1 px-1 text-[13px] text-ink">
                <span className="text-ink-soft">이 목록에 글이 있는 계정 — </span><b>확정 동의 {tally.confirmed}곳</b> · 상시 {tally.standing}곳 · 임시 {tally.temporary}곳 · 사이트 신청(확인 전) {tally.applied}곳 · 없음 {tally.none}곳{tally.withdrawn ? ` · 철회 ${tally.withdrawn}곳` : ""}
                <span className="ml-1.5 text-[12.5px] text-ink-soft">확정 동의 = 피카 사이트 협약 페이지에서 동의서를 보내고 운영자가 확인한 계정</span>
            </p>
            {contacts && <Chips label="상황" value={tone} onChange={setTone} items={[
                { key: "all", label: "전체", n: groups.length }, { key: "wait", label: "답 기다림", n: toneN("wait") }, { key: "todo", label: "DM 보낼 차례", n: toneN("todo") }, { key: "yes", label: "허락받음", n: toneN("yes") },
            ]} />}
            <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="정렬">
                <span className="px-1 text-[12.5px] font-semibold text-ink-soft">정렬</span>
                {SORTS.map(s => (
                    <button key={s.key} type="button" aria-pressed={sort === s.key} onClick={() => setSort(s.key)}
                        className={`h-8 rounded-full px-3 text-[13px] font-semibold ${sort === s.key ? "bg-ink text-paper" : "bg-card text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]"}`}>
                        {s.label}
                    </button>
                ))}
            </div>
            <div className="mt-3 overflow-hidden rounded-[14px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.08)]">
                {shown.length === 0 && <p className="px-4 py-6 text-center text-[13.5px] text-ink-soft">해당하는 계정이 없습니다.</p>}
                {shown.map((g, i) => {
                    const src = sources[g.account];
                    const st = site[g.account];
                    const isOpen = open === g.account;
                    return (
                        <div key={g.account} className={i < shown.length - 1 ? "border-b border-line" : ""}>
                            <button type="button" onClick={() => setOpen(isOpen ? null : g.account)} aria-expanded={isOpen}
                                className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-soft">
                                {isOpen ? <ChevronDown size={16} className="shrink-0 text-ink-soft" aria-hidden /> : <ChevronRight size={16} className="shrink-0 text-ink-soft" aria-hidden />}
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[15px] font-semibold text-ink">@{g.account}{src?.name ? <span className="ml-1.5 text-[13px] font-medium text-ink-soft">{src.name}</span> : null}</span>
                                    <span className="block text-[12.5px] text-ink-soft">날짜 있는 글 {g.dated}건{g.list.length > g.dated ? ` · 날짜 없는 글 ${g.list.length - g.dated}건` : ""}</span>
                                </span>
                                <ConsentBadges src={src} st={st} />
                                {/* 허락 DM 진행 — 2026-11-29 «DM보내도 답장없으면 리스트에서 답장 받는중 표시», 12/23 «이전에 dm을 보냈는데 왜 보낸걸로 표시가 안돼»: 계정 기준으로 본다 */}
                                <StateChips labels={[...(asks[g.account] || []), surveyLabel(contacts?.[g.account])]} />
                                <span className="pica-num shrink-0 text-[17px] font-semibold text-accent">{g.list.length}</span>
                            </button>
                            {isOpen && (
                                <div className="bg-paper px-3 pb-2 pt-3">
                                    {st && (
                                        <p className="mb-2 rounded-xl bg-[var(--pk-accent-soft)] px-3 py-2 text-[13px] text-ink">
                                            <b>{SITE_CONSENT_LABEL[st.status]}</b> — {SITE_CONSENT_HINT[st.status]}{st.at ? ` (${st.at}, ${st.orgName})` : ` (${st.orgName})`}
                                        </p>
                                    )}
                                    {src
                                        ? <ConsentBox source={src} onSaved={s => setSources(m => ({ ...m, [g.account]: s }))} />
                                        : <p className="mb-3 px-1 text-[12.5px] text-ink-soft">이 계정은 출처 목록에 없어 동의 단계를 적을 수 없습니다. 허락을 받은 글마다 «공개 승인»을 눌러 주세요.</p>}
                                    <ReviewQueue bucket="consent" posts={g.list} loading={false} onChanged={onChanged} compact actor={actor} onOpen={onOpen} />
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
