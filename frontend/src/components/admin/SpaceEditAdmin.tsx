"use client";

// 공간 설문 › 고치기 (specs/036): 확인 링크 신청·보내기, 권한 끊기, 고친 기록과 되돌리기. 읽기·쓰기 모두 관리자 함수(admin_space_*)로 한다.
import { useState } from "react";
import { Button, TextInput } from "@mantine/core";
import { Copy } from "lucide-react";
import { Card, Empty, InfoNote, List, Pill, Row, SectionHead, SelectPill, useNotice } from "@/components/admin/ui";
import { dayTime } from "@/lib/adminTime";
import { refreshPublic } from "@/lib/refreshPublic";
import { SITE_URL } from "@/lib/site";
import { effectiveLabel, kstDay, spaceEditOpen, SPACE_EFFECTIVE } from "@/lib/privacyVersion";
import { FIELD_NAME, REJECT_REASONS } from "@/lib/spaceEdit";
import { supabase } from "@/lib/supabase";

type Line = { v: unknown; at: string } | null;
export type SpaceBoard = {
    requests: { id: string; venue_id: string; name: string; who: string | null; kind: "link" | "wrong"; status: "new" | "sent"; body: string | null; at: string; handle: string | null }[];
    links: { id: string; venue_id: string; name: string; handle: string; at: string; expires_at: string }[];
    /** 공간의 공식 계정과 같은 계정이 적힌 확인된 협약. ok = 그 계정이 신청한 사람의 것인지 운영자가 답한 것(답하지 않았으면 null), editor = 그 회원이 이미 가진 권한 */
    partners: { id: string; org: string; who: string | null; handle: string; at: string; ok: boolean | null; editor: "live" | "cut" | null; venue_id: string; name: string }[];
    editors: { id: string; venue_id: string; name: string; who: string | null; via: "partner" | "link"; at: string; ok: boolean }[];
    edits: { id: number; venue_id: string; name: string; address: string | null; who: string | null; by_admin: boolean; at: string; changes: { k: string; old: Line; new: Line }[]; reverts: number | null; reverted_at: string | null; seen_at: string | null }[];
};

export async function fetchSpaceBoard(): Promise<{ board: SpaceBoard | null; error: string }> {
    const { data, error } = await supabase.rpc("admin_space_board");
    return { board: error ? null : (data as SpaceBoard), error: error?.message || "" };
}

/** 운영자가 아직 답하지 않은 협약 계정(이미 권한을 얻었거나 끊은 회원은 묻지 않는다 — DB admin_space_todo 와 같다) */
const asks = (p: SpaceBoard["partners"][number]) => p.ok === null && p.editor === null;
/** «살펴볼 것»에 올릴 줄: 새 신청, 알려 준 것, 아직 보지 않은 고침(주소가 바뀌었으면 따로 적는다 — 지도 위치는 그대로라) */
export function spaceTodos(b: SpaceBoard | null): { key: string; nm: string; what: string; detail: string; badge: string }[] {
    if (!b) return [];
    const seen = new Map<string, { nm: string; keys: Set<string>; at: string }>();
    for (const e of b.edits) {
        if (e.seen_at) continue;
        const x = seen.get(e.venue_id) || { nm: e.name, keys: new Set<string>(), at: e.at };
        e.changes.forEach(c => x.keys.add(c.k));
        seen.set(e.venue_id, x);
    }
    const wait = new Map(b.partners.filter(asks).map(p => [p.id, p]));
    return [
        ...(wait.size ? [{ key: "partners", nm: `협약한 계정 ${wait.size}곳`, what: "협약에 적힌 인스타그램 계정이 신청한 분의 것이 맞는지 확인해 주세요. 확인한 곳만 신청 없이 바로 고칠 수 있습니다", detail: [...wait.values()].map(p => p.name).join(", "), badge: "계정 확인" }] : []),
        ...b.requests.filter(r => r.status === "new").map(r => ({ key: r.id, nm: r.name, what: r.kind === "link" ? "확인 링크를 신청했습니다" : r.body || "", detail: `${r.who || "이름 없음"} · ${dayTime(r.at)}`, badge: r.kind === "link" ? "링크 신청" : "다른 것이 다름" })),
        ...[...seen].map(([id, x]) => ({
            key: id, nm: x.nm, what: `공간이 직접 고쳤습니다: ${[...x.keys].map(k => FIELD_NAME[k] || k).join(", ")}`,
            detail: `${dayTime(x.at)}${x.keys.has("address") ? " · 지도 위치는 그대로이고, 주소가 좌표의 주소와 다르면 길찾기 단추가 숨습니다. 좌표를 확인해 주세요" : ""}`, badge: x.keys.has("address") ? "주소가 바뀜" : "직접 고침",
        })),
    ];
}

