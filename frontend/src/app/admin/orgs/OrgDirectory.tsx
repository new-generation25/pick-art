"use client";

// 출처·단체 › 단체 / 개인 (specs/019 A5 → 운영자 2026-11-29 «출처/단체 > 출처/단체/개인 > 단체나 개인은 공연장, 전시장, 분야 로 다시 볼수 있게»).
// 행사의 주최·주관으로 이어진 기관·단체·계정(단체)과 개인. 협약 표시(맺은 날), 종류, 인스타 계정을 고치고 메모를 남긴다.
// 메모는 관리자만 읽는 표(org_admin_notes)에 있다.
// 보기 칩: 전체 · 공연장 · 전시장 · 분야별 — 가르는 규칙은 lib/orgClass.ts (장소 목록·이름·연결된 행사·협약 신청·출처 분야).
// 화면이 읽어서 가를 뿐 DB 에 적지 않는다. 단체는 몇백 곳이라 한 번에 읽어 이 화면에서 거른다.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Button, Group, Modal, Select, Stack, Text, TextInput, Textarea } from "@mantine/core";
import { ExternalLink, Pencil, Search } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { todayKST } from "@/lib/utils";
import { appendOrgNote } from "@/lib/orgNotes";
import { classifyOrg, FIELD_GROUPS, groupOfEvent, normName, UNCLASSIFIED, type OrgClass } from "@/lib/orgClass";

type Org = { id: string; name: string; kind: "기관" | "단체" | "계정" | "개인"; insta_handle: string | null; small: boolean; partner_since: string | null };
const COLS = "id,name,kind,insta_handle,small,partner_since";
const SHOW = 60;
type Only = "" | "partner" | "small";
type View = "all" | "공연장" | "전시장" | "field";

const handleOf = (v: string) => String(v).replace(/\/+$/, "").split("/").pop()!.replace(/^@/, "").toLowerCase();

async function readAll<T>(q: (from: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; from < 20000; from += 1000) {
        const { data, error } = await q(from);
        if (error) throw new Error(error.message);
        out.push(...((data || []) as T[]));
        if (!data || data.length < 1000) break;
    }
    return out;
}

