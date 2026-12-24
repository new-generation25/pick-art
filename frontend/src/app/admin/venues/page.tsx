"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, TextInput } from "@mantine/core";
import { ChevronRight, ExternalLink } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { dayTime } from "@/lib/adminTime";
import { GN_REGIONS } from "@/lib/regions";
import { Empty, ErrorNote, FilterBar, Fold, Inset, List, Loading, MoreButton, PageHead, Pill, ResultLine, Row, SearchBox, SelectPill, Tabs, useNotice, type Tone } from "@/components/admin/ui";

/**
 * 행사 › 공간·장소 확인 (specs/002-nearby-events FR-011, contracts/venue-geocode.md)
 * - 확인 대기(pending) 먼저. 후보 고르기 · 좌표 붙여넣기 · 찾을 수 없음 · 다른 장소로 합치기
 * - 확정된 곳은 한 줄로 접고, 누르면 공간 정보(휴관일·객석·구·군)와 좌표 칸이 열린다. 30곳씩 그린다(2026-12-24 화면 통일)
 * - 모든 변경에 확인한 관리자 이메일·시각을 남긴다. venues 쓰기는 RLS 로 관리자만 된다.
 */

type Candidate = { name: string; address: string; lat: number | null; lng: number | null };
type Venue = {
    id: string;
    name: string;
    aliases: string[];
    region: string | null;
    address: string | null;
    lat: number | null;
    lng: number | null;
    geo_status: "pending" | "confirmed" | "failed";
    geo_source: string | null;
    candidates: Candidate[] | null;
    checked_by: string | null;
    checked_at: string | null;
    closed_days: string | null;
    capacity: number | null;
    district: string | null;
};

const PAGE = 30;
const STATUS_KO = { pending: "확인 대기", confirmed: "확정", failed: "찾을 수 없음" } as const;
const STATUS_TONE: Record<Venue["geo_status"], Tone> = { pending: "warn", confirmed: "ok", failed: "plain" };
const SOURCE_KO: Record<string, string> = { naver: "네이버 검색", manual: "직접 넣음", kopis: "KOPIS" };
const ORDER = { pending: 0, failed: 1, confirmed: 2 } as const;
type Filter = "pending" | "failed" | "confirmed" | "all";
const EMPTY_KO: Record<Filter, string> = { pending: "확인을 기다리는 장소가 없습니다.", failed: "찾을 수 없음으로 둔 장소가 없습니다.", confirmed: "확정된 장소가 없습니다.", all: "장소가 없습니다." };
const plain = (s: string) => s.toLowerCase().replace(/\s+/g, "");   // 찾기는 띄어쓰기·대소문자를 가리지 않는다

/** 공간 정보(휴관일·객석·구·군). 공개 화면의 «공간 정보»에 나온다. 공식 안내에서 확인한 것만 적는다 */
function VenueInfo({ v, onSaved }: { v: Venue; onSaved: (patch: Partial<Venue>) => void }) {
    const [closed, setClosed] = useState(v.closed_days || "");
    const [cap, setCap] = useState(v.capacity != null ? String(v.capacity) : "");
    const [district, setDistrict] = useState(v.district || "");
    const notice = useNotice();
    const dirty = closed !== (v.closed_days || "") || cap !== (v.capacity != null ? String(v.capacity) : "") || district !== (v.district || "");
    const save = async () => {
        const n = cap.trim() ? Number(cap) : null;
        if (n !== null && (!Number.isInteger(n) || n <= 0 || n > 100000)) { notice.bad("객석 수는 숫자로 넣어 주세요."); return; }
        const patch = { closed_days: closed.trim() || null, capacity: n, district: district.trim() || null };
        const { data, error } = await supabase.from("venues").update(patch).eq("id", v.id).select("id");
        if (error || !data?.length) { notice.bad(`저장하지 못했습니다: ${error?.message || "권한 확인"}`); return; }
        notice.ok(`「${v.name}」 공간 정보를 저장했습니다.`); onSaved(patch);
    };
    return (
        <div className="flex flex-wrap items-end gap-2">
            <TextInput size="xs" label="휴관일" className="min-w-0 flex-1 basis-[120px] sm:max-w-[180px]" value={closed} onChange={e => setClosed(e.currentTarget.value)} placeholder="예: 매주 월요일" maxLength={60} />
            <TextInput size="xs" label="객석" w={70} value={cap} onChange={e => setCap(e.currentTarget.value)} inputMode="numeric" placeholder="석" />
            <TextInput size="xs" label="구·군" w={108} value={district} onChange={e => setDistrict(e.currentTarget.value)} placeholder="예: 해운대구" maxLength={20} />
            {dirty && <Button size="xs" onClick={save}>공간 정보 저장</Button>}
        </div>
    );
}

