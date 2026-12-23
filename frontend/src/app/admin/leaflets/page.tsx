"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button, Checkbox, TextInput, Textarea } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { dayTime, mdw } from "@/lib/adminTime";
import { useAdmin } from "@/components/admin/AdminShell";
import { AdminModal, Empty, ErrorNote, Inset, List, Loading, MoreButton, PageHead, Pill, ResultLine, Row, Tabs, useNotice, type Tone } from "@/components/admin/ui";
import { GN_REGIONS, regionFromText } from "@/lib/regions";
import { EventFields, checkEvent, eventColumns, type EventDraft } from "@/components/admin/EventFields";
import { leafletSource, RIGHTS_CHECKS, RIGHTS_VERSION } from "@/lib/leaflets";
import { shrink } from "@/app/tip/leaflet/LeafletForm";

// 리플렛 제출 검토·등록 (specs/013). 클로드 예약작업이 읽은 칸(ai_result)과 단체가 적은 칸(given)을 보고 운영자가 고쳐 등록한다.
// 공개는 이 화면의 «등록»으로만(헌장 I — 운영자 확인이 검증). 공식 안내 주소가 있으면 원본으로 잇고, 출처는 «단체 제공 · 단체 이름»
// 포스터: 리플렛·포스터 «파일»만 공개 버킷(event-images)으로 복사해 쓴다. 휴대폰 사진은 포스터로 쓰지 않는다(운영자 11/26)
// 카카오톡 채널(specs/017): 챗봇으로 들어온 것(kakao_bot)과 운영자가 1:1 채팅에서 옮겨 올린 것(kakao_chat)도 같은 목록에 온다.
//   카카오로 받은 사진은 휴대폰 사진(photo)으로 다뤄 포스터로 쓰지 않는다. 글만 온 제보는 이미지 없이 글(«더 알려 준 것»)을 보고 칸을 채운다
// 2026-12-24 관리자 화면 통일: 신고·협약과 같은 짜임(탭 → 줄 목록 → 누르면 창). 적던 값(drafts·notes)은 화면이 갖고 있어 창을 닫아도 남는다
type Field = { raw?: string | null; value?: string | null; confidence?: "high" | "low" | "none" };
type Sub = {
    id: string; user_id: string; image_path: string | null; image_kind: "file" | "photo"; official_url: string | null; group_name: string | null;
    given: Record<string, string>; note: string | null; rights_version: string; ai_result: (Record<string, Field> & { date_start?: string | null; date_end?: string | null; error?: string; personal_info_visible?: boolean; venue_match?: VenueMatch | null; genre?: GenreGuess | null }) | null;
    status: "uploaded" | "read" | "published" | "rejected"; admin_note: string | null; event_id: string | null; created_at: string;
    channel: "web" | "kakao_bot" | "kakao_chat";
};
/** 읽은 장소 글자를 확인된 장소 목록(venues)과 맞춘 결과(collector leaflet_queue.match_venue, 11/27 검증에서 더함) */
type VenueMatch = { venue_id: string; name: string; region: string };
type Draft = EventDraft & { group_name: string; use_poster: boolean };
/** 읽은 장르 낱말로 규칙이 정한 분야·세부 갈래(collector leaflet_queue.guess_genre, 운영자 11/28 «장르 연극인건 못읽었어?»). 애매하면 비어 있다 */
type GenreGuess = { category: string | null; subcategory: string | null; evidence?: string };

const CHANNEL = { web: "사이트", kakao_bot: "카카오 챗봇", kakao_chat: "카카오 채팅(운영자가 옮김)" } as const;
// 색의 뜻: 운영자가 정할 것 = warn, 정상·결정 = ok, 기다리는 것·끝난 것 = plain
const STATUS: Record<Sub["status"], { label: string; tone: Tone }> = { uploaded: { label: "읽기 전", tone: "plain" }, read: { label: "읽음", tone: "warn" }, published: { label: "등록함", tone: "ok" }, rejected: { label: "반영 안 함", tone: "plain" } };
/** 읽은 칸·단체가 적은 칸의 우리말 이름(저장하는 이름은 그대로) */
const FIELD_LABEL: Record<string, string> = { title: "제목", genre_text: "장르", date_text: "날짜", time_text: "시각", venue: "장소", price_text: "요금", booking_text: "예매", organizer: "주최" };
const LIMIT = 100;   // 한 번에 읽는 건수
const PAGE = 30;
const LINK = "font-semibold text-accent [overflow-wrap:anywhere]";
const v = (f?: Field) => (f && f.confidence !== "none" ? f.value ?? "" : "");

