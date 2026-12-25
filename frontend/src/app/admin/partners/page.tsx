"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button, Radio, Textarea, TextInput } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { appendOrgNote } from "@/lib/orgNotes";
import { todayKST } from "@/lib/utils";
import { APPLICANT_LABEL, STATUS_LABEL, groupByAgreementDay, orgNormName, statusCounts } from "@/lib/partnerAgreement";
import { agreementHandle, instaHandle, setSourceConsent } from "@/lib/siteConsent";
import { dayTime, mdw } from "@/lib/adminTime";
import { useAdmin } from "@/components/admin/AdminShell";
import { AdminModal, Empty, ErrorNote, FilterBar, Fold, InfoNote, Inset, List, Loading, MoreButton, PageHead, Pill, Row, SearchBox, SectionHead, Table, Tabs, type Tone } from "@/components/admin/ui";

// 정식 협약 신청 검토 (specs/016). 관리자 RLS 로 읽고 고친다.
// «협약 확인»을 눌러야만 단체(orgs)에 partner_since 가 생긴다 — 신청만으로는 협약 표시를 하지 않는다(헌장 I).
// 운영자 2026-11-27 «협약신청 확인되면 상시동의로 전환»: 확인하면 그 인스타 계정의 출처 동의 단계를 상시로, 철회 처리하면 철회로 바꾼다.
// 2026-12-24 관리자 화면 통일: 리플렛·신고와 같은 짜임(탭 → 줄 목록 → 누르면 창). 모양과 자리만 바꿨고 확인·반려·철회·단체 연결 처리는 그대로다.

/** 출처 동의 단계를 바꾼 결과를 운영자에게 보일 한 줄 */
async function switchConsent(a: { id: string; insta_handle: string | null; official_url: string; terms_version: string }, tier: "standing" | "withdrawn"): Promise<string> {
    const handle = agreementHandle(a);
    if (!handle) return "인스타그램 계정이 적혀 있지 않아 출처의 동의 단계는 바꾸지 않았습니다.";
    const evidence = tier === "standing" ? `사이트 협약 신청 ${a.id.slice(0, 8)} 확인(${a.terms_version})` : `사이트 협약 철회(신청 ${a.id.slice(0, 8)})`;
    const r = await setSourceConsent(handle, tier, evidence, todayKST());
    const word = tier === "standing" ? "상시 동의" : "철회";
    if (r.error) return `출처 @${handle} 의 동의 단계를 바꾸지 못했습니다: ${r.error}`;
    if (!r.changed) return `출처에 @${handle} 계정이 없어 동의 단계를 바꾸지 못했습니다. «출처»에 이 계정을 추가한 뒤 동의 단계를 «${word}»로 골라 주세요.`;
    return `출처 @${handle} 의 동의 단계를 «${word}»로 바꿨습니다.`;
}
type Agreement = {
    applicant_type: "person" | "org" | null;   // 개인/단체 구분(2026-11-28 부터 받음, 그 전 신청은 null)
    fields?: string[] | null;   // 활동 분야(선택, 2026-11-28 부터 받음)
    id: string; org_name: string; representative: string | null; reg_no: string | null; official_url: string;
    insta_handle: string | null; region: string | null; contact_name: string | null; contact_private: string; contact_public: string | null;
    // 2026-12-18 신청 칸 개편부터 받는 칸(그 전 신청은 null/false)
    homepage?: string | null; contact_email?: string | null; district?: string | null; venue_name?: string | null; runs_space?: boolean; space_address?: string | null;
    image_use: "yes" | "no"; extras: { monthly_report?: boolean; grant_alerts?: boolean; grant_profile?: string };
    terms_version: string; status: "new" | "confirmed" | "rejected" | "withdrawn"; org_id: string | null;
    admin_note: string | null; created_at: string; handled_at: string | null; withdraw_requested_at: string | null; user_id: string | null;
    orgs?: { name: string } | null;
};
type Org = { id: string; name: string; kind: string; insta_handle: string | null; partner_since: string | null };

// 인스타 댓글·DM 으로 받은 허락 (운영자 2026-11-28 «협약신청에 실제 협약 신청 외에, 댓글동의자 목록도 넣어»).
// 근거는 출처(whitelist)의 동의 단계·근거 문구다. 사이트 협약 신청으로 상시 동의가 된 계정은 신청 목록(«전체»)에 있으므로 뺀다.
// 운영자 기준(2026-11-28): «확정은 협약을 맺은 곳만 상시동의고, 댓글은 모두 임시동의» — 댓글·DM 허락은 늘 임시(그 행사 한 건).
type CommentConsent = { id: string; value: string; name: string | null; role: string | null; consent: "standing" | "temporary"; consent_at: string | null; consent_evidence: string | null };
const CONSENT_PAGE = 50;
const DAYS_PAGE = 20;   // 한 번에 보이는 날짜 묶음
const LINK = "font-semibold text-accent";
const fromSiteAgreement = (ev: string | null) => /^사이트 협약/.test(ev || "");

