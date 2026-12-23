"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button, Textarea } from "@mantine/core";
import { ImageIcon, Link2, Ticket } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { dayTime, mdw } from "@/lib/adminTime";
import { useAdmin } from "@/components/admin/AdminShell";
import { AdminModal, Card, Empty, ErrorNote, Fold, Inset, List, Loading, MoreButton, PageHead, Pill, ResultLine, Row, Tabs, useNotice, type Tone } from "@/components/admin/ui";

// 오류 신고·행사 제보 처리 (specs/007, 020, 021). 관리자 RLS 로 읽고 상태만 바꾼다.
// 목록은 한눈에 보는 줄, 줄을 누르면 자세히 보기 창이 열리고 처리(반영함·반영 안 함·행사로 등록)는 그 창에서 한다(운영자 11/27).
// 제보 반영은 원문을 확인한 뒤 «행사로 등록»(/admin/events/new) 또는 큐레이션으로 한다 — 여기서 자동 공개하지 않는다(헌장 I)
// 포인트(021): 회원이 보낸 제보를 «반영함»으로 닫으면 DB 트리거가 그 회원에게 100P 를 넣고, «다시 열기»·«반영 안 함»이면 뺀다
// 쿠폰 연락처(020): 관리자만 보인다. 쿠폰을 보낸 뒤 «쿠폰 보냄 · 연락처 지우기»로 지운다. 90일 지난 연락처는 이 화면을 열 때 비운다
type Tip = { title?: string; date_start?: string; date_end?: string; venue?: string; region?: string; url?: string; photo?: boolean };
type Report = {
    id: string; kind: "error" | "tip"; event_id: string | null; user_id: string | null; category: string | null; body: string;
    tip: Tip | null;
    status: "new" | "done" | "rejected"; admin_note: string | null; created_at: string; handled_at: string | null;
    photo_path: string | null; credit_name: string | null; reward_contact: string | null; reward_sent_at: string | null;
    events?: { title: string } | null;
};
type Filter = "new" | "reward" | "all";
// top: 이번 주에 반영된 제보가 많은 회원 순(운영자 11/27 «제일 많이 알리신 두 분은 무조건 당첨»). 로그인 없이 온 제보는 사람을 알 수 없어 뺀다
type Week = { done: number; withContact: number; sent: number; top: { user_id: string; name: string; count: number; hasContact: boolean }[] };

// 색의 뜻: 운영자가 볼 것 = warn, 정상·결정 = ok, 끝난 것 = plain
const STATUS: Record<Report["status"], { label: string; tone: Tone }> = { new: { label: "새로 옴", tone: "warn" }, done: { label: "반영함", tone: "ok" }, rejected: { label: "반영 안 함", tone: "plain" } };
const LIMIT = 200;   // 한 번에 읽는 건수
const PAGE = 30;
const LINK = "font-semibold text-accent";
const CONTACT_KEEP_DAYS = 90;
const NO_BODY = "(설명 없음)";

const safeUrl = (u?: string) => (u && /^https?:\/\//.test(u) ? u : null);
const hostOf = (u?: string) => { try { return new URL(u || "").host.replace(/^www\./, ""); } catch { return ""; } };

/** 이번 주 월요일 0시(한국 시각)의 ISO 시각 */
function weekStartISO(now = new Date()): string {
    const kst = new Date(now.getTime() + 9 * 3600 * 1000);
    const back = (kst.getUTCDay() + 6) % 7;
    return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() - back) - 9 * 3600 * 1000).toISOString();
}

/** 제보에 적힌 내용을 «새 행사» 양식에 채워 여는 주소. 저장하면 이 제보가 «반영함»으로 닫힌다 */
function tipHref(r: { id: string; tip: Tip | null }): string {
    const t = r.tip || {};
    const q = new URLSearchParams({ report: r.id });
    if (t.title) q.set("title", t.title);
    if (t.date_start) q.set("start", t.date_start);
    if (t.date_end) q.set("end", t.date_end);
    if (t.venue) q.set("venue", t.venue);
    if (t.region) q.set("region", t.region);
    if (t.url) q.set("url", t.url);
    return `/admin/events/new?${q.toString()}`;
}