/** 공간이 지금 쓸 수 있는 날인가(시행일) — DM 글에 «며칠부터»를 적을지 가른다 */
const openNow = () => spaceEditOpen(kstDay(Date.now()));
const names = (l: Line): string[] => (((l?.v as { names?: string[] } | null)?.names) || []);
function show(k: string, l: Line): string {
    if (!l) return "(고치기 전 값)";
    if (l.v === null) return "(비움)";
    if (k === "photos") { const v = l.v as { names: string[]; entrance: string | null }; return `사진 ${v.names.length}장${v.entrance ? ", 입구 사진 있음" : ""}`; }
    if (k === "words") return (l.v as { title: string; text: string }[]).map(w => `${w.title}: ${w.text}`).join("\n");
    return Array.isArray(l.v) ? l.v.join("\n") : String(l.v);
}

/** 되돌리면 다시 보일 사진의 공개 사본을 비공개 원본에서 만든다(뺄 때 사본을 지웠으므로). 만들지 못한 장수를 돌려준다 */
async function restorePhotos(venueId: string, want: string[] | null): Promise<number> {
    const inv = await supabase.from("venue_survey_invites").select("token").eq("venue_id", venueId);
    const toks = ((inv.data || []) as { token: string }[]).map(x => x.token);
    const pick = () => supabase.from("venue_surveys").select("photos,public_photos").eq("photo_consent", true);
    const got = await Promise.all([pick().eq("venue_id", venueId), ...(toks.length ? [pick().in("invite_token", toks)] : [])]);
    const src = new Map<string, string>();   // 공개 이름 → 비공개 원본 경로
    for (const g of got) for (const s of (g.data || []) as { photos: string[] | null; public_photos: string[] | null }[]) (s.public_photos || []).forEach((n, i) => { if (n && s.photos?.[i]) src.set(n, s.photos[i]); });
    let failed = 0;
    for (const n of want ?? [...src.keys()]) {
        const { data } = await supabase.storage.from("venue-survey-photos").download(src.get(n) || `space/${n}`);
        if (!data) { failed++; continue; }
        const { error } = await supabase.storage.from("venue-photos").upload(n, data, { contentType: data.type || "image/jpeg", cacheControl: "86400" });
        if (error && !/exist|duplicate/i.test(error.message)) failed++;
    }
    return failed;
}