function draftOf(s: Sub): Draft {
    const a = s.ai_result || {};
    const regionHint = v(a.region_hint as Field);
    return {
        group_name: s.group_name || v(a.organizer as Field),
        title: s.given.title || v(a.title as Field),
        // 분야·세부 갈래: 규칙이 정했으면 미리 고른다(운영자가 바꿀 수 있다)
        category: a.genre?.category ?? "",
        subcategory: (a.genre?.category && a.genre?.subcategory) || "",
        // 지역: 포스터에 인쇄된 시·군을 먼저, 없으면 장소 목록에서 찾은 장소의 지역(포스터에 지역 이름이 없는 일이 많다 — 11/27 검증 12건 중 3건)
        region: regionFromText(regionHint) ?? (GN_REGIONS.find(r => r === a.venue_match?.region) ?? ""),
        venue: s.given.venue || v(a.venue as Field),
        date_start: (a.date_start as string) || "",
        date_end: (a.date_end as string) || (a.date_start as string) || "",
        price_info: v(a.price_text as Field),
        is_free: /무료/.test(v(a.price_text as Field)),
        original_url: s.official_url || (/^https?:\/\//.test(v(a.booking_url as Field)) ? v(a.booking_url as Field) : ""),
        description: s.note || "",
        // 휴대폰 사진, 개인 연락처가 보이는 이미지는 포스터로 쓰지 않는다(운영자 11/26, FR-042)
        use_poster: s.image_kind === "file" && !s.ai_result?.personal_info_visible,
    };
}

const kindLabel = (s: Sub) => !s.image_path && s.channel === "kakao_bot" && !s.ai_result?.error ? "글만 보냄" : s.image_kind === "file" ? "리플렛·포스터 파일" : "휴대폰 사진(포스터로 안 씀)";
const nameOf = (s: Sub) => s.group_name || v(s.ai_result?.organizer) || "단체 이름 없음";

/** 카카오톡 채널 1:1 채팅으로 받은 사진을 운영자가 옮겨 올린다(specs/017, 챗봇이 아닌 길). 저장은 013과 같은 버킷·표, channel=kakao_chat */
function KakaoChatUpload({ onDone }: { onDone: () => void }) {
    const [open, setOpen] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [group, setGroup] = useState("");
    const [note, setNote] = useState("");
    const [consent, setConsent] = useState(false);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const notice = useNotice();
    const send = async () => {
        if (!file || !group.trim() || !consent) { setError("사진·단체 이름·동의 확인을 채워 주세요"); return; }
        setError(""); setBusy(true);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) throw new Error("로그인이 필요합니다");
            const blob = await shrink(file);
            const id = crypto.randomUUID();
            const path = `${session.user.id}/${id}.jpg`;
            const up = await supabase.storage.from("leaflets").upload(path, blob, { contentType: "image/jpeg", upsert: false });
            if (up.error) throw new Error(up.error.message);
            const { error } = await supabase.from("leaflet_submissions").insert({
                id, user_id: session.user.id, channel: "kakao_chat", image_path: path, image_kind: "photo",
                group_name: group.trim().slice(0, 80), note: note.trim().slice(0, 1000) || null, given: {},
                rights_version: `chat-${RIGHTS_VERSION}`,
            });
            if (error) throw new Error(error.message);
            setFile(null); setGroup(""); setNote(""); setConsent(false);
            setOpen(false);
            notice.ok("올렸습니다 — 예약작업이 읽으면 «읽음»으로 바뀝니다");
            onDone();
        } catch (e) {
            setError(`올리지 못했습니다: ${e instanceof Error ? e.message : ""}`);
        } finally {
            setBusy(false);
        }
    };
    return <>
        <Button size="xs" radius="xl" variant="default" onClick={() => setOpen(true)}>카카오톡 채팅으로 받은 사진 올리기</Button>
        <AdminModal opened={open} onClose={() => setOpen(false)} title="카카오톡 채널 1:1 채팅으로 받은 사진 옮겨 올리기">
            <div className="grid gap-3">
                <p className="text-[13px] leading-relaxed text-ink-soft">채팅에서 사진을 내려받아 고릅니다. 카카오로 받은 사진은 포스터로 쓰지 않습니다(휴대폰 사진과 같음). 보낸 사람의 카카오 이름·전화번호는 적지 않습니다.</p>
                <input type="file" accept="image/*" aria-label="사진 고르기" className="w-full min-w-0 text-[13.5px] text-ink-soft file:mr-3 file:rounded-full file:border file:border-solid file:border-line file:bg-card file:px-3 file:py-1.5 file:text-[13px] file:font-semibold file:text-ink" onChange={e => setFile(e.currentTarget.files?.[0] ?? null)} />
                {file && <p className="-mt-2 text-[12.5px] text-ink-soft">고른 사진: {file.name}</p>}
                <TextInput label="단체 이름" value={group} onChange={e => setGroup(e.currentTarget.value)} maxLength={80} />
                <Textarea label="채팅에 함께 온 글(행사 내용만, 연락처는 빼고)" value={note} autosize minRows={2} onChange={e => setNote(e.currentTarget.value)} maxLength={1000} />
                <Checkbox label={`채팅에서 권리 확인 두 문장(«${RIGHTS_CHECKS[0].slice(0, 18)}…» 등, ${RIGHTS_VERSION})을 보내고 «동의» 답을 받았습니다`} checked={consent} onChange={e => setConsent(e.currentTarget.checked)} />
                {error && <ErrorNote className="">{error}</ErrorNote>}
                <div className="flex flex-wrap gap-2">
                    <Button size="xs" radius="xl" loading={busy} onClick={send}>올리기</Button>
                    <Button size="xs" radius="xl" variant="subtle" color="gray" onClick={() => setOpen(false)}>닫기</Button>
                </div>
            </div>
        </AdminModal>
    </>;
}