const titleOf = (r: Report) => r.kind === "tip" ? (r.tip?.title || "행사 제보") : (r.events?.title || "오류 신고");
/** 날짜·장소 한 줄. 목록은 «12/31 (목)», 창은 적힌 날짜 그대로 */
function whenWhere(t: Tip | null, day: (d: string) => string = d => d): string {
    if (!t) return "";
    return [
        t.date_start ? `${day(t.date_start)}${t.date_end && t.date_end !== t.date_start ? ` ~ ${day(t.date_end)}` : ""}` : "",
        t.venue ? `${t.venue}${t.region ? ` (${t.region})` : ""}` : (t.region || ""),
    ].filter(Boolean).join(" · ");
}
const listDay = (d: string) => mdw(d) || d;

function KindPill({ r }: { r: Report }) {
    return <Pill>{r.kind === "error" ? "오류 신고" : "행사 제보"}</Pill>;
}

/** 분류·보낸 사람·적립·쿠폰 표시(배지 대신 글로) */
const factsOf = (r: Report) => [
    r.category, r.user_id ? "회원" : "로그인 없이",
    r.kind === "tip" && r.user_id && r.status === "done" && "100P 적립",
    r.reward_sent_at && `쿠폰 보냄 ${dayTime(r.reward_sent_at).split(" ")[0]}`,
].filter(Boolean).join(" · ");

function ReportRow({ r, showStatus, onOpen }: { r: Report; showStatus: boolean; onOpen: () => void }) {
    const line = r.kind === "tip" ? whenWhere(r.tip, listDay) : "";
    return (
        <Row title={titleOf(r)} titleLabel={`${titleOf(r)} 자세히 보기`} onOpen={onOpen}
            badges={<><KindPill r={r} />{showStatus && <Pill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Pill>}</>}
            meta={<>
                {line && <span className="block text-ink">{line}</span>}
                <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span>{factsOf(r)}</span>
                    {r.tip?.url && <span className="inline-flex items-center gap-1"><Link2 size={13} aria-hidden />{hostOf(r.tip.url) || "링크"}</span>}
                    {r.tip?.photo && <span className="inline-flex items-center gap-1"><ImageIcon size={13} aria-hidden />{r.photo_path ? "사진" : "사진 없음"}</span>}
                    {r.reward_contact && <span className="inline-flex items-center gap-1 font-semibold text-accent"><Ticket size={13} aria-hidden />쿠폰 연락처</span>}
                    {r.credit_name && <span>제보: {r.credit_name}</span>}
                    {r.admin_note && <span>메모 있음</span>}
                </span>
            </>}
            body={r.body && r.body !== NO_BODY ? r.body : undefined}
            right={<>
                <span className="pica-num text-[12.5px] text-ink-soft">{dayTime(r.created_at)}</span>
                <Button size="xs" radius="xl" variant="default" className="ml-auto sm:ml-0" onClick={onOpen}>자세히 보기</Button>
            </>} />
    );
}

const topLine = (w: Week, n: number) => w.top.slice(0, n).map((t, i) => `${i + 1}. ${t.name} ${t.count}건`).join(" ");

/** 이번 주 쿠폰 요약(전문). «쿠폰 대상»에서는 펼치고 다른 보기에서는 접는다 */
function WeekSummary({ week }: { week: Week }) {
    return (
        <Card className="text-[13.5px] leading-relaxed text-ink [overflow-wrap:anywhere]">
            <p>
                <b>이번 주(월~일) 반영한 제보 {week.done}건</b> · 연락처를 남긴 제보 {week.withContact}건 · 쿠폰 보냄 {week.sent}건.
                {" "}12월까지 매주 5명에게 커피 쿠폰을 보냅니다(같은 사람 한 주 1장, 당첨은 인스타그램과 카카오톡 채널에 공지). 보낸 뒤 «쿠폰 보냄 · 연락처 지우기»를 눌러 주세요. 보내지 않은 연락처는 {CONTACT_KEEP_DAYS}일 뒤 지워집니다.
            </p>
            <p className="mt-1.5">
                <b>이번 주 많이 알린 회원</b>(반영된 제보 수, 위 두 사람은 무조건 당첨):{" "}
                {week.top.length === 0 ? "아직 없음" : week.top.map((t, i) => (
                    <span key={t.user_id}>{i > 0 && " · "}{i < 2 ? <b>{i + 1}. {t.name} {t.count}건</b> : <>{i + 1}. {t.name} {t.count}건</>}{!t.hasContact && <span className="text-ink-soft"> (연락처 없음)</span>}</span>
                ))}
                {week.top.length > 2 && week.top[1].count === week.top[2].count && <span className="text-ink-soft"> — 2위와 3위가 같은 건수입니다. 누구를 넣을지는 직접 정해 주세요.</span>}
            </p>
        </Card>
    );
}