export default function OrgDirectory({ person }: { person: boolean }) {
    const word = person ? "개인" : "단체";
    const [typed, setTyped] = useState("");
    const [kind, setKind] = useState("");
    const [only, setOnly] = useState<Only>("");
    const [view, setView] = useState<View>("all");
    const [orgs, setOrgs] = useState<Org[]>([]);
    const [cls, setCls] = useState<Record<string, OrgClass>>({});
    const [sourceHandles, setSourceHandles] = useState<Set<string>>(new Set());
    const [shown, setShown] = useState(SHOW);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState<Org | null>(null);
    const [form, setForm] = useState({ kind: "단체", insta_handle: "", partner_since: "", note: "" });
    const [savedNote, setSavedNote] = useState("");
    const [formMsg, setFormMsg] = useState("");

    useEffect(() => {
        let off = false;
        (async () => {
            try {
                const [o, eo, ven, pa, wl] = await Promise.all([
                    readAll<Org>(f => supabase.from("orgs").select(COLS).order("name").range(f, f + 999)),
                    readAll<{ org_id: string; events: { category: string | null; subcategory: string | null } | null }>(f => supabase.from("event_orgs").select("org_id,events(category,subcategory)").range(f, f + 999)),
                    readAll<{ name: string; aliases: string[] | null }>(f => supabase.from("venues").select("name,aliases").range(f, f + 999)),
                    readAll<{ org_id: string | null; applicant_type: string | null; fields: string[] | null; status: string }>(f => supabase.from("partner_agreements").select("org_id,applicant_type,fields,status").range(f, f + 999)),
                    readAll<{ value: string; field: string | null }>(f => supabase.from("whitelist").select("value,field").eq("type", "instagram").range(f, f + 999)),
                ]);
                if (off) return;
                const venueNames = new Set(ven.flatMap(v => [v.name, ...(v.aliases || [])]).filter(Boolean).map(normName));
                const facts = new Map<string, { eventGroups: Record<string, number>; eventCats: Record<string, number> }>();
                for (const r of eo) {
                    const ev = r.events; if (!ev) continue;
                    const f = facts.get(r.org_id) || { eventGroups: {}, eventCats: {} };
                    const g = groupOfEvent(ev.category, ev.subcategory);
                    if (g) f.eventGroups[g] = (f.eventGroups[g] || 0) + 1;
                    if (ev.category) f.eventCats[ev.category] = (f.eventCats[ev.category] || 0) + 1;
                    facts.set(r.org_id, f);
                }
                const partnerBy = new Map(pa.filter(p => p.org_id && p.status !== "withdrawn").map(p => [p.org_id!, p]));
                const fieldBy = new Map(wl.map(w => [handleOf(w.value), w.field]));
                const out: Record<string, OrgClass> = {};
                for (const x of o) {
                    const f = facts.get(x.id) || { eventGroups: {}, eventCats: {} };
                    out[x.id] = classifyOrg(x, { ...f, partner: partnerBy.get(x.id) || null, sourceField: x.insta_handle ? fieldBy.get(x.insta_handle.toLowerCase()) : null }, venueNames);
                }
                setOrgs(o); setCls(out); setSourceHandles(new Set(wl.map(w => handleOf(w.value))));
                setError("");
            } catch (e) {
                if (!off) setError(`읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
            }
            if (!off) setLoading(false);
        })();
        return () => { off = true; };
    }, []);

    // 이 화면(단체 또는 개인)에 드는 것 → 찾기·종류·묶음 거르기
    const mine = useMemo(() => orgs.filter(o => !!cls[o.id]?.person === person), [orgs, cls, person]);
    const filtered = useMemo(() => {
        const t = typed.trim().toLowerCase().replace(/^@/, "");
        return mine.filter(o => (!t || o.name.toLowerCase().includes(t) || (o.insta_handle || "").includes(t))
            && (!kind || o.kind === kind) && (only !== "partner" || !!o.partner_since) && (only !== "small" || o.small));
    }, [mine, typed, kind, only]);
    const spaces = (s: "공연장" | "전시장") => filtered.filter(o => cls[o.id]?.space === s);
    const nSpace = { 공연장: spaces("공연장").length, 전시장: spaces("전시장").length };
    const groups = useMemo(() => {
        const order = [...FIELD_GROUPS, UNCLASSIFIED] as string[];
        const by = new Map<string, Org[]>();
        for (const o of filtered) { const g = cls[o.id]?.field || UNCLASSIFIED; by.set(g, [...(by.get(g) || []), o]); }
        return order.filter(g => by.has(g)).map(g => ({ g, list: by.get(g)! }));
    }, [filtered, cls]);
    const list = view === "all" ? filtered : view === "field" ? [] : spaces(view);

    const openEdit = async (o: Org) => {
        setEditing(o); setFormMsg(""); setSavedNote("");
        setForm({ kind: o.kind, insta_handle: o.insta_handle || "", partner_since: o.partner_since || "", note: "" });
        const { data } = await supabase.from("org_admin_notes").select("note").eq("org_id", o.id).maybeSingle();
        setSavedNote((data?.note as string) || "");
    };

    const save = async () => {
        if (!editing) return;
        const handle = form.insta_handle.trim().replace(/^@/, "").toLowerCase();
        if (handle && !/^[a-z0-9._]{1,30}$/.test(handle)) { setFormMsg("인스타 계정은 영문·숫자·점·밑줄만 넣어 주세요."); return; }
        if (form.partner_since && form.partner_since > todayKST()) { setFormMsg("협약 맺은 날은 오늘보다 뒤일 수 없습니다."); return; }
        setBusy(true);
        const patch = { kind: form.kind, insta_handle: handle || null, partner_since: form.partner_since || null };
        const { data, error: err } = await supabase.from("orgs").update(patch).eq("id", editing.id).select(COLS);
        if (err || !data?.length) { setBusy(false); setFormMsg(`저장하지 못했습니다: ${err?.message || "권한 확인"}${err?.code === "23505" ? " (같은 인스타 계정의 단체가 이미 있습니다)" : ""}`); return; }
        // 협약 표시가 바뀌었으면 메모에 날짜를 남긴다(풀면 맺은 날이 지워지므로)
        const lines: string[] = [];
        if ((editing.partner_since || "") !== form.partner_since) {
            lines.push(form.partner_since ? `${todayKST()} 협약 표시(${form.partner_since}부터)` : `${editing.partner_since}~${todayKST()} 협약 풂`);
        }
        if (form.note.trim()) lines.push(`${todayKST()} ${form.note.trim()}`);
        if (lines.length) {
            const noteErr = await appendOrgNote(editing.id, lines.join(" / "));
            if (noteErr) { setBusy(false); setFormMsg(`단체는 저장했지만 메모를 남기지 못했습니다: ${noteErr}`); return; }
        }
        setBusy(false);
        const next = data[0] as Org;
        setOrgs(prev => prev.map(r => r.id === editing.id ? next : r));
        // 종류를 «개인»으로 바꾸면 이 화면에서 빠진다
        if (next.kind !== editing.kind) setCls(prev => ({ ...prev, [next.id]: { ...prev[next.id], person: next.kind === "개인" || (!!prev[next.id]?.person && editing.kind !== "개인") } }));
        setEditing(null);
    };

    const row = (o: Org, last: boolean) => {
        const c = cls[o.id];
        return (
            <div key={o.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 ${last ? "" : "border-b border-line"}`}>
                <span className="min-w-0 flex-1 basis-[200px]">
                    <span className="block text-[15px] font-semibold text-ink">{o.name}</span>
                    <span className="block text-[12.5px] text-ink-soft">
                        {o.kind}{o.small ? " · 소규모" : ""}{o.insta_handle ? ` · @${o.insta_handle}` : ""}
                        {c?.space ? ` · ${c.space}` : ""}{c ? ` · ${c.field}${c.fieldBasis ? `(${c.fieldBasis})` : ""}` : ""}
                    </span>
                </span>
                {o.insta_handle && sourceHandles.has(o.insta_handle.toLowerCase()) && <span className="shrink-0 rounded-md border border-[color-mix(in_srgb,var(--pk-accent)_45%,transparent)] px-2 py-0.5 text-[12px] font-bold text-accent" title="이 인스타 계정을 피카가 출처로 읽고 있습니다">출처 있음</span>}
                {o.partner_since && <span className="shrink-0 rounded-md bg-[var(--pk-accent-soft)] px-2 py-0.5 text-[12px] font-bold text-accent">협약 {o.partner_since}부터</span>}
                <span className="flex shrink-0 items-center gap-1.5">
                    <Link href={`/orgs/${o.id}`} target="_blank" className="flex h-8 items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-accent no-underline">보기 <ExternalLink size={12} aria-hidden /></Link>
                    <button type="button" onClick={() => openEdit(o)} className="flex h-8 items-center gap-1 rounded-full border border-line px-2.5 text-[13px] font-semibold text-ink"><Pencil size={13} aria-hidden />고치기</button>
                </span>
            </div>
        );
    };
    const box = "mt-2 overflow-hidden rounded-[14px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.08)]";
    const sel = "h-9 max-w-full rounded-full border-0 bg-card px-3 text-[13.5px] font-semibold text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]";
    const VIEWS: { k: View; label: string }[] = [
        { k: "all", label: `전체 ${filtered.length}` },
        ...(person ? [] : [{ k: "공연장" as View, label: `공연장 ${nSpace.공연장}` }, { k: "전시장" as View, label: `전시장 ${nSpace.전시장}` }]),
        { k: "field", label: "분야별" },
    ];

    return (
        <div className="pt-4">
            <h1 className="pica-display text-[25px] leading-tight text-ink">{word}</h1>
            {person ? (
                <p className="mt-0.5 text-[13px] text-ink-soft">작가·연주자처럼 개인으로 활동하는 사람입니다. 종류가 «개인»이거나 협약 신청을 «개인»으로 한 곳이 여기 보입니다. 종류를 바꾸면 «단체»로 옮겨 갑니다.</p>
            ) : (
                <p className="mt-0.5 text-[13px] text-ink-soft">행사의 주최·주관으로 이어진 기관·단체·계정입니다. 새 단체는 정기 실행이 행사와 함께 만들고, 협약 신청을 확인할 때도 만들어집니다.</p>
            )}
            <p className="mt-1 text-[13px] text-ink-soft"><b className="text-ink">출처</b> = 피카가 읽는 계정·누리집 · <b className="text-ink">단체·개인</b> = 행사 주최로 이름이 오른 곳. «출처 있음»은 그 인스타 계정을 피카가 읽고 있다는 뜻입니다. 출처 숫자·그래프는 <Link href="/admin/sources#stats" className="font-semibold text-accent">출처 › 통계</Link>에 있습니다.</p>

            <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="보기">
                {VIEWS.map(v => (
                    <button key={v.k} type="button" aria-pressed={view === v.k} onClick={() => { setView(v.k); setShown(SHOW); }}
                        className={`h-9 shrink-0 rounded-full px-3.5 text-[13.5px] font-semibold ${view === v.k ? "bg-accent text-on-accent" : "bg-card text-ink shadow-[0_1px_4px_rgba(30,26,21,.1)]"}`}>{loading && v.k !== "field" ? v.label.replace(/\d+$/, "…") : v.label}</button>
                ))}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <label className="flex h-9 min-w-0 flex-1 basis-[220px] items-center gap-2 rounded-full bg-card px-3 shadow-[0_1px_4px_rgba(30,26,21,.1)]">
                    <Search size={15} className="shrink-0 text-ink-soft" aria-hidden />
                    <input className="min-w-0 flex-1 bg-transparent text-[14px] text-ink !outline-none" placeholder="이름·인스타 계정으로 찾기" value={typed} onChange={e => { setTyped(e.currentTarget.value); setShown(SHOW); }} aria-label={`${word} 찾기`} />
                </label>
                {!person && (
                    <select className={sel} value={kind} onChange={e => { setKind(e.currentTarget.value); setShown(SHOW); }} aria-label="종류">
                        <option value="">종류 전체</option><option value="기관">기관</option><option value="단체">단체</option><option value="계정">계정</option>
                    </select>
                )}
                <select className={sel} value={only} onChange={e => { setOnly(e.currentTarget.value as Only); setShown(SHOW); }} aria-label="묶음">
                    <option value="">모두</option><option value="partner">협약만</option><option value="small">소규모만</option>
                </select>
            </div>

            {error && <p className="pica-err mt-3" role="alert">{error}</p>}
            {loading ? <p className="mt-3 px-1 text-[13px] text-ink-soft" role="status">읽는 중…</p> : view === "field" ? (
                <>
                    <p className="mt-3 px-1 text-[13px] text-ink-soft" role="status">
                        분야는 협약 신청에 적은 활동 분야 → 연결된 행사의 갈래 중 가장 많은 것 → 출처(인스타 계정)의 분야 순서로 정했습니다. 셋 다 없으면 «{UNCLASSIFIED}».
                    </p>
                    {groups.map(({ g, list: gl }) => (
                        <section key={g} className="mt-4" aria-label={g}>
                            <h2 className="px-1 text-[14.5px] font-bold text-ink">{g} <span className="pica-num font-semibold text-ink-soft">{gl.length}</span></h2>
                            <div className={box}>{gl.map((o, i) => row(o, i === gl.length - 1))}</div>
                        </section>
                    ))}
                </>
            ) : (
                <>
                    <p className="mt-3 px-1 text-[13px] text-ink-soft" role="status">
                        <b className="pica-num text-ink">{list.length.toLocaleString("ko-KR")}</b>곳{list.length > shown ? ` 중 ${shown}곳 보는 중` : ""}
                        {view !== "all" && " · 장소 목록과 이름이 같거나 이름에 극장·홀(공연장)·갤러리·미술관(전시장)이 든 곳. 이름으로 못 가르면 연 행사가 더 많은 쪽"}
                    </p>
                    {list.length === 0 && <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">조건에 맞는 {word}이 없습니다.</p>}
                    {list.length > 0 && <div className={box}>{list.slice(0, shown).map((o, i) => row(o, i === Math.min(shown, list.length) - 1))}</div>}
                    {list.length > shown && (
                        <div className="mt-3 text-center">
                            <button type="button" onClick={() => setShown(n => n + SHOW)} className="h-9 rounded-full border border-line bg-card px-4 text-[13.5px] font-semibold text-ink">더 보기 ({shown}/{list.length})</button>
                        </div>
                    )}
                </>
            )}

            <Modal opened={!!editing} onClose={() => setEditing(null)} title={editing?.name || word} centered>
                {editing && (
                    <Stack gap="sm">
                        <Select label="종류" data={["기관", "단체", "개인", "계정"]} value={form.kind} allowDeselect={false} onChange={v => setForm({ ...form, kind: v || "단체" })} />
                        <TextInput label="인스타 계정" placeholder="@ 없이" value={form.insta_handle} onChange={e => setForm({ ...form, insta_handle: e.currentTarget.value })} />
                        <TextInput label="협약 맺은 날" type="date" max={todayKST()} value={form.partner_since} onChange={e => setForm({ ...form, partner_since: e.currentTarget.value })}
                            description="날짜가 있으면 단체 화면에 «협약» 도장이 보입니다. 비우면 협약 표시를 풉니다." />
                        {savedNote && <Text size="xs" c="dimmed" style={{ whiteSpace: "pre-wrap" }}>지금까지의 메모(관리자만 봄): {savedNote}</Text>}
                        <Textarea label="메모 덧붙이기(관리자만 봄)" autosize minRows={2} value={form.note} onChange={e => setForm({ ...form, note: e.currentTarget.value })} maxLength={300} />
                        {formMsg && <Text size="sm" className="pica-err" role="alert">{formMsg}</Text>}
                        <Group justify="flex-end">
                            <Button variant="default" onClick={() => setEditing(null)}>취소</Button>
                            <Button loading={busy} onClick={save}>저장</Button>
                        </Group>
                    </Stack>
                )}
            </Modal>
        </div>
    );
}
