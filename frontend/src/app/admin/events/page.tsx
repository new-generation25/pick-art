"use client";

// 행사 › 찾기·고치기·숨김 (specs/019 A4). 공개·숨김 행사 전체에서 찾아 한 양식으로 고치고, 내릴 때는 지우지 않고 숨긴다.
// 자동화(중복 정리)가 숨긴 것도 «숨김»에 이유와 함께 보이고 되돌릴 수 있다. 되돌린 행사는 중복 정리가 다시 숨기지 않는다(keep_visible).
// 찾기는 DB에서 하고 50건씩 읽는다(공개 행사가 1,000건을 넘는다).
// 목록은 공개 판단과 같은 행사 카드 틀(specs/024)이고, 카드를 누르면 같은 화면 위에 자세히 보기 창이 열린다(새 탭을 열지 않는다)
// ?edit=<행사 id>&back=/events/<id>: 앱 행사 화면의 관리자 «수정»(운영자 2026-12-01)에서 온 것 — 그 행사로 «행사 고치기»를 바로 열고, 저장·닫기 뒤 그 화면으로 돌아간다

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, NativeSelect, TextInput } from "@mantine/core";
import { EyeOff, Pencil, Undo2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { GN_REGIONS } from "@/lib/regions";
import { CATEGORIES } from "@/lib/categories";
import { todayKST } from "@/lib/utils";
import { kstDay, md } from "@/lib/adminTime";
import { EventFields, checkEvent, eventColumns, type EventDraft } from "@/components/admin/EventFields";
import { AdminEventCard } from "@/components/admin/AdminEventCard";
import { AdminEventDetail, HIDDEN_BY, eventCardFields, type AdminEvent } from "@/components/admin/AdminEventDetail";
import { AdminModal, Empty, ErrorNote, FilterBar, Inset, Loading, MoreButton, PageHead, ResultLine, SearchBox, SelectPill, Tabs, useNotice } from "@/components/admin/ui";

type Ev = AdminEvent;
const COLS = "id,title,category,subcategory,region,venue,event_date_start,event_date_end,source,original_url,poster_image_url,price_info,is_free,description,insta_post_url,status,hidden_reason,hidden_by,hidden_at";
const PAGE = 50;
type When = "active" | "ended" | "all";
const HIDE_REASONS = ["같은 행사가 따로 있음(중복)", "취소·연기됨", "날짜·장소 정보가 틀림", "단체가 내려 달라고 함", "부산·경남 행사가 아님"];

function draftOf(e: Ev): EventDraft {
    return {
        title: e.title || "", category: e.category || "", subcategory: e.subcategory || "", region: e.region || "", venue: e.venue || "",
        date_start: e.event_date_start || "", date_end: e.event_date_end || "", price_info: e.price_info || "", is_free: !!e.is_free,
        original_url: e.original_url || "", description: e.description || "",
    };
}

export default function AdminEventsPage() {
    return <Suspense fallback={null}><AdminEvents /></Suspense>;
}

function AdminEvents() {
    const router = useRouter();
    const sp = useSearchParams();
    const tab = sp.get("tab") === "hidden" ? "hidden" : "published";
    const [q, setQ] = useState("");
    const [typed, setTyped] = useState("");
    const [region, setRegion] = useState("");
    const [category, setCategory] = useState("");
    const [span, setSpan] = useState<When>("active");
    const [rows, setRows] = useState<Ev[]>([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");   // 목록 읽기 실패. 처리 실패는 알림(notice)으로 — 자세히 창 위에서도 보인다
    const notice = useNotice();
    const [editing, setEditing] = useState<Ev | null>(null);
    const [draft, setDraft] = useState<EventDraft | null>(null);
    const [poster, setPoster] = useState("");
    const [formMsg, setFormMsg] = useState("");
    const [hiding, setHiding] = useState<string | null>(null);
    const [reason, setReason] = useState(HIDE_REASONS[0]);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const [detailId, setDetailId] = useState<string | null>(null);
    const editId = sp.get("edit");
    const backRaw = sp.get("back") || "";
    const back = /^\/events\/[0-9a-zA-Z-]+$/.test(backRaw) ? backRaw : "";   // 다른 곳으로 보내는 주소는 받지 않는다

    const fetchRows = useCallback(async (from: number) => {
        const today = todayKST();
        let qy = supabase.from("events").select(COLS, { count: "exact" }).eq("status", tab === "hidden" ? "HIDDEN" : "PUBLISHED");
        const text = q.replace(/[,()%*\\]/g, " ").trim();   // PostgREST or() 문법에 쓰이는 글자는 뺀다
        if (text) qy = qy.or(`title.ilike.%${text}%,venue.ilike.%${text}%,source.ilike.%${text}%`);
        if (region) qy = qy.eq("region", region);
        if (category) qy = qy.eq("category", category);
        if (tab === "published" && span === "active") qy = qy.gte("event_date_end", today);
        if (tab === "published" && span === "ended") qy = qy.lt("event_date_end", today);
        qy = tab === "hidden" ? qy.order("hidden_at", { ascending: false, nullsFirst: false })
            : qy.order("created_at", { ascending: false });   // 최신 등록순 (2026-12-01 운영자 «행사 목록 최신 등록순으로 바꿔»)
        return qy.order("id").range(from, from + PAGE - 1);
    }, [tab, q, region, category, span]);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const { data, count, error: err } = await fetchRows(0);
            if (cancelled) return;
            if (err) setError(`읽지 못했습니다: ${err.message}`); else setError("");
            setRows((data || []) as Ev[]); setTotal(count || 0); setLoading(false);
        })();
        return () => { cancelled = true; };
    }, [fetchRows]);

    const more = async () => {
        setBusy(true);
        const { data, error: err } = await fetchRows(rows.length);
        setBusy(false);
        if (err) { notice.bad(`더 읽지 못했습니다: ${err.message}`); return; }
        setRows(prev => [...prev, ...((data || []) as Ev[])]);
    };

    const openEdit = (e: Ev) => { setDetailId(null); setEditing(e); setDraft(draftOf(e)); setPoster(e.poster_image_url || ""); setFormMsg(""); setReason(HIDE_REASONS[0]); setNote(""); };

    // 앱 화면의 «수정»에서 왔으면 그 행사(공개·숨김 모두)를 읽어 고치기 창을 연다
    useEffect(() => {
        if (!editId) return;
        let cancelled = false;
        (async () => {
            const { data, error: err } = await supabase.from("events").select(COLS).eq("id", editId).maybeSingle();
            if (cancelled) return;
            if (err || !data) { notice.bad(`고칠 행사를 읽지 못했습니다: ${err?.message || "없는 행사"}`); return; }
            openEdit(data as Ev);
        })();
        return () => { cancelled = true; };
    }, [editId, notice]);

    const closeEdit = () => {
        setEditing(null);
        if (back) { router.push(back); router.refresh(); }
        else if (editId) router.replace(tab === "hidden" ? "/admin/events?tab=hidden" : "/admin/events", { scroll: false });
    };

    const saveEdit = async () => {
        if (!editing || !draft) return;
        const bad = checkEvent(draft);
        if (bad.length) { setFormMsg(`${bad.join(" · ")}을(를) 확인해 주세요.`); return; }
        if (poster && !/^https?:\/\//.test(poster)) { setFormMsg("포스터 주소는 http로 시작해야 합니다."); return; }
        setBusy(true);
        const patch: Record<string, unknown> = { ...eventColumns(draft), poster_image_url: poster.trim() || null, edited_at: new Date().toISOString() };
        // 세부 갈래를 운영자가 정했으면 «운영자 확정»으로 남겨 다음 자동 판정이 덮지 않게 한다(공개 화면의 관리자 버튼과 같은 값)
        if ((draft.subcategory || null) !== (editing.subcategory || null)) {
            Object.assign(patch, draft.subcategory
                ? { subcategory_by: "admin", subcategory_pending: false, subcategory_evidence: "운영자 확정" }
                : { subcategory_by: null, subcategory_pending: false, subcategory_evidence: null });
        }
        const { data, error: err } = await supabase.from("events").update(patch).eq("id", editing.id).select(COLS);
        setBusy(false);
        if (err || !data?.length) { setFormMsg(`저장하지 못했습니다: ${err?.message || "권한 확인"}`); return; }
        setRows(prev => prev.map(r => r.id === editing.id ? (data[0] as Ev) : r));
        closeEdit();
    };

    const hide = async (e: Ev): Promise<boolean> => {
        setBusy(true);
        const text = [reason, note.trim()].filter(Boolean).join(" — ").slice(0, 300);
        const { data, error: err } = await supabase.from("events")
            .update({ status: "HIDDEN", hidden_reason: text, hidden_by: "운영자", hidden_at: new Date().toISOString() })
            .eq("id", e.id).eq("status", "PUBLISHED").select("id");
        setBusy(false);
        if (err || !data?.length) { notice.bad(`숨기지 못했습니다: ${err?.message || "상태가 바뀜"}`); return false; }
        setRows(prev => prev.filter(r => r.id !== e.id)); setTotal(n => Math.max(0, n - 1)); setHiding(null); setNote(""); setDetailId(null);
        return true;
    };

    // 고치기 창의 «노출 안 하기»(운영자 2026-12-02 «사용자뷰에서 고침으로 들어가면 노출 안하기 버튼 추가»):
    // 위 «숨김»과 같은 값으로 내린다. 내린 뒤에는 «숨김» 목록으로 가서 바로 되돌릴 수 있게 한다(앱 상세는 숨긴 행사를 보여 주지 않는다)
    const hideFromEdit = async () => {
        if (!editing) return;
        if (!(await hide(editing))) { setFormMsg("노출 안 하기를 하지 못했습니다(이미 숨겨졌거나 권한 확인)."); return; }
        setEditing(null);
        router.replace("/admin/events?tab=hidden", { scroll: false });
    };

    const restore = async (e: Ev) => {
        setBusy(true);
        const { data, error: err } = await supabase.from("events")
            .update({ status: "PUBLISHED", keep_visible: true, hidden_reason: null, hidden_by: null, hidden_at: null })
            .eq("id", e.id).eq("status", "HIDDEN").select("id");
        setBusy(false);
        if (err || !data?.length) { notice.bad(`되돌리지 못했습니다: ${err?.message || "상태가 바뀜"}`); return; }
        setRows(prev => prev.filter(r => r.id !== e.id)); setTotal(n => Math.max(0, n - 1)); setDetailId(null);
    };

    // 카드와 자세히 보기 창이 같은 단추를 쓴다(운영자 «버튼의 종류만 다르게»)
    const buttons = (e: Ev) => tab === "published" ? (
        <>
            <Button size="xs" variant="default" onClick={() => openEdit(e)} leftSection={<Pencil size={13} aria-hidden />}>고치기</Button>
            <Button size="xs" variant="default" aria-expanded={hiding === e.id} onClick={() => { setHiding(hiding === e.id ? null : e.id); setReason(HIDE_REASONS[0]); setNote(""); }} leftSection={<EyeOff size={13} aria-hidden />}>숨김</Button>
        </>
    ) : (
        <Button size="xs" variant="default" disabled={busy} onClick={() => restore(e)} leftSection={<Undo2 size={13} aria-hidden />}>되돌리기</Button>
    );
    const hiddenLine = (e: Ev) => (
        <span className="block text-[13px] leading-relaxed text-ink">
            <b>숨긴 이유</b> {e.hidden_reason || "기록 없음"}<span className="text-ink-soft"> · {HIDDEN_BY[e.hidden_by || ""] || e.hidden_by || "누가 숨겼는지 기록 없음"}{e.hidden_at ? ` · ${md(kstDay(e.hidden_at))}` : ""}</span>
        </span>
    );
    // 숨기는 이유 칸: 카드·자세히 보기 창의 «숨김»과 고치기 창의 «노출 안 하기»가 같이 쓴다
    const reasonFields = (label: string) => (
        <>
            <NativeSelect size="xs" value={reason} onChange={ev => setReason(ev.currentTarget.value)} aria-label={label} data={HIDE_REASONS} />
            <TextInput size="xs" className="min-w-0 flex-1 basis-[180px]" placeholder="덧붙일 말(없어도 됨)" value={note} onChange={ev => setNote(ev.currentTarget.value)} maxLength={200} aria-label="덧붙일 말" />
        </>
    );
    const instaWarn = (e: Ev) => e.insta_post_url && <p className="mt-1.5 text-[12.5px] font-bold text-bad">이 행사는 피카 인스타그램에 소개한 게시물이 있습니다 — 게시물은 따로 내려야 합니다.</p>;
    const hideForm = (e: Ev) => (
        <div className="mt-1 basis-full" onClick={ev => ev.stopPropagation()}>
            <Inset>
                <div className="flex flex-wrap items-center gap-2">
                    {reasonFields("숨기는 이유")}
                    <span className="flex gap-1">
                        <Button size="xs" color="red" variant="light" disabled={busy} onClick={() => hide(e)}>숨기기</Button>
                        <Button size="xs" color="gray" variant="subtle" onClick={() => setHiding(null)}>취소</Button>
                    </span>
                </div>
                <p className="mt-1.5 text-[12.5px] text-ink-soft">지우지 않고 숨깁니다. «숨김»에서 언제든 되돌릴 수 있습니다.</p>
                {instaWarn(e)}
            </Inset>
        </div>
    );
    const detail = rows.find(r => r.id === detailId) || null;
    // 값이 그대로면 다시 읽을 것이 없다 — «찾는 중»만 켜 두지 않는다
    const search = () => { if (typed !== q) { setLoading(true); setQ(typed); } };

    return (
        <div>
            <PageHead title="행사 찾기·고치기" desc="고친 내용과 숨김은 공개 화면에 몇 분 안에 반영됩니다." />
            <Tabs label="행사 상태" value={tab} items={[{ key: "published", label: "공개" }, { key: "hidden", label: "숨김" }]}
                onChange={t => { if (t === tab) return; setLoading(true); router.replace(t === "hidden" ? "/admin/events?tab=hidden" : "/admin/events", { scroll: false }); }} />

            <FilterBar>
                <SearchBox value={typed} onChange={setTyped} onSubmit={search} placeholder="제목·장소·출처로 찾기" />
                <SelectPill label="지역" value={region} onChange={v => { setLoading(true); setRegion(v); }} options={[{ value: "", label: "지역 전체" }, ...GN_REGIONS.map(r => ({ value: r, label: r }))]} />
                <SelectPill label="분야" value={category} onChange={v => { setLoading(true); setCategory(v); }} options={[{ value: "", label: "분야 전체" }, ...CATEGORIES.map(c => ({ value: c as string, label: c }))]} />
                {tab === "published" && (
                    <SelectPill<When | ""> label="기간" value={span === "active" ? "" : span} onChange={v => { setLoading(true); setSpan(v || "active"); }}
                        options={[{ value: "", label: "진행 중·예정" }, { value: "ended", label: "끝난 것" }, { value: "all", label: "전체" }]} />
                )}
                <Button size="xs" h={36} onClick={search}>찾기</Button>
            </FilterBar>

            {loading ? <Loading>찾는 중…</Loading> : error ? <ErrorNote>{error}</ErrorNote> : <>
                <ResultLine total={total} shown={rows.length} right={tab === "hidden" && "숨긴 행사는 공개 화면에 나오지 않습니다"} />
                {rows.length === 0 && <Empty>조건에 맞는 행사가 없습니다.</Empty>}
                <div className="flex flex-col gap-3">
                    {rows.map(e => (
                        <AdminEventCard key={e.id} {...eventCardFields(e)} onOpen={() => setDetailId(e.id)}
                            status={tab === "hidden" ? hiddenLine(e) : undefined}
                            actions={buttons(e)} note={hiding === e.id ? hideForm(e) : undefined} />
                    ))}
                </div>
                <MoreButton left={total - rows.length} onClick={() => { if (!busy) more(); }} />
            </>}

            <AdminEventDetail ev={detail} onClose={() => { setDetailId(null); setHiding(null); }}>
                {detail && <>{buttons(detail)}{hiding === detail.id && hideForm(detail)}</>}
            </AdminEventDetail>

            <AdminModal opened={!!editing} onClose={closeEdit} title="행사 고치기">
                {editing && draft && (
                    <div className="flex flex-col gap-3">
                        <p className="text-[12.5px] leading-relaxed text-ink-soft">출처 «{editing.source || "없음"}» · 원본에서 확인한 내용만 고쳐 주세요. 추측한 날짜·장소·요금은 넣지 않습니다.</p>
                        <EventFields value={draft} onChange={setDraft} />
                        <TextInput label="포스터 그림 주소" value={poster} onChange={e => setPoster(e.currentTarget.value)} placeholder="https://" description="공식 출처의 원본 포스터 주소만. 비우면 글자 포스터로 보입니다." />
                        {editing.status === "PUBLISHED" && (
                            <Inset>
                                <p className="text-[14px] font-bold text-ink">노출 안 하기</p>
                                <p className="text-[12.5px] text-ink-soft">지우지 않고 공개 화면에서 내립니다. «행사 › 숨김»에서 언제든 되돌릴 수 있습니다.</p>
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                    {reasonFields("노출 안 하는 이유")}
                                    <Button size="xs" color="red" variant="light" loading={busy} onClick={hideFromEdit} leftSection={<EyeOff size={13} aria-hidden />}>노출 안 하기</Button>
                                </div>
                                {instaWarn(editing)}
                            </Inset>
                        )}
                        {formMsg && <ErrorNote className="">{formMsg}</ErrorNote>}
                        <div className="flex justify-end gap-2">
                            <Button size="xs" variant="default" onClick={closeEdit}>취소</Button>
                            <Button size="xs" loading={busy} onClick={saveEdit}>저장</Button>
                        </div>
                    </div>
                )}
            </AdminModal>
        </div>
    );
}