/** 상태. 예약작업이 읽다가 실패한 것은 «읽음»이 아니라 «읽지 못함»으로 */
function StatusPill({ s }: { s: Sub }) {
    const st = s.status === "read" && s.ai_result?.error ? { label: "읽지 못함", tone: "bad" as const } : STATUS[s.status];
    return <Pill tone={st.tone}>{st.label}</Pill>;
}

/** 목록의 제출 한 줄: 작은 이미지 | 단체 이름·상태·읽은 제목과 날짜·장소 | 받은 때 */
function LeafletRow({ s, url, onOpen }: { s: Sub; url?: string; onOpen: () => void }) {
    const a = s.ai_result || {};
    const start = (a.date_start as string) || "", end = (a.date_end as string) || "";
    const read = [
        s.given.title || v(a.title as Field),
        start && `${mdw(start)}${end && end !== start ? ` ~ ${mdw(end)}` : ""}`,
        s.given.venue || v(a.venue as Field),
    ].filter(Boolean).join(" · ");
    return (
        <Row onOpen={onOpen} title={nameOf(s)} titleLabel={`${nameOf(s)} 리플렛 자세히 보기`}
            left={url
                ? <img src={url} alt="" className="h-20 w-16 rounded-lg bg-soft object-cover" />
                : <span className="flex h-20 w-16 items-center justify-center rounded-lg bg-soft px-1 text-center text-[11.5px] leading-tight text-ink-soft">{s.image_path ? "이미지 못 읽음" : "이미지 없음"}</span>}
            badges={<StatusPill s={s} />}
            meta={<>
                {read && <span className="block text-ink">{read}</span>}
                <span className="block">{CHANNEL[s.channel]} · {kindLabel(s)}</span>
            </>}
            body={!read && s.note ? s.note : undefined}
            right={<>
                <span className="pica-num text-[12.5px] text-ink-soft">{dayTime(s.created_at)}</span>
                <Button size="xs" radius="xl" variant="default" className="ml-auto sm:ml-0" onClick={onOpen}>자세히 보기</Button>
            </>} />
    );
}

