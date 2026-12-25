"use client";

// 공간 설문 › 고치기 (specs/036): «다른 것이 달라요», 처음 등록한 계정과 끊기, 고친 기록과 되돌리기. 읽기·쓰기 모두 관리자 함수(admin_space_*)로 한다.
import { useState } from "react";
import { Button } from "@mantine/core";
import { Empty, InfoNote, List, Pill, Row, SectionHead, useNotice } from "@/components/admin/ui";
import { dayTime } from "@/lib/adminTime";
import { refreshPublic } from "@/lib/refreshPublic";
import { effectiveLabel, SPACE_EFFECTIVE } from "@/lib/privacyVersion";
import { FIELD_NAME } from "@/lib/spaceEdit";
import { supabase } from "@/lib/supabase";

type Line = { v: unknown; at: string } | null;
export type SpaceBoard = {
    requests: { id: string; venue_id: string; name: string; who: string | null; body: string | null; at: string }[];
    /** 공간마다 파트너십이 확정된 회원. owner = 처음 등록해 지금 고치는 계정, later = 나중에 등록함, cut = 운영자가 끊음 */
    accounts: { venue_id: string; user_id: string; name: string; org: string; who: string | null; at: string; state: "owner" | "later" | "cut" }[];
    edits: { id: number; venue_id: string; name: string; address: string | null; who: string | null; by_admin: boolean; at: string; changes: { k: string; old: Line; new: Line }[]; reverts: number | null; reverted_at: string | null; seen_at: string | null }[];
};

export async function fetchSpaceBoard(): Promise<{ board: SpaceBoard | null; error: string }> {
    const { data, error } = await supabase.rpc("admin_space_board");
    return { board: error ? null : (data as SpaceBoard), error: error?.message || "" };
}

/** «살펴볼 것»에 올릴 줄: 알려 준 것, 아직 보지 않은 고침(주소가 바뀌었으면 따로 적는다 — 지도 위치는 그대로라) */
export function spaceTodos(b: SpaceBoard | null): { key: string; nm: string; what: string; detail: string; badge: string }[] {
    if (!b) return [];
    const seen = new Map<string, { nm: string; keys: Set<string>; at: string }>();
    for (const e of b.edits) {
        if (e.seen_at) continue;
        const x = seen.get(e.venue_id) || { nm: e.name, keys: new Set<string>(), at: e.at };
        e.changes.forEach(c => x.keys.add(c.k));
        seen.set(e.venue_id, x);
    }
    return [
        ...b.requests.map(r => ({ key: r.id, nm: r.name, what: r.body || "", detail: `${r.who || "이름 없음"} · ${dayTime(r.at)}`, badge: "다른 것이 다름" })),
        ...[...seen].map(([id, x]) => ({
            key: id, nm: x.nm, what: `공간이 직접 고쳤습니다: ${[...x.keys].map(k => FIELD_NAME[k] || k).join(", ")}`,
            detail: `${dayTime(x.at)}${x.keys.has("address") ? " · 지도 위치는 그대로이고, 주소가 좌표의 주소와 다르면 길찾기 단추가 숨습니다. 좌표를 확인해 주세요" : ""}`, badge: x.keys.has("address") ? "주소가 바뀜" : "직접 고침",
        })),
    ];
}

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

    const run = async (key: string, fn: string, args: Record<string, unknown>, done: string) => {
        setBusy(key);
        const { error } = await supabase.rpc(fn, args);
        setBusy("");
        if (error) notice.bad(`저장하지 못했습니다: ${error.message}`); else { notice.ok(done); onChanged(); }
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
    const unseen = new Set(board.edits.filter(e => !e.seen_at).map(e => e.venue_id));

    return (
        <>
            <SectionHead title="«다른 것이 달라요»" n={board.requests.length} sub="공간이 직접 고칠 수 없어 알려 준 것" />
            {board.requests.length === 0 ? <Empty>새로 알려 준 것이 없습니다.</Empty> : <List>{board.requests.map(r => (
                <Row key={r.id} title={r.name} meta={<>{r.who || "이름 없음"} · {dayTime(r.at)}<span className="mt-1 block whitespace-pre-wrap text-[13.5px] text-ink">{r.body}</span></>}
                    right={<Button size="xs" variant="default" loading={busy === r.id} onClick={() => run(r.id, "admin_space_request_close", { p_request: r.id }, "확인한 것으로 표시했습니다")}>확인함</Button>} />
            ))}</List>}

            <SectionHead title="고칠 수 있는 계정" n={board.accounts.filter(a => a.state === "owner").length} sub="그 공간의 파트너십을 가장 먼저 맺은 회원" />
            <InfoNote className="mb-2">협약 신청에서 «협약 확인»을 하면 그 계정으로 {effectiveLabel(SPACE_EFFECTIVE)}부터 바로 고칠 수 있습니다. 다른 사람이 등록한 것이면 «끊기»를 누릅니다.</InfoNote>
            {board.accounts.length === 0 ? <Empty>아직 없습니다.</Empty> : <List>{board.accounts.map(a => { const key = a.venue_id + a.user_id; return (
                <Row key={key} title={a.name} badges={a.state === "owner" ? undefined : <Pill>{a.state === "cut" ? "끊음" : "나중에 등록함 · 고칠 수 없음"}</Pill>} meta={`${a.who || "이름 없음"} · 파트너십 ${a.org} · ${dayTime(a.at)}에 등록`}
                    right={a.state === "cut"
                        ? <Button size="xs" variant="default" loading={busy === key} onClick={() => run(key, "admin_space_account", { p_venue: a.venue_id, p_user: a.user_id, p_cut: false }, "다시 열었습니다")}>다시 열기</Button>
                        : <Button size="xs" variant="subtle" color="gray" loading={busy === key} onClick={() => { if (window.confirm(`${a.who || "이 계정"}이 ${a.name}을 고치지 못하게 할까요? 다음에 등록한 계정이 있으면 그 계정이 고치게 됩니다.`)) void run(key, "admin_space_account", { p_venue: a.venue_id, p_user: a.user_id, p_cut: true }, "끊었습니다"); }}>끊기</Button>} />
            ); })}</List>}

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