export function SpaceEditAdmin({ board, onChanged }: { board: SpaceBoard; onChanged: () => void }) {
    const notice = useNotice();
    const [busy, setBusy] = useState("");
    const [made, setMade] = useState<{ name: string; handle: string; url: string; until: string; open: boolean } | null>(null);   // 방금 만든 링크. 토큰은 이때 한 번만 온다
    const [q, setQ] = useState("");
    const [found, setFound] = useState<{ id: string; name: string; region: string | null }[] | null>(null);
    const [handle, setHandle] = useState("");

    const run = async (key: string, fn: string, args: Record<string, unknown>, done: string) => {
        setBusy(key);
        const { error } = await supabase.rpc(fn, args);
        setBusy("");
        if (error) notice.bad(`저장하지 못했습니다: ${error.message}`); else { notice.ok(done); onChanged(); }
    };
    const make = async (key: string, v: { id: string; name: string }, request: string | null, h: string | null) => {
        setBusy(key);
        const { data, error } = await supabase.rpc("admin_space_link", { p_venue: v.id, p_handle: h, p_request: request });
        setBusy("");
        if (error) {
            notice.bad(error.message.includes("handle_required") ? `${v.name}의 공식 인스타그램 계정을 모릅니다. 아래 «먼저 링크 만들기»에서 계정을 확인해 넣어 주세요.`
                : error.message.includes("handle_mismatch") ? `피카가 아는 공식 계정은 @${error.details}입니다. 그 계정으로만 보낼 수 있습니다.`
                : error.message.includes("space_closed") ? "공개 페이지가 없는 공간입니다." : `링크를 만들지 못했습니다: ${error.message}`);
            return;
        }
        const l = data as { token: string; handle: string; expires_at: string };
        setMade({ name: v.name, handle: l.handle, url: `${SITE_URL}/space-link/${l.token}`, until: l.expires_at, open: openNow() });
        onChanged();
    };
    const search = async () => {
        const { data, error } = await supabase.from("venues").select("id,name,region").eq("geo_status", "confirmed").ilike("name", `%${q.trim().replace(/[%_\\]/g, "")}%`).order("name").limit(20);
        if (error) notice.bad(`장소를 찾지 못했습니다: ${error.message}`); else setFound((data || []) as { id: string; name: string; region: string | null }[]);
    };
    const revert = async (e: SpaceBoard["edits"][number]) => {
        if (!window.confirm(`${e.name}의 ${dayTime(e.at)} 고침을 되돌릴까요?`)) return;
        setBusy(`e${e.id}`);
        const ph = e.changes.find(c => c.k === "photos");
        const { error } = await supabase.rpc("admin_space_revert", { p_edit: e.id });
        if (error) notice.bad(error.message.includes("changed_since") ? "그 뒤에 같은 칸을 또 고쳤습니다. 가장 최근 것부터 되돌려 주세요." : `되돌리지 못했습니다: ${error.message}`);
        else {
            // 되돌리기가 받아들여진 뒤에만 사진을 되살린다(거절됐는데 공간이 뺀 사진이 다시 공개되지 않게)
            const lost = ph ? await restorePhotos(e.venue_id, ph.old ? names(ph.old) : null) : 0;
            const drop = ph ? names(ph.new).filter(n => !names(ph.old).includes(n)) : [];
            if (drop.length && ph?.old) await supabase.storage.from("venue-photos").remove(drop);
            else if (drop.length) await supabase.storage.from("venue-photos").remove(drop.filter(n => /^[a-z0-9]{32}\.jpg$/.test(n)));
            await refreshPublic({ refresh: () => {} });
            if (lost) notice.bad(`되돌렸습니다. 다만 사진 ${lost}장은 원본을 찾지 못해 보이지 않습니다.`); else notice.ok("되돌렸습니다. 공간 페이지에 바로 보입니다.");
        }
        setBusy("");
        onChanged();
    };
    const copy = async (t: string, done: string) => { try { await navigator.clipboard.writeText(t); notice.ok(done); } catch { notice.bad("복사하지 못했습니다. 글을 직접 골라 복사해 주세요."); } };

    const news = board.requests.filter(r => r.status === "new"), sent = board.requests.filter(r => r.status === "sent");
    const dm = made ? `${made.name} 공간 페이지를 직접 고칠 수 있는 확인 링크예요.\n${made.url}\n${made.open ? "링크를" : `${effectiveLabel(SPACE_EFFECTIVE)}부터 링크를`} 열고 로그인하면 그 계정으로 운영 시간, 관람료, 사진을 고칠 수 있어요. 링크는 ${dayTime(made.until)}까지 한 번 쓸 수 있어요.` : "";
    const unseen = new Set(board.edits.filter(e => !e.seen_at).map(e => e.venue_id));

    return (
        <>
            {made && (
                <Card className="mt-3 grid gap-2">
                    <p className="text-[14px] font-bold text-ink">인스타그램 @{made.handle}에게 이 글을 보내 주세요</p>
                    <p className="whitespace-pre-wrap break-all rounded-[10px] bg-paper px-3 py-2 text-[13.5px] text-ink">{dm}</p>
                    <div className="flex flex-wrap gap-2">
                        <Button size="xs" leftSection={<Copy size={14} aria-hidden />} onClick={() => copy(dm, "글을 복사했습니다")}>글 복사</Button>
                        <Button size="xs" variant="default" component="a" href={`https://www.instagram.com/${made.handle}/`} target="_blank" rel="noopener noreferrer">계정 열기</Button>
                    </div>
                    <p className="text-[12.5px] text-ink-soft">이 링크는 지금만 볼 수 있습니다. 화면을 벗어나면 새로 만들어야 합니다.</p>
                </Card>
            )}

            <SectionHead title="새 신청" n={news.length} sub="공간 페이지의 «내 공간 고치기»에서 보낸 것" />
            {news.length === 0 ? <Empty>기다리는 신청이 없습니다.</Empty> : <List>{news.map(r => (
                <Row key={r.id} title={r.name} badges={<Pill tone="warn">{r.kind === "link" ? "링크 신청" : "다른 것이 다름"}</Pill>}
                    meta={<>{r.who || "이름 없음"} · {dayTime(r.at)}{r.kind === "link" && ` · ${r.handle ? `보낼 계정 @${r.handle}` : "공식 계정을 모름"}`}{r.body && <span className="mt-1 block whitespace-pre-wrap text-[13.5px] text-ink">{r.body}</span>}</>}
                    right={r.kind === "wrong"
                        ? <Button size="xs" variant="default" loading={busy === r.id} onClick={() => run(r.id, "admin_space_request_close", { p_request: r.id, p_reason: null }, "확인한 것으로 표시했습니다")}>확인함</Button>
                        : <>
                            <Button size="xs" loading={busy === r.id} onClick={() => make(r.id, { id: r.venue_id, name: r.name }, r.id, null)}>링크 만들기</Button>
                            <Reject disabled={!!busy} onPick={reason => run(r.id, "admin_space_request_close", { p_request: r.id, p_reason: reason }, "까닭을 알렸습니다")} />
                        </>} />
            ))}</List>}

            <SectionHead title="먼저 링크 만들기" sub="신청이 없어도 공간의 공식 계정으로 보낼 수 있습니다" />
            <Card className="grid gap-2">
                <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); if (q.trim()) void search(); }}>
                    <TextInput aria-label="공간 이름" placeholder="공간 이름" value={q} onChange={e => setQ(e.currentTarget.value)} radius="xl" className="min-w-0 flex-1 basis-[180px]" />
                    <TextInput aria-label="공식 인스타그램 계정" placeholder="공식 계정 (피카가 모르는 공간만)" value={handle} onChange={e => setHandle(e.currentTarget.value)} radius="xl" className="min-w-0 flex-1 basis-[220px]" />
                    <Button size="xs" type="submit" variant="default" disabled={!q.trim()}>찾기</Button>
                </form>
                {found && (found.length === 0 ? <p className="text-[13.5px] text-ink-soft">좌표가 확인된 장소 가운데 그 이름이 없습니다.</p> : found.map(v => (
                    <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                        <p><b className="text-ink">{v.name}</b> <span className="text-ink-soft">{v.region}</span></p>
                        <Button size="xs" loading={busy === v.id} onClick={() => make(v.id, v, null, handle.trim() || null)}>링크 만들기</Button>
                    </div>
                )))}
            </Card>

            <SectionHead title="보낸 링크" n={board.links.length} sub="아직 쓰지 않은 것" />
            {board.links.length === 0 ? <Empty>쓰지 않은 링크가 없습니다.</Empty> : <List>{board.links.map(l => (
                <Row key={l.id} title={l.name} meta={`@${l.handle} · ${dayTime(l.at)}에 만듦 · ${dayTime(l.expires_at)}까지${sent.some(r => r.venue_id === l.venue_id) ? " · 신청한 분이 기다림" : ""}`}
                    right={<Button size="xs" variant="subtle" color="gray" loading={busy === l.id} onClick={() => { if (window.confirm(`${l.name}의 링크를 끊을까요?`)) void run(l.id, "admin_space_link_off", { p_link: l.id }, "링크를 끊었습니다"); }}>끊기</Button>} />
            ))}</List>}

            {board.partners.length > 0 && <>
                <SectionHead title="협약한 계정 확인" n={board.partners.filter(asks).length} sub="맞다고 확인한 곳만 신청 없이 바로 고칠 수 있습니다" />
                <InfoNote className="mb-2">협약의 인스타그램 계정은 신청한 분이 적은 것입니다. 그 계정과 메시지를 주고받으며 협약을 맺은 곳이면 «계정이 맞습니다»를 눌러 주세요. 모르거나 아니면 «아닙니다»를 누릅니다. 그 회원은 «확인 링크 받기»로 이어집니다.</InfoNote>
                <List>{board.partners.map(p => (
                    <Row key={`${p.id}${p.venue_id}`} title={p.name} badges={p.editor === "cut" ? <Pill>권한을 끊음</Pill> : p.ok ? <Pill>맞음</Pill> : p.ok === false ? <Pill>아님</Pill> : p.editor === "live" ? <Pill>확인 링크로 이어짐</Pill> : <Pill tone="warn">확인 전</Pill>}
                        meta={<><a href={`https://www.instagram.com/${p.handle}/`} target="_blank" rel="noopener noreferrer">@{p.handle}</a> · 협약 {p.org} · {p.who || "이름 없음"} · {dayTime(p.at)}{p.editor === "cut" && " · 다시 열려면 확인 링크를 보내 주세요"}</>}
                        right={p.editor === "cut" ? undefined : p.ok
                            ? <Button size="xs" variant="subtle" color="gray" loading={busy === p.id} onClick={() => { if (window.confirm(`${p.name}의 계정이 아니라고 바꿀까요? 협약으로 얻은 권한도 멈춥니다.`)) void run(p.id, "admin_space_partner", { p_agreement: p.id, p_handle: p.handle, p_ok: false }, "아니라고 적었습니다"); }}>아닙니다로 바꾸기</Button>
                            : <>
                                <Button size="xs" loading={busy === p.id} onClick={() => run(p.id, "admin_space_partner", { p_agreement: p.id, p_handle: p.handle, p_ok: true }, "바로 고칠 수 있게 했습니다")}>계정이 맞습니다</Button>
                                {p.ok === null && <Button size="xs" variant="subtle" color="gray" disabled={busy === p.id} onClick={() => run(p.id, "admin_space_partner", { p_agreement: p.id, p_handle: p.handle, p_ok: false }, "아니라고 적었습니다. 확인 링크로 이어집니다")}>아닙니다</Button>}
                            </>} />
                ))}</List>
            </>}

            <SectionHead title="고칠 수 있는 계정" n={board.editors.length} />
            {board.editors.length === 0 ? <Empty>아직 없습니다.</Empty> : <List>{board.editors.map(e => (
                <Row key={e.id} title={e.name} badges={e.ok ? undefined : <Pill>협약이 끝났거나 계정이 아니라고 적어 멈춤</Pill>} meta={`${e.who || "이름 없음"} · ${e.via === "partner" ? "협약한 계정" : "확인 링크"} · ${dayTime(e.at)}부터`}
                    right={<Button size="xs" variant="subtle" color="gray" loading={busy === e.id} onClick={() => { if (window.confirm(`${e.who || "이 계정"}이 ${e.name}을 고치지 못하게 할까요?`)) void run(e.id, "admin_space_editor_off", { p_editor: e.id }, "권한을 끊었습니다"); }}>권한 끊기</Button>} />
            ))}</List>}

            <SectionHead title="고친 기록" n={board.edits.length} sub={board.edits.length >= 200 ? "최근 200번" : undefined} />
            {board.edits.length === 0 ? <Empty>고친 기록이 없습니다.</Empty> : <>
                {unseen.size > 0 && <InfoNote className="mb-2">아직 보지 않은 고침이 {unseen.size}곳 있습니다. 내용을 본 뒤 «봤습니다»를 누르면 «살펴볼 것»에서 빠집니다.</InfoNote>}
                <List>{board.edits.map((e, i) => (
                    <Row key={e.id} title={<a href={`/venues/${e.venue_id}`} target="_blank" rel="noopener noreferrer" className="text-ink no-underline hover:underline">{e.name}</a>}
                        badges={<>{!e.seen_at && <Pill tone="warn">새로 고침</Pill>}{e.reverts && <Pill>되돌림</Pill>}{e.reverted_at && <Pill>되돌려짐</Pill>}</>}
                        meta={`${e.by_admin ? "운영자" : e.who || "탈퇴한 계정"} · ${dayTime(e.at)}`}
                        right={<>
                            {!e.seen_at && board.edits.findIndex(x => x.venue_id === e.venue_id && !x.seen_at) === i && <Button size="xs" variant="default" loading={busy === e.venue_id} onClick={() => run(e.venue_id, "admin_space_seen", { p_venue: e.venue_id, p_upto: e.id }, "본 것으로 표시했습니다")}>봤습니다</Button>}
                            {!e.reverted_at && <Button size="xs" variant="subtle" color="gray" loading={busy === `e${e.id}`} onClick={() => revert(e)}>되돌리기</Button>}
                        </>}>
                        <dl className="mt-2 grid gap-2 text-[13.5px]">{e.changes.map(c => (
                            <div key={c.k} className="grid gap-x-3 sm:grid-cols-[8rem_1fr_1fr]">
                                <dt className="text-ink-soft">{FIELD_NAME[c.k] || c.k}</dt>
                                <dd className="whitespace-pre-wrap break-words text-ink-soft line-through decoration-line">{show(c.k, c.old)}</dd>
                                <dd className="whitespace-pre-wrap break-words text-ink">{show(c.k, c.new)}{c.k === "address" && e.address && <span className="block text-[12.5px] text-ink-soft">지도 위치의 주소: {e.address}</span>}</dd>
                            </div>
                        ))}</dl>
                    </Row>
                ))}</List>
            </>}
        </>
    );
}

function Reject({ disabled, onPick }: { disabled: boolean; onPick: (reason: string) => void }) {
    const [v, setV] = useState("");
    return <SelectPill label="보내지 못하는 까닭" value={v} onChange={x => { if (!x || disabled) return; if (window.confirm(`신청한 분에게 «${REJECT_REASONS[x]}»라고 보입니다. 이대로 닫을까요?`)) onPick(x); setV(""); }}
        options={[{ value: "", label: "보내지 못함" }, ...Object.entries(REJECT_REASONS).map(([value, label]) => ({ value, label }))]} />;
}