/** 자세히 창 왼쪽: 이미지와 읽은 내용 */
function LeafletSource({ s, url }: { s: Sub; url?: string }) {
    const a = s.ai_result || {};
    const raws = Object.keys(FIELD_LABEL).map(k => ({ k, f: a[k] as Field | undefined })).filter(x => x.f?.raw);
    return (
        <div className="grid content-start gap-2 text-[13.5px] text-ink [overflow-wrap:anywhere]">
            {url
                ? <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={`${s.group_name ?? ""} 리플렛`} className="max-h-[520px] max-w-full rounded-[10px] border border-line" /></a>
                : <Inset className="text-ink-soft">{s.channel === "kakao_bot" && !a.error ? "사진 없이 글로 받은 제보(아래 «더 알려 준 것»)" : "이미지 없음(1년이 지나 지웠거나 못 읽음)"}</Inset>}
            {s.official_url && <p><span className="text-ink-soft">공식 안내 </span><a href={s.official_url} target="_blank" rel="noopener noreferrer" className={LINK}>{s.official_url}</a></p>}
            {Object.keys(s.given).length > 0 && <p><span className="text-ink-soft">단체가 적은 것 </span>{Object.entries(s.given).map(([k, x]) => `${FIELD_LABEL[k] || k} «${x}»`).join(" · ")}</p>}
            {s.note && <p><span className="text-ink-soft">더 알려 준 것 </span>{s.note}</p>}
            {a.error && <ErrorNote className="">읽지 못함: {String(a.error)}</ErrorNote>}
            {s.ai_result && !a.error && (
                <Inset>
                    <b className="text-[12.5px]">이미지에서 읽은 글자</b>
                    {raws.length ? (
                        <dl className="m-0 mt-1 grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2 gap-y-0.5">
                            {raws.map(({ k, f }) => <div key={k} className="contents"><dt className="text-ink-soft">{FIELD_LABEL[k]}</dt><dd className="m-0">{f!.raw}{f!.confidence === "low" && <span className="font-semibold text-warn"> (확신 낮음)</span>}</dd></div>)}
                        </dl>
                    ) : <span className="text-ink-soft"> 없음</span>}
                </Inset>
            )}
            {s.ai_result?.genre?.category && (
                <p className="text-[12.5px] text-ink-soft">분야·갈래를 미리 골랐습니다: {s.ai_result.genre.category}{s.ai_result.genre.subcategory ? ` · ${s.ai_result.genre.subcategory}` : ""} ({s.ai_result.genre.evidence})</p>
            )}
            {s.ai_result?.venue_match && (
                <p className="text-[12.5px] text-ink-soft">장소 목록에서 찾음: {s.ai_result.venue_match.name} ({s.ai_result.venue_match.region}) — 포스터에 지역이 없으면 이 지역을 미리 채웁니다</p>
            )}
        </div>
    );
}