export default function AdminReportsPage() {
    const { counts, reload: reloadCounts } = useAdmin();
    const notice = useNotice();
    const [filter, setFilter] = useState<Filter>("new");
    const [rows, setRows] = useState<Report[] | null>(null);
    const [week, setWeek] = useState<Week | null>(null);
    const [weekError, setWeekError] = useState(false);
    const [readError, setReadError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);   // 처리하다 난 오류(창 안에 보인다)
    const [shown, setShown] = useState(PAGE);
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [photos, setPhotos] = useState<Record<string, string>>({});   // 제보 id → 10분짜리 사진 주소 또는 "none"
    const [openId, setOpenId] = useState<string | null>(null);

    const load = useCallback(async () => {
        let q = supabase.from("reports").select("*, events(title)").order("created_at", { ascending: false }).limit(LIMIT);
        if (filter === "new") q = q.eq("status", "new");
        if (filter === "reward") q = q.eq("kind", "tip").eq("status", "done").not("reward_contact", "is", null);
        const { data, error } = await q;
        setReadError(error ? error.message : null);
        setRows((data || []) as Report[]);
        // 이번 주(월~일) 반영한 제보: 쿠폰 5명을 고르는 바탕
        const { data: w, error: wErr } = await supabase.from("reports").select("user_id,reward_contact,reward_sent_at")
            .eq("kind", "tip").eq("status", "done").gte("handled_at", weekStartISO()).limit(500);
        setWeekError(!!wErr);
        if (w) {
            const by = new Map<string, { count: number; hasContact: boolean }>();
            for (const x of w as { user_id: string | null; reward_contact: string | null }[]) {
                if (!x.user_id) continue;
                const cur = by.get(x.user_id) || { count: 0, hasContact: false };
                by.set(x.user_id, { count: cur.count + 1, hasContact: cur.hasContact || !!x.reward_contact });
            }
            const ranked = [...by.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 5);
            const { data: names } = ranked.length
                ? await supabase.from("profiles").select("id,nickname").in("id", ranked.map(r => r[0]))
                : { data: [] as { id: string; nickname: string | null }[] };
            const nameOf = new Map((names || []).map(n => [n.id as string, (n.nickname as string | null)?.trim() || "별명 없음"]));
            setWeek({
                done: w.length, withContact: w.filter(x => x.reward_contact).length, sent: w.filter(x => x.reward_sent_at).length,
                top: ranked.map(([user_id, v]) => ({ user_id, name: nameOf.get(user_id) || "별명 없음", ...v })),
            });
        }
    }, [filter]);

    // 90일 지난 쿠폰 연락처는 화면을 열 때 비운다(개인정보처리방침). 정리 작업(leaflet_queue.py --cleanup)도 같은 일을 한다
    useEffect(() => {
        const before = new Date(Date.now() - CONTACT_KEEP_DAYS * 86400000).toISOString();
        supabase.from("reports").update({ reward_contact: null }).not("reward_contact", "is", null).lt("created_at", before).then(() => undefined);
    }, []);

    useEffect(() => { load(); }, [load]);

    const open = rows?.find(r => r.id === openId) || null;

    // 자세히 보기 창을 열면 사진을 바로 불러온다(관리자에게만 열리는 10분짜리 주소)
    useEffect(() => {
        if (!open?.photo_path || photos[open.id]) return;
        const { id, photo_path } = open;
        supabase.storage.from("leaflets").createSignedUrl(photo_path, 600)
            .then(({ data, error }) => setPhotos(p => ({ ...p, [id]: error || !data?.signedUrl ? "none" : data.signedUrl })));
    }, [open, photos]);

    const handle = async (r: Report, status: "done" | "rejected" | "new") => {
        const { data, error } = await supabase.from("reports")
            .update({ status, admin_note: notes[r.id] ?? r.admin_note, handled_at: status === "new" ? null : new Date().toISOString() })
            .eq("id", r.id).select("status");
        if (error || !data?.length) { setError(error?.message || "저장하지 못했습니다(권한 확인)"); return; }
        setOpenId(null);
        notice.ok(`${status === "new" ? "다시 열었습니다" : `«${STATUS[status].label}»으로 저장했습니다`}: ${titleOf(r)}`);
        load();
        reloadCounts();   // 메뉴의 대기 숫자도 바로 맞춘다
    };

    const rewardSent = async (r: Report) => {
        const { data, error } = await supabase.from("reports")
            .update({ reward_contact: null, reward_sent_at: new Date().toISOString() })
            .eq("id", r.id).select("id");
        if (error || !data?.length) { setError(error?.message || "지우지 못했습니다(권한 확인)"); return; }
        setError(null);
        notice.ok("쿠폰 보냄으로 적고 연락처를 지웠습니다");
        load();
    };

    const emptyText = filter === "new" ? "새로 온 신고·제보가 없습니다."
        : filter === "reward" ? "반영한 제보 가운데 연락처가 남아 있는 것이 없습니다."
        : "아직 신고·제보가 없습니다.";

    const newItem = counts?.errors.some(e => e.startsWith("신고·제보:")) ? null : counts?.items.find(i => i.key === "reports");
    const openDetail = (id: string) => { setError(null); setOpenId(id); };
    const closeDetail = () => { setError(null); setOpenId(null); };

    return (
        <div>
            <PageHead title="신고·제보" desc="이용자가 보낸 «정보가 틀렸어요»와 «행사 제보»입니다. 줄을 누르면 열리는 창에서 처리합니다." />
            <Tabs label="보기" value={filter} onChange={k => { setFilter(k); setShown(PAGE); }}
                items={[{ key: "new", label: "새로 온 것", n: newItem?.count }, { key: "reward", label: "쿠폰 대상" }, { key: "all", label: "전체" }]} />
            {weekError ? <ErrorNote>이번 주 쿠폰 요약을 읽지 못했습니다.</ErrorNote> : week && (filter === "reward"
                ? <div className="mt-3"><WeekSummary week={week} /></div>
                : <Fold title={`이번 주 반영 ${week.done} · 쿠폰 보냄 ${week.sent} · 많이 알린 회원 ${topLine(week, 2) || "아직 없음"}`}><WeekSummary week={week} /></Fold>)}
            {readError ? <ErrorNote>신고·제보를 읽지 못했습니다: {readError}</ErrorNote> : rows === null ? <Loading /> : rows.length === 0 ? <Empty>{emptyText}</Empty> : <>
                <ResultLine total={rows.length} shown={Math.min(shown, rows.length)} right={rows.length >= LIMIT ? `최근 ${LIMIT}건까지만 읽습니다` : undefined} />
                <List>{rows.slice(0, shown).map(r => <ReportRow key={r.id} r={r} showStatus={filter === "all"} onOpen={() => openDetail(r.id)} />)}</List>
                <MoreButton left={rows.length - shown} onClick={() => setShown(shown + PAGE)} />
            </>}

            <AdminModal opened={!!open} onClose={closeDetail} title={`${open?.kind === "error" ? "오류 신고" : "행사 제보"} 자세히 보기`}>
                {open && (
                    <div className="grid gap-3 text-[14px] text-ink">
                        <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                                <KindPill r={open} /><Pill tone={STATUS[open.status].tone}>{STATUS[open.status].label}</Pill>
                                <span className="text-[12.5px] text-ink-soft">{factsOf(open)}</span>
                            </div>
                            <p className="mt-1.5 text-[18px] font-bold leading-snug [overflow-wrap:anywhere]">{titleOf(open)}</p>
                            <p className="mt-0.5 text-[12.5px] text-ink-soft">받음 {dayTime(open.created_at)}{open.handled_at ? ` · 처리 ${dayTime(open.handled_at)}` : ""}</p>
                        </div>

                        {open.kind === "error" && open.event_id && (
                            <Link href={`/events/${open.event_id}`} target="_blank" className={LINK}>신고된 행사 화면 열기</Link>
                        )}
                        {open.kind === "tip" && open.tip && (
                            <div className="grid gap-1.5">
                                <p><span className="text-ink-soft">날짜·장소 </span>{whenWhere(open.tip) || "적지 않음"}</p>
                                <p className="[overflow-wrap:anywhere]">
                                    <span className="text-ink-soft">원문 링크 </span>
                                    {open.tip.url
                                        ? (safeUrl(open.tip.url) ? <a href={safeUrl(open.tip.url)!} target="_blank" rel="noopener noreferrer" className={LINK}>{open.tip.url}</a> : open.tip.url)
                                        : "없음(사진으로 보냄)"}
                                </p>
                                {open.tip.photo && (
                                    !open.photo_path ? <p className="text-ink-soft">사진 없음(올리기 실패했거나 보관 기간이 지나 지움)</p>
                                        : photos[open.id] === "none" ? <p className="text-ink-soft">사진 없음(올리기 실패)</p>
                                            : photos[open.id] ? (
                                                <a href={photos[open.id]} target="_blank" rel="noopener noreferrer">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img src={photos[open.id]} alt="제보 사진" className="max-h-[420px] max-w-full rounded-lg" />
                                                </a>
                                            ) : <Loading>사진을 불러오는 중…</Loading>
                                )}
                                {open.event_id && <Link href={`/events/${open.event_id}`} target="_blank" className={LINK}>등록한 행사 보기</Link>}
                                {open.credit_name && <p><span className="text-ink-soft">표시 이름 </span><b>제보: {open.credit_name}</b> <span className="text-ink-soft">(«행사로 등록»할 때 행사 화면에 넣을 수 있음)</span></p>}
                            </div>
                        )}

                        <Inset>
                            <span className="mb-0.5 block text-[12px] text-ink-soft">보낸 글</span>
                            <span className="block whitespace-pre-wrap text-[14px] [overflow-wrap:anywhere]">{open.body}</span>
                        </Inset>

                        {open.reward_contact && (
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="[overflow-wrap:anywhere]">쿠폰 연락처: <b>{open.reward_contact}</b></span>
                                <Button size="xs" radius="xl" variant="default" onClick={() => rewardSent(open)}>쿠폰 보냄 · 연락처 지우기</Button>
                            </div>
                        )}

                        <Textarea
                            size="sm" autosize minRows={2} label="처리 메모(관리자만 봄)" placeholder="확인한 내용, 반영하지 않는 까닭 등"
                            value={notes[open.id] ?? open.admin_note ?? ""}
                            onChange={e => { const v = e.currentTarget.value; setNotes(n => ({ ...n, [open.id]: v })); }}
                        />
                        {open.kind === "tip" && open.user_id && open.status !== "done" && (
                            <p className="text-[12.5px] text-ink-soft">«반영함» 또는 «행사로 등록»으로 닫으면 보낸 회원에게 100포인트가 쌓입니다. 다시 열거나 «반영 안 함»으로 바꾸면 빠집니다.</p>
                        )}
                        {/* 누른 단추 바로 위에 적는다(사진이 있으면 창이 길어 맨 위에 적으면 보이지 않는다) */}
                        {error && <ErrorNote className="">처리하지 못했습니다: {error}</ErrorNote>}
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            {open.status !== "new" && <Button size="xs" radius="xl" color="gray" variant="subtle" onClick={() => handle(open, "new")}>다시 열기</Button>}
                            {open.status !== "rejected" && <Button size="xs" radius="xl" color="red" variant="light" onClick={() => handle(open, "rejected")}>반영 안 함</Button>}
                            {open.status !== "done" && <Button size="xs" radius="xl" variant={open.kind === "tip" ? "default" : "filled"} onClick={() => handle(open, "done")}>반영함</Button>}
                            {open.kind === "tip" && open.status !== "done" && <Button size="xs" radius="xl" component={Link} href={tipHref(open)}>행사로 등록</Button>}
                        </div>
                    </div>
                )}
            </AdminModal>
        </div>
    );
}