/** «댓글·DM 허락» 탭. 탭을 처음 열 때 읽고, 읽은 값은 화면이 갖고 있어 다시 열어도 새로 읽지 않는다 */
function CommentConsents({ rows, setRows }: { rows: CommentConsent[] | null; setRows: (r: CommentConsent[]) => void }) {
    const [error, setError] = useState<string | null>(null);
    const [shown, setShown] = useState(CONSENT_PAGE);
    useEffect(() => {
        if (rows) return;
        supabase.from("whitelist").select("id,value,name,role,consent,consent_at,consent_evidence")
            .in("consent", ["standing", "temporary"]).order("consent").order("consent_at", { ascending: false }).limit(500)
            .then(({ data, error }) => {
                if (error) { setError(error.message); return; }
                setRows(((data || []) as CommentConsent[]).filter(r => !fromSiteAgreement(r.consent_evidence)));
            });
    }, [rows, setRows]);
    const standing = rows?.filter(r => r.consent === "standing").length ?? 0;
    return (
        <section aria-label="댓글·DM으로 받은 허락" className="mt-4">
            <p className="px-1 text-[13px] leading-relaxed text-ink-soft">정식 협약 신청이 아니라, 피카 인스타 계정이 단 허락 댓글·DM에 답한 계정입니다.</p>
            <Fold title="임시와 상시" className="mb-3 mt-1 px-1">
                <p className="max-w-3xl text-[13px] leading-relaxed text-ink-soft">
                    댓글·DM 허락은 모두 «임시»(그 행사 한 건만)이고, 앞으로의 소식까지 싣는 «상시»는 협약 신청을 확인한 곳만입니다.
                    단계를 바꾸려면 <Link href="/admin/sources" className={LINK}>출처</Link>에서 그 계정의 동의 단계를 고릅니다.
                    답글 원문과 게시물 주소는 아직 저장하지 않아 여기 보이지 않습니다.
                </p>
            </Fold>
            {error ? <ErrorNote>허락 목록을 읽지 못했습니다: {error}</ErrorNote> : rows === null ? <Loading /> : rows.length === 0 ? <Empty>댓글·DM으로 받은 허락이 없습니다.</Empty> : <>
                <p className="mb-2 px-1 text-[13px] text-ink-soft">임시 {rows.length - standing}곳{standing > 0 ? ` · 기준과 다른 상시 ${standing}곳(댓글 허락은 임시, 상시는 협약만)` : ""}</p>
                <Table caption="댓글·DM으로 받은 허락" minWidth={520} head={[{ label: "계정" }, { label: "동의 단계" }, { label: "날짜" }, { label: "근거" }]}>
                    {rows.slice(0, shown).map(r => {
                        const h = instaHandle(r.value);
                        const off = r.consent === "standing";
                        return (
                            <tr key={r.id}>
                                <td>
                                    <a href={`https://www.instagram.com/${h}/`} target="_blank" rel="noopener noreferrer" className="pica-ig">@{h}</a>
                                    {r.name && <span className="block text-[12.5px] text-ink-soft">{r.name}{r.role === "artist" ? " · 작가" : r.role === "group" ? " · 단체" : ""}</span>}
                                </td>
                                <td className="whitespace-nowrap">
                                    <Pill tone={off ? "warn" : "plain"}>{off ? "상시 · 기준과 다름" : "임시 · 그 행사 한 건"}</Pill>
                                </td>
                                <td className="pica-num whitespace-nowrap">{r.consent_at || "—"}</td>
                                <td className="text-ink-soft [overflow-wrap:anywhere]">{r.consent_evidence || "—"}</td>
                            </tr>
                        );
                    })}
                </Table>
                <MoreButton left={rows.length - shown} unit="곳" onClick={() => setShown(shown + CONSENT_PAGE)} />
            </>}
        </section>
    );
}

// 색의 뜻: 운영자가 정할 것 = warn, 정상·결정 = ok, 끝난 것 = plain
const TONE: Record<string, Tone> = { new: "warn", confirmed: "ok", rejected: "plain", withdrawn: "plain" };
const NEW_ORG = "__new__";