function naverSearch(v: Venue) {
    return `https://map.naver.com/p/search/${encodeURIComponent(`${v.name} ${v.region || ""}`.trim())}`;
}

type RowProps = {
    v: Venue;
    /** 연결된 공개 행사 수. 읽지 못했으면 null */
    events: number | null;
    showStatus: boolean;
    busy: boolean;
    /** 합칠 수 있는 곳: 같은 지역의 확정 장소 */
    targets: () => Venue[];
    onInfo: (patch: Partial<Venue>) => void;
    onCandidate: (c: Candidate) => void;
    onPasted: (text: string) => void;
    onStatus: (s: "failed" | "pending") => void;
    onMerge: (targetId: string) => void;
    /** 붙여 넣던 좌표와 고른 «합칠 곳». 탭·찾기를 바꿔 줄이 사라졌다 돌아와도 남게 화면이 갖고 있는다 */
    input: RowInput;
    onInput: (p: RowInput) => void;
};
type RowInput = { paste?: string; mergeTo?: string };

function VenueRow({ v, events, showStatus, busy, targets, onInfo, onCandidate, onPasted, onStatus, onMerge, input, onInput }: RowProps) {
    const folds = v.geo_status === "confirmed";   // 확인 대기·찾을 수 없음은 할 일이라 늘 펼친다
    const [open, setOpen] = useState<boolean | null>(null);   // null = 아직 연 적 없음(안을 그리지 않는다). 접어도 쓰던 값은 남는다
    const paste = input.paste ?? "", mergeTo = input.mergeTo ?? "";
    const hasCandidates = !!v.candidates?.length;
    const mapLink = (
        <Button component="a" href={naverSearch(v)} target="_blank" rel="noopener noreferrer" variant="subtle" color="gray" size="xs" px="xs" rightSection={<ExternalLink size={12} aria-hidden />}>네이버지도에서 찾기</Button>
    );
    const facts = [[v.region || "지역 없음", folds && v.district].filter(Boolean).join(" "), events === null ? "행사 수 모름" : `행사 ${events.toLocaleString("ko-KR")}건`,
        folds && v.closed_days && `휴관 ${v.closed_days}`, folds && v.capacity != null && `객석 ${v.capacity.toLocaleString("ko-KR")}석`].filter(Boolean).join(" · ");
    const checked = v.checked_by && `확인 ${v.checked_by === "auto" ? "자동" : v.checked_by}${v.checked_at ? ` · ${dayTime(v.checked_at)}` : ""}`;

    return (
        <Row title={v.name} titleLabel={folds ? `${v.name} ${open ? "접기" : "펼치기"}` : undefined} expanded={folds ? !!open : undefined} onOpen={folds ? () => setOpen(o => !o) : undefined}
            left={folds ? <ChevronRight size={16} aria-hidden className={`mt-0.5 text-ink-soft transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`} /> : undefined}
            badges={<>
                <span className="text-[13px] text-ink-soft">{facts}</span>
                {showStatus && <Pill tone={STATUS_TONE[v.geo_status]}>{STATUS_KO[v.geo_status]}</Pill>}
                {!folds && mapLink}
            </>}>
            {(!folds || open !== null) && (
                <div hidden={folds && !open} className="cursor-auto" onClick={e => e.stopPropagation()}>
                    <div className="mt-2 flex flex-col gap-3">
                        {(folds || v.aliases?.length > 0 || checked) && (
                            <div className="text-[13px] leading-relaxed text-ink-soft [overflow-wrap:anywhere]">
                                {folds && <p className="text-[14px] text-ink">{v.address || "주소 없음"} ({v.lat?.toFixed(5)}, {v.lng?.toFixed(5)}) {mapLink}</p>}
                                {v.aliases?.length > 0 && <p>원래 표기: {v.aliases.join(" / ")}</p>}
                                {(checked || v.geo_source) && <p>{[v.geo_source && `좌표 ${SOURCE_KO[v.geo_source] || v.geo_source}`, checked].filter(Boolean).join(" · ")}</p>}
                            </div>
                        )}
                        {folds && <VenueInfo v={v} onSaved={onInfo} />}

                        <div className={`grid items-start gap-x-4 gap-y-3 ${hasCandidates ? "lg:grid-cols-2" : ""}`}>
                            {hasCandidates && (
                                <Inset>
                                    <p className="text-[12.5px] font-bold text-ink-soft">검색 후보</p>
                                    {v.candidates!.map((c, i) => (
                                        <div key={i} className="mt-1.5 flex items-center justify-between gap-2.5">
                                            <span className="min-w-0 [overflow-wrap:anywhere]"><b>{c.name}</b> <span className="text-ink-soft">{c.address}</span></span>
                                            {c.lat !== null && <Button size="xs" variant="default" className="shrink-0" disabled={busy} onClick={() => onCandidate(c)}>이 위치로 확정</Button>}
                                        </div>
                                    ))}
                                </Inset>
                            )}

                            <div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <TextInput size="xs" className="basis-full sm:basis-[230px]" placeholder="위도,경도 (예: 35.1532,129.1186)" aria-label={`${v.name} 위도,경도`} value={paste} onChange={e => onInput({ paste: e.currentTarget.value })} />
                                    <Button size="xs" loading={busy} onClick={() => onPasted(paste)}>좌표로 확정</Button>
                                    {v.geo_status !== "failed" && <Button size="xs" variant="default" disabled={busy} onClick={() => onStatus("failed")}>찾을 수 없음</Button>}
                                    {v.geo_status === "confirmed" && <Button size="xs" variant="default" disabled={busy} onClick={() => onStatus("pending")}>다시 확인</Button>}
                                </div>
                                <Fold title="같은 장소로 합치기" lazy defaultOpen={!!mergeTo} className="mt-1.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <SelectPill label="합칠 장소" value={mergeTo} onChange={t => onInput({ mergeTo: t })}
                                            options={[{ value: "", label: "같은 지역의 확정된 장소에서 고르기…" }, ...targets().map(x => ({ value: x.id, label: x.name }))]} />
                                        {mergeTo && <Button size="xs" color="red" variant="light" disabled={busy || events === null} title={events === null ? "행사 수를 읽지 못해 합칠 수 없습니다. 새로고침해 주세요" : undefined} onClick={() => onMerge(mergeTo)}>합치기</Button>}
                                    </div>
                                </Fold>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </Row>
    );
}

export default function AdminVenuesPage() {
    const [venues, setVenues] = useState<Venue[] | null>(null);
    const [counts, setCounts] = useState<Record<string, number> | null>({});   // null = 행사 수를 읽지 못함
    const [error, setError] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>("pending");
    const [q, setQ] = useState("");
    const [region, setRegion] = useState("");
    const [limit, setLimit] = useState(PAGE);
    const [email, setEmail] = useState<string>("admin");
    const [busyId, setBusyId] = useState<string | null>(null);
    const [inputs, setInputs] = useState<Record<string, RowInput>>({});
    const notice = useNotice();
    // 「공간 설문」은 «출처·단체 › 공간 설문»(/admin/venue-survey)으로 옮겼다(2026-12-23). 옛 주소 #survey 는 새 자리로 보낸다
    const router = useRouter();
    useEffect(() => {
        if (window.location.hash === "#survey") router.replace("/admin/venue-survey");
    }, [router]);

    // 저장 뒤 다시 읽는 동안에도 보던 목록을 그대로 둔다(보던 자리가 사라지지 않게)
    const load = async () => {
        setError(null);
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.email) setEmail(user.email);
        const { data, error: err } = await supabase.from("venues").select("*").limit(2000);
        if (err) {
            setError(`장소 목록을 읽지 못했습니다: ${err.message} (관리자 로그인이 필요합니다)`);
            return;
        }
        // 행사 수: 1,000건씩 끝까지 읽는다(공개 행사가 1,000건을 넘어 수가 모자라게 세어졌다, specs/019 FR-009)
        const c: Record<string, number> = {};
        let countError = "";
        for (let from = 0; ; from += 1000) {
            const { data: ev, error: evErr } = await supabase.from("events").select("venue_id").eq("status", "PUBLISHED").not("venue_id", "is", null).order("id").range(from, from + 999);
            if (evErr) { countError = evErr.message; break; }
            for (const e of ev || []) c[e.venue_id] = (c[e.venue_id] || 0) + 1;
            if (!ev || ev.length < 1000) break;
        }
        if (countError) setError(`장소마다 연결된 행사 수를 읽지 못했습니다: ${countError}`);
        setCounts(countError ? null : c);
        setVenues(((data || []) as Venue[]).sort((a, b) => ORDER[a.geo_status] - ORDER[b.geo_status] || (c[b.id] || 0) - (c[a.id] || 0)));
    };

    useEffect(() => {
        load();
    }, []);

    const stamp = () => ({ checked_by: email, checked_at: new Date().toISOString() });

    const update = async (v: Venue, patch: Partial<Venue>) => {
        setBusyId(v.id);
        const { error: err } = await supabase.from("venues").update({ ...patch, ...stamp() }).eq("id", v.id);
        if (err) { setBusyId(null); notice.bad(`저장 실패: ${err.message}`); return; }
        await load();
        setBusyId(null);
        notice.ok(`「${v.name}」 저장했습니다 — ${STATUS_KO[patch.geo_status!]}`);
    };

    const confirmCandidate = (v: Venue, c: Candidate) =>
        update(v, { geo_status: "confirmed", geo_source: "naver", lat: c.lat, lng: c.lng, address: c.address, candidates: null });

    const confirmPasted = (v: Venue, text: string) => {
        const m = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
        if (!m) { notice.bad("좌표를 「위도,경도」 모양으로 넣어 주세요. 예: 35.1532,129.1186"); return; }
        const lat = Number(m[1]), lng = Number(m[2]);
        if (lat < 34.4 || lat > 35.95 || lng < 127.5 || lng > 129.4) { notice.bad("부산·경남 범위 밖 좌표입니다."); return; }
        update(v, { geo_status: "confirmed", geo_source: "manual", lat, lng, candidates: null });
    };

    const merge = async (v: Venue, targetId: string) => {
        const target = (venues || []).find(x => x.id === targetId);
        if (!target || !counts) return;
        if (!confirm(`「${v.name}」을(를) 「${target.name}」에 합칩니다.\n연결된 행사 ${counts[v.id] || 0}건이 옮겨지고, 「${v.name}」 장소 줄은 지워집니다. 되돌릴 수 없습니다.`)) return;
        setBusyId(v.id);
        const failed = (text: string) => { setBusyId(null); notice.bad(text); };
        // 공간이 직접 고친 글·사진·권한이 있는 장소는 지우지 않는다(specs/036). 반만 합쳐지지 않게 먼저 본다
        const owned = (id: string) => Promise.all((["space_page_edits", "space_editors", "space_edits", "space_photos"] as const).map(t => supabase.from(t).select("venue_id").eq("venue_id", id).limit(1)));
        const [own, theirs, req, link] = await Promise.all([owned(v.id), owned(target.id),
            supabase.from("space_requests").select("id").eq("venue_id", v.id).in("status", ["new", "sent"]).limit(1),
            supabase.from("space_links").select("id").eq("venue_id", v.id).is("used_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).limit(1)]);
        if ([...own, ...theirs, req, link].some(r => r.error)) { failed("공간이 직접 고친 내용이 있는지 읽지 못해 합치지 않았습니다. 다시 눌러 주세요."); return; }
        if (own.some(r => r.data?.length)) { failed(`「${v.name}」은 공간이 직접 고친 내용이나 고칠 수 있는 계정이 있어 지울 수 없습니다. ${theirs.some(r => r.data?.length) ? `「${target.name}」도 마찬가지라 여기서는 합칠 수 없습니다.` : `「${target.name}」 쪽을 이 장소로 합쳐 주세요.`}`); return; }
        if (req.data?.length || link.data?.length) { failed(`「${v.name}」에 답하지 않은 신청이나 아직 쓰지 않은 확인 링크가 있습니다. «공간 설문 › 고치기»에서 먼저 처리해 주세요.`); return; }
        const aliases = [...new Set([...(target.aliases || []), v.name, ...(v.aliases || [])])];
        const r1 = await supabase.from("venues").update({ aliases, ...stamp() }).eq("id", target.id);
        if (r1.error) { failed(`합치기 실패: ${r1.error.message}`); return; }
        const r2 = await supabase.from("events").update({ venue_id: target.id }).eq("venue_id", v.id);
        if (r2.error) { failed(`행사 옮기기 실패: ${r2.error.message}`); return; }
        const r3 = await supabase.from("venues").delete().eq("id", v.id);
        if (r3.error) { failed(`옛 장소 지우기 실패: ${r3.error.message}`); return; }
        await load();
        setBusyId(null);
        notice.ok(`「${v.name}」을(를) 「${target.name}」에 합쳤습니다.`);
    };

    const list = useMemo(() => {
        const words = plain(q);
        return (venues || []).filter(v => (filter === "all" || v.geo_status === filter) && (!region || v.region === region)
            && (!words || [v.name, ...(v.aliases || []), v.address || ""].some(s => plain(s).includes(words))));
    }, [venues, filter, region, q]);
    const regions = useMemo(() => GN_REGIONS.filter(r => (venues || []).some(v => v.region === r)), [venues]);
    const n = (s: Filter) => venues && venues.filter(v => s === "all" || v.geo_status === s).length;

    return (
        <div>
            <PageHead title="공간·장소 확인" desc="거리 계산에 쓰는 장소 좌표를 확정하고, 확정한 곳의 휴관일·객석을 적습니다."
                help={<ul className="m-0 list-disc space-y-1 pl-5">
                    <li>좌표는 앱의 「내 주변」 거리 계산에 씁니다. 확정된 장소만 공개 화면에 거리가 표시됩니다.</li>
                    <li>검색 후보가 맞으면 «이 위치로 확정», 후보에 없으면 네이버지도에서 찾은 좌표를 「위도,경도」로 붙여 넣고 «좌표로 확정»을 누릅니다.</li>
                    <li>휴관일·객석·구·군은 공개 화면의 «공간 정보»에 나옵니다. 공식 안내에서 확인한 것만 적습니다.</li>
                    <li>이름만 다른 같은 장소는 «같은 장소로 합치기»로 하나로 만듭니다. 행사가 옮겨지고 되돌릴 수 없습니다.</li>
                </ul>} />

            <Tabs label="장소 상태" value={filter} onChange={f => { setFilter(f); setLimit(PAGE); }}
                items={(["pending", "failed", "confirmed", "all"] as const).map(f => ({ key: f, label: f === "all" ? "전체" : STATUS_KO[f], n: n(f) }))} />
            <FilterBar>
                <SearchBox value={q} onChange={v => { setQ(v); setLimit(PAGE); }} placeholder="이름·원래 표기·주소로 찾기" />
                <SelectPill label="지역" value={region} onChange={v => { setRegion(v); setLimit(PAGE); }} options={[{ value: "", label: "지역 전체" }, ...regions.map(r => ({ value: r, label: r }))]} />
            </FilterBar>

            {error && <ErrorNote>{error}</ErrorNote>}
            {!venues ? !error && <Loading /> : <>
                <ResultLine total={list.length} shown={Math.min(limit, list.length)} unit="곳" />
                {list.length === 0 ? <Empty>{q.trim() || region ? "조건에 맞는 장소가 없습니다." : EMPTY_KO[filter]}</Empty> : (
                    <List>
                        {list.slice(0, limit).map(v => (
                            <VenueRow key={v.id} v={v} events={counts && (counts[v.id] || 0)} showStatus={filter === "all"} busy={busyId === v.id}
                                targets={() => venues.filter(x => x.id !== v.id && x.region === v.region && x.geo_status === "confirmed")}
                                onInfo={patch => setVenues(all => (all || []).map(x => x.id === v.id ? { ...x, ...patch } : x))}
                                onCandidate={c => confirmCandidate(v, c)} onPasted={text => confirmPasted(v, text)}
                                onStatus={s => update(v, { geo_status: s })} onMerge={id => merge(v, id)}
                                input={inputs[v.id] ?? {}} onInput={p => setInputs(x => ({ ...x, [v.id]: { ...x[v.id], ...p } }))} />
                        ))}
                    </List>
                )}
                <MoreButton left={list.length - limit} unit="곳" onClick={() => setLimit(x => x + PAGE)} />
            </>}
        </div>
    );
}