export default function AdminLeafletsPage() {
    const [filter, setFilter] = useState<"todo" | "all">("todo");
    const [rows, setRows] = useState<Sub[] | null>(null);
    const [urls, setUrls] = useState<Record<string, string>>({});
    const [drafts, setDrafts] = useState<Record<string, Draft>>({});
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [msg, setMsg] = useState<Record<string, string>>({});   // 등록·반영 안 함이 안 된 까닭(제출마다)
    const [busy, setBusy] = useState<string | null>(null);
    const [openId, setOpenId] = useState<string | null>(null);
    const [shown, setShown] = useState(PAGE);
    const [readError, setReadError] = useState<string | null>(null);
    const notice = useNotice();

    const load = useCallback(async () => {
        let q = supabase.from("leaflet_submissions").select("*").order("created_at", { ascending: false }).limit(LIMIT);
        if (filter === "todo") q = q.in("status", ["uploaded", "read"]);
        const { data, error } = await q;
        setReadError(error ? error.message : null);
        if (error) { setRows([]); return; }
        const list = (data || []) as Sub[];
        setRows(list);
        setDrafts(d => ({ ...d, ...Object.fromEntries(list.map(s => [s.id, d[s.id] ?? draftOf(s)])) }));
        const signed: Record<string, string> = {};
        for (const s of list) {
            if (!s.image_path) continue;
            const { data: u } = await supabase.storage.from("leaflets").createSignedUrl(s.image_path, 3600);
            if (u?.signedUrl) signed[s.id] = u.signedUrl;
        }
        setUrls(signed);
    }, [filter]);
    useEffect(() => { load(); }, [load]);

    // 처리한 뒤에는 목록과 함께 메뉴의 대기 숫자도 다시 읽는다 (운영자 2026-11-28 «협약이 완료되면 숫자1 지워져야 함»)
    const { counts, reload: reloadCounts } = useAdmin();
    const refresh = useCallback(() => { load(); reloadCounts(); }, [load, reloadCounts]);

    const setD = (id: string, k: keyof Draft, value: string | boolean) => setDrafts(d => ({ ...d, [id]: { ...d[id], [k]: value } }));

    const register = async (s: Sub) => {
        const d = drafts[s.id];
        const missing = [...(d.group_name.trim() ? [] : ["단체 이름"]), ...checkEvent(d)];
        if (missing.length) { setMsg(m => ({ ...m, [s.id]: `${missing.join(" · ")}을(를) 확인해 주세요` })); return; }
        setMsg(m => ({ ...m, [s.id]: "" }));
        let poster = "";
        if (d.use_poster && s.image_kind === "file" && !s.ai_result?.personal_info_visible && s.image_path) {
            const { data: blob } = await supabase.storage.from("leaflets").download(s.image_path);
            if (blob) {
                const path = `leaflets/${s.id}.jpg`;
                const up = await supabase.storage.from("event-images").upload(path, blob, { contentType: "image/jpeg", upsert: true, cacheControl: "86400" });
                if (!up.error) poster = supabase.storage.from("event-images").getPublicUrl(path).data.publicUrl;
            }
            if (!poster) { setMsg(m => ({ ...m, [s.id]: "포스터를 옮기지 못했습니다(포스터 없이 하려면 체크를 끄세요)" })); return; }
        }
        const { data: ev, error } = await supabase.from("events").insert({
            ...eventColumns(d),
            ...(d.subcategory ? { subcategory_by: "admin", subcategory_pending: false, subcategory_evidence: "운영자 확정" } : {}),
            poster_image_url: poster || null, source: leafletSource(d.group_name),
            status: "PUBLISHED", published_at: new Date().toISOString(),
        }).select("id").single();
        if (error || !ev) { setMsg(m => ({ ...m, [s.id]: `등록하지 못했습니다: ${error?.message ?? ""}` })); return; }
        const { error: closeError } = await supabase.from("leaflet_submissions").update({ status: "published", event_id: ev.id, group_name: d.group_name.trim().slice(0, 80), handled_at: new Date().toISOString() }).eq("id", s.id);
        if (closeError) {
            const text = `행사는 공개됐지만 제출 상태를 바꾸지 못했습니다: ${closeError.message}. 다시 등록하면 같은 행사가 두 번 공개됩니다.`;
            setMsg(m => ({ ...m, [s.id]: text }));
            notice.bad(`${nameOf(s)} — ${text}`);
        } else notice.ok(`등록했습니다: ${d.title}`);
        setOpenId(cur => cur === s.id ? null : cur);   // 그사이 연 다른 제출의 창은 닫지 않는다
        refresh();
    };
    const publish = async (s: Sub) => {
        setBusy(s.id);
        try { await register(s); } finally { setBusy(cur => cur === s.id ? null : cur); }
    };

    const reject = async (s: Sub) => {
        const { error } = await supabase.from("leaflet_submissions").update({ status: "rejected", admin_note: notes[s.id] || null, handled_at: new Date().toISOString() }).eq("id", s.id);
        if (error) { setMsg(m => ({ ...m, [s.id]: `반영 안 함으로 저장하지 못했습니다: ${error.message}` })); return; }
        notice.ok(`«반영 안 함»으로 저장했습니다: ${nameOf(s)}`);
        setOpenId(cur => cur === s.id ? null : cur);   // 그사이 연 다른 제출의 창은 닫지 않는다
        refresh();
    };

    const todo = counts?.errors.some(e => e.startsWith("리플렛:")) ? null : counts?.items.find(i => i.key === "leaflets");
    const open = rows?.find(s => s.id === openId) || null;
    const d = open ? drafts[open.id] : undefined;

    return (
        <div>
            <PageHead title="리플렛" desc="이미지와 맞춰 보고 등록하면 바로 공개됩니다."
                help="단체가 사이트와 카카오톡 채널로 올린 리플렛입니다. 클로드 예약작업이 글자를 읽어 칸을 채우면 «읽음»으로 바뀝니다. 이미지와 맞춰 보고 고친 뒤 등록합니다. 적혀 있지 않은 것은 채우지 않습니다."
                right={<KakaoChatUpload onDone={load} />} />
            <Tabs label="보기" value={filter} onChange={k => { setFilter(k); setShown(PAGE); }}
                items={[{ key: "todo", label: "처리할 것", n: todo?.count }, { key: "all", label: "전체" }]} />
            {readError ? <ErrorNote>리플렛을 읽지 못했습니다: {readError}</ErrorNote> : rows === null ? <Loading /> : rows.length === 0 ? (
                <Empty>{filter === "todo" ? "처리할 리플렛이 없습니다." : "아직 받은 리플렛이 없습니다."}</Empty>
            ) : <>
                <ResultLine total={rows.length} shown={Math.min(shown, rows.length)} right={rows.length >= LIMIT ? `최근 ${LIMIT}건까지만 읽습니다` : undefined} />
                <List>{rows.slice(0, shown).map(s => <LeafletRow key={s.id} s={s} url={urls[s.id]} onOpen={() => setOpenId(s.id)} />)}</List>
                <MoreButton left={rows.length - shown} onClick={() => setShown(shown + PAGE)} />
            </>}

            <AdminModal opened={!!open} onClose={() => setOpenId(null)} size="xl" title={open ? `${nameOf(open)} — 리플렛` : "리플렛"}>
                {open && <>
                    <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink-soft">
                        <StatusPill s={open} />
                        <span>{CHANNEL[open.channel]} · {kindLabel(open)} · 받음 {dayTime(open.created_at)} · 권리 확인 {open.rights_version}</span>
                    </div>
                    <div className="grid gap-5 md:grid-cols-2">
                        <LeafletSource s={open} url={urls[open.id]} />
                        {d && open.status !== "published" && open.status !== "rejected" ? (
                            <div className="grid content-start gap-2">
                                <TextInput label="단체 이름(출처 «단체 제공 · 이름»)" value={d.group_name} onChange={e => setD(open.id, "group_name", e.currentTarget.value)} />
                                <EventFields value={d} onChange={next => setDrafts(x => ({ ...x, [open.id]: { ...x[open.id], ...next } }))}
                                    urlNote={!open.official_url && d.original_url ? "단체가 적은 주소가 아니라 리플렛에 인쇄된 예매 주소로 채웠습니다. 열리는지 눌러 확인해 주세요." : "없으면 비워 둡니다(출처는 «단체 제공»으로 표시)."}
                                    descriptionLabel="상세 안내(이미지에 적힌 글·단체가 준 글만)" />
                                <Checkbox label={open.ai_result?.personal_info_visible ? "이 이미지를 포스터로 쓰기 — 개인 연락처가 보여 쓸 수 없음(단체에 번호 없는 판을 요청)" : "이 이미지를 포스터로 쓰기"}
                                    disabled={open.image_kind !== "file" || !!open.ai_result?.personal_info_visible}
                                    checked={d.use_poster && open.image_kind === "file" && !open.ai_result?.personal_info_visible}
                                    onChange={e => setD(open.id, "use_poster", e.currentTarget.checked)} />
                                <TextInput label="메모(관리자만 봄)" description="반영하지 않을 때 이유를 적어 둡니다." value={notes[open.id] || ""}
                                    onChange={e => { const text = e.currentTarget.value; setNotes(n => ({ ...n, [open.id]: text })); }} />
                                {/* 누른 단추 바로 위에 적는다(양식이 길어 창 맨 위에 적으면 보이지 않는다) */}
                                {msg[open.id] && <ErrorNote className="">{msg[open.id]}</ErrorNote>}
                                <div className="mt-1 flex flex-wrap items-center gap-2">
                                    <Button size="xs" radius="xl" loading={busy === open.id} onClick={() => publish(open)}>등록</Button>
                                    <Button size="xs" radius="xl" variant="light" color="red" disabled={busy === open.id} onClick={() => reject(open)}>반영 안 함</Button>
                                </div>
                            </div>
                        ) : (
                            <div className="grid content-start gap-2 text-[13.5px] text-ink">
                                {open.event_id && <Link href={`/events/${open.event_id}`} className={LINK}>등록한 행사 보기</Link>}
                                {open.admin_note && <p>메모: {open.admin_note}</p>}
                            </div>
                        )}
                    </div>
                </>}
            </AdminModal>
        </div>
    );
}