const safeUrl = (u?: string | null) => (u && /^https?:\/\//.test(u) ? u : null);

const isInstaUrl = (u?: string | null) => /instagram\.com\//i.test(u || "");
/** «2026-11-28-draft» → «2026-11-28 (초안)» */
const termsLabel = (v: string) => v.replace(/-draft$/, " (초안)");

/** 신청 상태와 철회 요청 — 목록 줄과 자세히 보기 창이 같이 쓴다. 개인/단체·이미지 동의·약관·회원 여부는 글로 적는다 */
function StatusPills({ a }: { a: Agreement }) {
    return <>
        <Pill tone={TONE[a.status] || "plain"}>{STATUS_LABEL[a.status]}</Pill>
        {a.withdraw_requested_at && a.status !== "withdrawn" && <Pill tone="bad">철회 요청 {dayTime(a.withdraw_requested_at)}</Pill>}
    </>;
}

/** 목록의 신청 한 줄. 누르면 자세히 보기 창에서 신청 내용 전부를 보고 처리한다 */
function AgreementRow({ a, onOpen }: { a: Agreement; onOpen: () => void }) {
    const h = agreementHandle(a);
    const url = safeUrl(a.official_url);
    const insta = h && <a href={`https://www.instagram.com/${h}/`} target="_blank" rel="noopener noreferrer" className="pica-ig">@{h}</a>;
    return (
        <Row onOpen={onOpen} titleLabel={`${a.org_name} 협약 신청 자세히 보기`}
            title={<>{a.org_name}{a.region && <span className="text-[13px] font-normal text-ink-soft"> · {a.region}{a.district ? ` ${a.district}` : ""}</span>}</>}
            badges={<StatusPills a={a} />}
            meta={<>
                <span className="block">
                    공식 {insta && isInstaUrl(a.official_url) ? insta : <>{url ? <a href={url} target="_blank" rel="noopener noreferrer" className={LINK}>{a.official_url}</a> : a.official_url}{insta && <> · {insta}</>}</>}
                    {a.applicant_type ? ` · ${APPLICANT_LABEL[a.applicant_type]}` : ""} · {a.image_use === "yes" ? "이미지 사용 동의" : "이미지 비동의(글만)"}
                </span>
                <span className="block">담당 {a.contact_name || "—"} · {a.contact_private}{a.contact_email && a.contact_email !== a.contact_private ? ` · ${a.contact_email}` : ""}</span>
                {(a.venue_name || a.space_address) && <span className="block">{a.venue_name ? `주로 쓰는 곳 ${a.venue_name}` : ""}{a.venue_name && a.space_address ? " · " : ""}{a.space_address ? `운영 공간 ${a.space_address}` : ""}</span>}
                {a.admin_note && <span className="line-clamp-1">메모: {a.admin_note}</span>}
            </>}
            right={<>
                <span className="pica-num text-[12.5px] text-ink-soft">{dayTime(a.created_at)}{a.handled_at ? ` · 처리 ${dayTime(a.handled_at)}` : ""}</span>
                <Button size="xs" radius="xl" variant="default" className="ml-auto sm:ml-0" onClick={onOpen}>{a.status === "new" ? "자세히 보고 처리하기" : "자세히 보기"}</Button>
            </>} />
    );
}

/** 신청과 이름(띄어쓰기·법인 표기 뺀)이나 인스타 계정이 같은 단체인가. 둘 다 DB 에서 겹칠 수 없는 값이라, 있으면 새로 만들 수 없다 */
const isSameOrg = (o: Org, orgName: string, handle: string | null) => (!!handle && o.insta_handle === handle) || orgNormName(o.name) === orgNormName(orgName);

/** 단체 찾기 + 고르기 + 협약 확인.
 *  같은 단체가 이미 있으면 새로 만들지 않고 그 단체를 고친다(운영자 2026-12-24 «기존 것을 수정해야되는거 아니야?»): 골라 두고, «새로 만들기»는 보이지 않고, 무엇이 바뀌는지 적는다 */
function ConfirmBox({ a, note, onDone, onError }: { a: Agreement; note: string; onDone: (notice: string) => void; onError: (m: string) => void }) {
    const ih = agreementHandle(a);   // 계정 칸이 비어도 공식 주소(instagram.com/@계정 포함)에서 읽은 계정
    const [q, setQ] = useState(a.org_name);
    const [found, setFound] = useState<Org[] | null>(null);
    const [pick, setPick] = useState<string>("");
    const same = (found || []).filter(o => isSameOrg(o, a.org_name, ih));
    const [busy, setBusy] = useState(false);

    const search = useCallback(async (text: string) => {
        const t = text.trim().replace(/[%,()]/g, "");
        const cols = "id,name,kind,insta_handle,partner_since";
        // 신청과 같은 단체는 무슨 말로 찾든 따로 읽어 맨 위에 둔다(8곳 한도에 잘리지 않게)
        const own = [`norm_name.eq.${orgNormName(a.org_name) || "-"}`, ih && `insta_handle.eq.${ih}`].filter(Boolean).join(",");
        const ors = [t && `name.ilike.%${t}%`, `norm_name.ilike.%${orgNormName(text) || "-"}%`].filter(Boolean).join(",");   // 띄어쓰기가 달라도, 괄호 이름이 더 붙어 있어도 나온다
        const [mine, others] = await Promise.all([
            supabase.from("orgs").select(cols).or(own).limit(5),
            supabase.from("orgs").select(cols).or(ors).limit(8),
        ]);
        const error = mine.error || others.error;
        if (error) { onError(error.message); return; }
        const first = (mine.data || []) as Org[];
        const list = [...first, ...((others.data || []) as Org[]).filter(o => !first.some(f => f.id === o.id))];
        setFound(list);
        // 이름이 같은 단체와 계정이 같은 단체가 따로 있으면(2곳) 운영자가 고른다
        setPick(first.length === 1 ? first[0].id : list.length ? "" : NEW_ORG);
    }, [ih, a.org_name, onError]);

    useEffect(() => { search(a.org_name); }, [search, a.org_name]);

    /** 신청의 인스타 계정을 이미 쓰는 다른 단체 */
    const handleOwner = (orgId: string) => ih ? (found || []).find(o => o.id !== orgId && o.insta_handle === ih) : undefined;
    const picked = found?.find(o => o.id === pick);

    const confirm = async () => {
        if (!pick) return;
        setBusy(true);
        try {
            let orgId = pick;
            let org: Partial<Org> = {};
            if (pick === NEW_ORG) {
                const { data, error } = await supabase.from("orgs")
                    .insert({ name: a.org_name.trim(), norm_name: orgNormName(a.org_name), kind: a.applicant_type === "person" ? "개인" : "단체", insta_handle: agreementHandle(a) })
                    .select("id").single();
                if (error?.code === "23505") {
                    // 다른 말로 찾아 보던 중이라 같은 단체가 목록에 없었던 경우: 신청 이름으로 다시 찾아 그 단체를 골라 둔다
                    setQ(a.org_name);
                    await search(a.org_name);
                    throw new Error("같은 이름이나 인스타 계정의 단체가 이미 있어 새로 만들지 않았습니다. 목록 맨 위의 단체가 맞는지 보고 «협약 확인»을 다시 눌러 주세요.");
                }
                if (error || !data) throw new Error(`단체 만들기 실패: ${error?.message || "권한"}`);
                orgId = data.id;
            } else {
                const { data } = await supabase.from("orgs").select("partner_since,insta_handle").eq("id", orgId).maybeSingle();
                org = data || {};
            }
            const today = todayKST();
            const patch: Record<string, unknown> = {};
            if (!org.partner_since) patch.partner_since = today;
            // 계정 칸이 비어도 공식 주소(instagram.com/@계정 포함)에서 읽은 계정을 단체에 붙인다
            const handle = agreementHandle(a);
            // 그 계정을 다른 단체가 쓰고 있으면 붙이지 않는다(계정은 한 단체에만 붙는다)
            if (handle && !org.insta_handle && !handleOwner(orgId)) patch.insta_handle = handle;
            if (Object.keys(patch).length) {
                const o = await supabase.from("orgs").update(patch).eq("id", orgId).select("id");
                if (o.error || !o.data?.length) throw new Error(`단체 협약 표시 실패: ${o.error?.message || "권한"}`);
            }
            // 메모는 관리자만 읽는 표에 남긴다(orgs 는 누구나 읽는 표라 메모 칸을 두지 않는다, specs/019 A0)
            const noteErr = await appendOrgNote(orgId, `${today} 협약 신청 ${a.id.slice(0, 8)} 확인(${a.terms_version})`);
            if (noteErr) throw new Error(`단체 메모 저장 실패: ${noteErr}`);
            const r = await supabase.from("partner_agreements")
                .update({ status: "confirmed", org_id: orgId, handled_at: new Date().toISOString(), admin_note: note || a.admin_note })
                .eq("id", a.id).select("id");
            if (r.error || !r.data?.length) throw new Error(`신청 상태 저장 실패: ${r.error?.message || "권한"}`);
            onDone(`«${a.org_name}» 협약을 확인했습니다. ${await switchConsent(a, "standing")}`);
        } catch (e) {
            onError((e as Error).message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Inset className="py-3">
            <div className="flex items-end gap-2">
                <TextInput size="xs" label="연결할 단체 찾기" value={q} onChange={e => setQ(e.currentTarget.value)} style={{ flex: 1 }} />
                <Button size="xs" variant="default" onClick={() => search(q)}>찾기</Button>
            </div>
            {found === null ? <Loading>단체를 찾는 중…</Loading> : (
                <Radio.Group value={pick} onChange={setPick} mt="xs">
                    <div className="grid gap-1.5">
                        {found.map(o => (
                            <Radio key={o.id} value={o.id} label={
                                <span>{o.name} <span className="text-[12px] text-ink-soft">({o.kind}{o.insta_handle ? ` · @${o.insta_handle}` : ""}{o.partner_since ? ` · ${o.partner_since}부터 협약` : ""})</span>
                                    {" "}<Link href={`/orgs/${o.id}`} target="_blank" className={`text-[12px] ${LINK}`}>페이지</Link></span>
                            } />
                        ))}
                        {/* 같은 단체가 있으면 새로 만들 수 없다(이름·계정이 겹치면 DB 가 막는다) — 선택지에서 뺀다 */}
                        {same.length === 0 && <Radio value={NEW_ORG} label={`새로 만들기(${a.applicant_type === "person" ? "개인" : "단체"}): «${a.org_name}»${ih ? ` · @${ih}` : ""}`} />}
                    </div>
                </Radio.Group>
            )}
            {picked && (
                <InfoNote className="mt-2.5">
                    {same.some(o => o.id === picked.id) ? "이미 있는 단체입니다. " : ""}새로 만들지 않고 «{picked.name}»에 반영합니다:{" "}
                    {picked.partner_since ? `협약 시작일은 ${picked.partner_since} 그대로` : "오늘부터 협약 표시"}
                    {ih && picked.insta_handle !== ih && (picked.insta_handle ? ` · 인스타는 적혀 있는 @${picked.insta_handle} 그대로(신청은 @${ih})`
                        : handleOwner(picked.id) ? ` · @${ih} 는 «${handleOwner(picked.id)!.name}»에 붙어 있어 옮기지 않음` : ` · 인스타 @${ih} 붙임`)}
                    . 이름과 연결된 행사는 그대로 둡니다.
                </InfoNote>
            )}
            {same.length > 1 && !pick && <InfoNote className="mt-2.5">이름이 같은 단체와 인스타 계정이 같은 단체가 따로 있습니다. 협약을 표시할 곳을 골라 주세요.</InfoNote>}
            {a.user_id && <InfoNote className="mt-2.5">피카에 이름이나 인스타 계정이 같은 공간이 있으면, 협약을 확인하는 순간 이 회원이 그 공간 페이지를 고칠 수 있게 됩니다. 공간 분이 맞는지 보고 눌러 주세요.</InfoNote>}
            <Button size="xs" mt="sm" loading={busy} disabled={!pick} onClick={confirm} h="auto" py={7} styles={{ label: { whiteSpace: "normal" } }}>
                협약 확인 ({pick === NEW_ORG ? "단체를 새로 만들어 협약 표시" : picked ? `«${picked.name}»에 협약 표시` : "단체에 협약 표시"} · 출처는 상시 동의로)
            </Button>
        </Inset>
    );
}

/** 찾기 글자 → PostgREST or() 안에 넣어도 깨지지 않게: 앞의 @·주소 앞부분을 떼고 , ( ) % * \\ 를 지운다 */
function agreementSearchTerm(raw: string): string {
    return raw.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[,()%*\\"]/g, "").replace(/\/+$/, "").trim();
}

export default function AdminPartnersPage() {
    const [filter, setFilter] = useState<"todo" | "all">("todo");
    const [consentTab, setConsentTab] = useState(false);   // 셋째 탭(댓글·DM 허락)을 보는 중
    const [consents, setConsents] = useState<CommentConsent[] | null>(null);
    // 찾기(운영자 2026-12-16 «넣어» — 확정된 정은정 신청이 «할 것» 보기에 없어 못 찾음): 글자가 있으면 보기와 상관없이 모든 상태에서 찾는다
    const [typed, setTyped] = useState("");
    const [query, setQuery] = useState("");
    useEffect(() => { const t = setTimeout(() => setQuery(agreementSearchTerm(typed)), 250); return () => clearTimeout(t); }, [typed]);
    const [rows, setRows] = useState<Agreement[] | null>(null);
    const [error, setError] = useState<string | null>(null);   // 처리하다 난 오류(창이 열려 있으면 창 안에)
    const [readError, setReadError] = useState<string | null>(null);
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [open, setOpen] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);   // 방금 한 처리의 결과(출처 동의 단계 포함)
    const [detailId, setDetailId] = useState<string | null>(null);   // 자세히 보기 창에 띄운 신청
    const [counts, setCounts] = useState<ReturnType<typeof statusCounts> | null>(null);   // 보기와 상관없이 전체 상태별 건수
    const [todoN, setTodoN] = useState(0);   // «할 것» 목록·메뉴 숫자와 같은 기준: 새 신청 + 처리하지 않은 철회 요청
    const [countsFailed, setCountsFailed] = useState(false);
    const [days, setDays] = useState(DAYS_PAGE);
    const detail = rows?.find(r => r.id === detailId) || null;

    const load = useCallback(async () => {
        let q = supabase.from("partner_agreements").select("*, orgs(name)").order("created_at", { ascending: false }).limit(200);
        if (query) q = q.or(["org_name", "official_url", "insta_handle", "contact_name"].map(c => `${c}.ilike.%${query}%`).join(","));
        else if (filter === "todo") q = q.or("status.eq.new,and(withdraw_requested_at.not.is.null,status.neq.withdrawn)");
        const [{ data, error }, all] = await Promise.all([q, supabase.from("partner_agreements").select("status,withdraw_requested_at").limit(2000)]);
        setReadError(error ? error.message : null);
        if (!error) setError(null);
        setRows((data || []) as Agreement[]);
        setCountsFailed(!!all.error);
        if (!all.error) {
            setCounts(statusCounts(all.data || []));
            setTodoN((all.data || []).filter(r => r.status === "new" || (r.withdraw_requested_at && r.status !== "withdrawn")).length);
        }
    }, [filter, query]);

    useEffect(() => { load(); }, [load]);

    // 처리한 뒤에는 목록과 함께 메뉴의 대기 숫자도 다시 읽는다 (운영자 2026-11-28 «협약이 완료되면 숫자1 지워져야 함»)
    const { reload: reloadCounts } = useAdmin();
    const refresh = useCallback(() => { load(); reloadCounts(); }, [load, reloadCounts]);

    const setStatus = async (a: Agreement, status: "rejected" | "new") => {
        const { data, error } = await supabase.from("partner_agreements")
            .update({ status, admin_note: notes[a.id] ?? a.admin_note, handled_at: status === "new" ? null : new Date().toISOString() })
            .eq("id", a.id).select("id");
        if (error || !data?.length) { setError(error?.message || "저장하지 못했습니다(권한 확인)"); return; }
        refresh();
    };

    /** 철회 처리: 신청은 withdrawn, 연결한 단체의 협약 표시를 푼다 */
    const withdraw = async (a: Agreement) => {
        if (!window.confirm(`«${a.org_name}» 협약을 철회 처리할까요? 연결한 단체의 협약 표시를 지웁니다. 단체 행사 정보 내리기는 따로 해야 합니다.`)) return;
        if (a.org_id) {
            const { data: org } = await supabase.from("orgs").select("partner_since").eq("id", a.org_id).maybeSingle();
            const o = await supabase.from("orgs").update({ partner_since: null }).eq("id", a.org_id).select("id");
            if (o.error || !o.data?.length) { setError(`단체 협약 표시 풀기 실패: ${o.error?.message || "권한"}`); return; }
            const noteErr = await appendOrgNote(a.org_id, `${org?.partner_since ? org.partner_since + "~" : ""}${todayKST()} 철회(신청 ${a.id.slice(0, 8)})`);
            if (noteErr) { setError(`단체 메모 저장 실패: ${noteErr}`); return; }
        }
        const { data, error } = await supabase.from("partner_agreements")
            .update({ status: "withdrawn", handled_at: new Date().toISOString(), admin_note: notes[a.id] ?? a.admin_note })
            .eq("id", a.id).select("id");
        if (error || !data?.length) { setError(error?.message || "저장하지 못했습니다(권한 확인)"); return; }
        setNotice(`«${a.org_name}» 협약을 철회 처리했습니다. ${await switchConsent(a, "withdrawn")}`);
        refresh();
    };

    const groups = rows ? groupByAgreementDay(rows) : [];
    const openDetail = (id: string) => { setError(null); setDetailId(id); };
    const closeDetail = () => { setDetailId(null); setOpen(null); setError(null); };

    return (
        <div>
            <PageHead title="협약 신청" desc="공식 누리집·SNS로 확인한 뒤 «협약 확인»을 누르면 그 계정이 상시 동의로 바뀝니다."
                help={<ul className="m-0 list-disc space-y-1 pl-4">
                    <li>파트너 안내 화면 맨 아래 «동의하고 파트너십 맺기»에서 단체가 보낸 정보 제공 협약 신청입니다. 공식 누리집·SNS로 단체를 확인한 뒤 단체에 연결해 «협약 확인»합니다.</li>
                    <li>확인하면 그 인스타 계정의 출처 동의 단계가 «상시 동의»로 바뀌어, 다음 정기 실행부터 그 계정 게시물이 동의 받은 것으로 처리됩니다.</li>
                    <li>철회 요청은 7일 안에 «철회 처리»하고 단체 행사 정보를 내립니다(출처 동의 단계는 «철회»로 바뀝니다).</li>
                    <li>목록은 날짜별로 묶습니다 — 처리한 신청은 처리한 날, 아직 처리 전이면 신청한 날.</li>
                </ul>} />
            <Tabs label="보기" value={consentTab ? "consents" : filter}
                onChange={k => { setConsentTab(k === "consents"); if (k !== "consents") { setFilter(k); setDays(DAYS_PAGE); } }}
                items={[
                    { key: "todo", label: "할 것", n: counts && todoN },
                    { key: "all", label: "전체", n: counts && counts.new + counts.confirmed + counts.rejected + counts.withdrawn },
                    { key: "consents", label: "댓글·DM 허락", n: consents?.length },
                ]} />
            {/* 운영자 2026-12-06 «협약완료된 전체에도 완료 건수를 표시해줘» — 보기와 상관없이 늘 보인다 */}
            <FilterBar>
                <p className="min-w-0 flex-1 basis-[300px] px-1 text-[14px] text-ink" role="status">
                    {countsFailed ? <span className="font-semibold text-bad">협약 완료 건수를 읽지 못했습니다.</span> : <>
                        <b>협약 완료 <span className="pica-num text-accent">{counts ? counts.confirmed : "…"}</span>곳</b>
                        {counts && <span className="text-ink-soft"> · 확인 대기 {counts.new} · 반려 {counts.rejected} · 철회 {counts.withdrawn}</span>}
                    </>}
                </p>
                {!consentTab && <SearchBox value={typed} onChange={setTyped} placeholder="신청 찾기: 이름·인스타·주소·담당자" />}
            </FilterBar>
            {error && !detail && <ErrorNote>처리하지 못했습니다: {error}</ErrorNote>}
            {notice && <div role="status"><InfoNote>{notice}</InfoNote></div>}
            {consentTab ? <CommentConsents rows={consents} setRows={setConsents} /> : <>
                {query && rows && !readError && <p className="mt-3 px-1 text-[13px] text-ink-soft" role="status">«{query}» 찾은 신청 {rows.length}건 — 할 것·전체 보기와 상관없이 모든 상태에서 찾았습니다.</p>}
                {readError ? <ErrorNote>협약 신청을 읽지 못했습니다: {readError}</ErrorNote> : rows === null ? <Loading /> : rows.length === 0 ? (
                    <Empty>{query ? "찾는 신청이 없습니다." : filter === "todo" ? "확인할 협약 신청이 없습니다." : "아직 협약 신청이 없습니다."}</Empty>
                ) : <>
                    {/* 날짜별 묶음(운영자 2026-12-06 «협약 날짜 별로 묶어서 보여줘»): 처리한 신청은 처리한 날, 처리 전은 신청한 날.
                        줄을 누르면 자세히 보기 창에서 신청 내용 전부를 보고 처리한다 (운영자 2026-11-28 «클릭하면 카드형태로 자세히 볼수 있어야 하는데. 클릭이 안됨») */}
                    {groups.slice(0, days).map(g => (
                        <section key={g.day} aria-label={`${mdw(g.day)} 협약 신청`}>
                            <SectionHead title={mdw(g.day)} sub={`${g.rows.length}건${g.confirmed ? ` · 협약 완료 ${g.confirmed}` : ""}`} />
                            <List>{g.rows.map(a => <AgreementRow key={a.id} a={a} onOpen={() => openDetail(a.id)} />)}</List>
                        </section>
                    ))}
                    <MoreButton left={groups.slice(days).reduce((n, g) => n + g.rows.length, 0)} onClick={() => setDays(days + DAYS_PAGE)} />
                </>}
            </>}
            <AdminModal opened={!!detail} onClose={closeDetail} title="협약 신청 자세히 보기">
                {detail && (() => {
                    const a = detail;
                    const rowsOf: [string, React.ReactNode][] = [
                        ["신청한 쪽", `${a.applicant_type ? APPLICANT_LABEL[a.applicant_type] : "구분 없음(11/28 이전 신청)"} · ${a.user_id ? "회원으로 보냄" : "로그인 없이 보냄"}`],
                        ["이름", a.org_name],
                        ["지역", a.region || "—"],
                        ["활동 분야", a.fields?.length ? a.fields.join(" · ") : "고르지 않음"],
                        ["대표자", a.representative || "—"],
                        ["고유번호", a.reg_no || "—"],
                        ["공식 누리집·SNS", safeUrl(a.official_url) ? <a key="u" href={safeUrl(a.official_url)!} target="_blank" rel="noopener noreferrer" className={LINK}>{a.official_url}</a> : a.official_url],
                        ["인스타그램", agreementHandle(a) ? <a key="i" href={`https://www.instagram.com/${agreementHandle(a)}/`} target="_blank" rel="noopener noreferrer" className="pica-ig">@{agreementHandle(a)}</a> : "—"],
                        // 담당자 이름은 2026-12-01부터 받는다(운영자 «협약하는 사람 이름도»). 그 전 신청은 «—»
                        ["담당자(비공개)", <b key="c">{a.contact_name || "—"} · {a.contact_private}</b>],
                        ["연락처", a.contact_public || "—"],
                        ["이미지 사용", a.image_use === "yes" ? "포스터·사진 사용 동의" : "이미지 비동의(글만)"],
                        ["선택 항목", [a.extras?.monthly_report && "월간 정리 메일", a.extras?.grant_alerts && `지원사업 알림${a.extras.grant_profile ? `(${a.extras.grant_profile})` : ""}`].filter(Boolean).join(" · ") || "—"],
                        ["약관", termsLabel(a.terms_version)],
                        ["신청", `${dayTime(a.created_at)} · 번호 ${a.id.slice(0, 8)}`],
                        ["처리", a.handled_at ? `${STATUS_LABEL[a.status]} ${dayTime(a.handled_at)}` : "아직 처리 전"],
                        ...(a.withdraw_requested_at ? [["철회 요청", dayTime(a.withdraw_requested_at)] as [string, React.ReactNode]] : []),
                        ["연결한 단체", a.org_id ? <Link key="o" href={`/orgs/${a.org_id}`} target="_blank" className={LINK}>{a.orgs?.name || "단체 페이지"}</Link> : "—"],
                    ];
                    return (
                        <div className="grid gap-3">
                            <div className="flex flex-wrap items-center gap-1.5"><StatusPills a={a} /></div>
                            <dl className="m-0 grid grid-cols-[6.5rem_minmax(0,1fr)] sm:grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[14px]">
                                {rowsOf.map(([k, v]) => (
                                    <div key={k} className="contents">
                                        <dt className="text-[12.5px] font-semibold text-ink-soft">{k}</dt>
                                        <dd className="m-0 text-ink [overflow-wrap:anywhere]">{v}</dd>
                                    </div>
                                ))}
                            </dl>
                            <Textarea
                                size="xs" autosize minRows={2} label="처리 메모(관리자만 봄)" placeholder="확인한 근거, 연락한 날 등"
                                value={notes[a.id] ?? a.admin_note ?? ""}
                                onChange={e => { const v = e.currentTarget.value; setNotes(n => ({ ...n, [a.id]: v })); }}
                            />
                            <div className="flex flex-wrap items-center gap-2">
                                {a.status === "new" && <Button size="xs" radius="xl" variant={open === a.id ? "default" : "filled"} onClick={() => setOpen(open === a.id ? null : a.id)}>협약 확인…</Button>}
                                {a.status === "new" && <Button size="xs" radius="xl" color="red" variant="light" onClick={() => setStatus(a, "rejected")}>반려</Button>}
                                {a.status === "rejected" && <Button size="xs" radius="xl" color="gray" variant="subtle" onClick={() => setStatus(a, "new")}>다시 열기</Button>}
                                {(a.status === "confirmed" || (a.status === "new" && a.withdraw_requested_at)) && (
                                    <Button size="xs" radius="xl" color="red" variant={a.withdraw_requested_at ? "light" : "subtle"} onClick={() => withdraw(a)}>철회 처리</Button>
                                )}
                            </div>
                            {/* 누른 단추 바로 아래에 적는다(창이 길어 맨 위에 적으면 보이지 않는다) */}
                            {error && <ErrorNote className="">처리하지 못했습니다: {error}</ErrorNote>}
                            {open === a.id && a.status === "new" && (
                                <ConfirmBox a={a} note={notes[a.id] ?? ""} onError={setError} onDone={(m) => { setOpen(null); setDetailId(null); setNotice(m); refresh(); }} />
                            )}
                        </div>
                    );
                })()}
            </AdminModal>
        </div>
    );
}
