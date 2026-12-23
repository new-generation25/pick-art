"use client";

// 웹·블로그·KOPIS 수집분(raw_posts COLLECTED·PENDING) 가운데 정기 실행(collector/tools/publish_verified.py)이 공개하지 않고 남긴 것.
// 운영자 2026-11-29: «자동 공개 대기의 뜻은 자동으로 공개될 예정이라는 뜻», «이미 분류나 데이터 준비가 다 됐다는 뜻이고»,
// «그러면 사람판단으로 가야 하는거 아니야?» → 두 자리로 나눈다(피카 디자인 세션이 전달, 그 세션 기록에서 원문 확인).
//   «자동 공개 대기»(mode="ready") — 검사(링크·중복·포스터)를 다 통과하고 공개일(오늘+60일 안)만 기다리는 글.
//       정기 실행이 content.publish_hold.reason = ready_waiting_date 로 표시한 것만. 할 일 없음.
//   «사람 판단»(mode="human") — 그대로 두면 공개되지 않는 글. 이유별로 묶고 할 일을 보인다:
//       날짜 없음 → 날짜 넣기 / 포스터 없음·받지 못함·안내 그림뿐 → 공식 포스터 주소 넣기 또는 «반영 안 함» /
//       검증에서 멈춤(원본 링크 실패·극장 영화·쉬는 출처, 이유 기록 없음) → 실제 이유 / 아직 검사 전(60일 뒤, 검사 기록 없음)
//   이미 끝난 것은 다음 정기 실행이 «만료»로 정리한다(한 줄 안내).
// «공개 승인»은 그 자리에서 서버가 확인해 공개한다(specs/031). 날짜·포스터 주소만 저장한 글은 다음 정기 실행이 다시 검사한다(헌장 I).
// 2026-12-05 운영자 «검증에서 멈춤은.. 왜 멈춰만 있는거야? 사람판단으로 공개승인도 못하게 되어있고»: 멈춘 글(대부분 «쉬는 출처» —
// 접속하지 않기로 한 누리집이라 정기 실행이 원문 링크를 열지 못한다)과 날짜 없는 글에 «공개 승인»을 둔다. 운영자가 원문을 보고
// 승인하면(content.publish_approved_at) 정기 실행이 쉬는 출처의 링크·그림 요청을 건너뛰고 날짜·중복만 검사해 공개한다.

import { useMemo, useState, type ReactNode } from "react";
import { CheckCircle, XCircle } from "lucide-react";
import { Button } from "@mantine/core";
import { supabase } from "@/lib/supabase";
import { todayKST } from "@/lib/utils";
import { md } from "@/lib/adminTime";
import { DateFields, JudgeCard } from "./JudgeCard";
import { rejectedContent, useRejectDialog, withEdits } from "./rejectReason";
import { useAdmin } from "@/components/admin/AdminShell";
import { Empty, Fold, Loading, MoreButton, SectionHead } from "@/components/admin/ui";
import { publishNow, publishSummary } from "./publishNow";
import { askFarPublish, isFar } from "@/lib/publishRules";

export interface CollectedPost {
    id: string;
    source: string;
    source_url: string;
    content: Record<string, unknown> & { title?: string; ai_suggestion?: Record<string, string | undefined> };
    image_urls: string[];
    collected_at: string;
    status: string;
}

/** ready: 자동 공개 대기 / ended: 끝남(만료 예정) / 나머지는 사람 판단 */
export type Kind = "ready" | "nodate" | "poster" | "stuck" | "unchecked" | "ended";
const ISO = /^20\d\d-\d\d-\d\d$/;
const WINDOW_DAYS = 60;   // 정기 실행의 공개 범위(오늘~60일 뒤, collector/main.py)

/** 정기 실행이 공개하지 않은 수집분에 남기는 이유(collector/tools/publish_verified.py) */
export type PublishHold = { reason?: string; detail?: string; at?: string };
export const POSTER_HOLDS = ["no_poster", "poster_unreachable", "placeholder_only"];
export const READY = "ready_waiting_date";
export function holdOf(p: { content?: Record<string, unknown> | null }): PublishHold | null {
    const h = p.content?.publish_hold;
    return h && typeof h === "object" ? (h as PublishHold) : null;
}
const HOLD_TEXT: Record<string, string> = {
    no_poster: "포스터 없음 — 원문에 그림이 없습니다",
    poster_unreachable: "포스터를 받지 못함 — 그림 주소는 있지만 받지 못했습니다(접속이 막힌 사이트 등)",
    placeholder_only: "포스터 없음 — 안내 그림(«이미지 준비 중»·아이콘 등)뿐입니다",
    link_failed: "원본 링크가 열리지 않음",
    movie: "극장 영화라 넣지 않음",
    paused_source: "쉬는 출처라 이번 회차에 검사하지 않음",
    ready_waiting_date: "검사 통과 — 공개일만 기다림",
    no_date: "날짜 없음 — 시작일·끝나는 날을 읽지 못함",
    no_original_link: "원문 페이지 없음 — 공공데이터 자료라 확인할 원문 주소가 없습니다(공식 안내 주소를 찾으면 원문으로)",
};
/** 이유 한 줄. 이유 칸이 없으면 짐작하지 않고 «기록 없음»이라고 쓴다 */
export function holdText(h: PublishHold | null): string {
    if (!h?.reason) return "이유 기록 없음 — 다음 정기 실행(10:00·16:00)이 이유를 남깁니다";
    return `${HOLD_TEXT[h.reason] || h.reason}${h.detail ? ` (${h.detail})` : ""}`;
}

function addDays(day: string, n: number): string {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

export function kindOf(p: CollectedPost, today: string): Kind {
    const a = p.content?.ai_suggestion || {};
    const s = a.date_start || "", e = a.date_end || "";
    if (!ISO.test(s) || !ISO.test(e)) return "nodate";
    if (e < today) return "ended";
    const r = holdOf(p)?.reason || "";
    if (r === READY) return "ready";
    if (POSTER_HOLDS.includes(r)) return "poster";
    // 쉬는 출처라 검사하지 않은 글이 공개 범위(오늘~60일) 밖이면 아직 판단할 때가 아니다 → «아직 검사 전»
    // (운영자 2026-12-05 «둘 다 고쳐» — 창원문화재단 2027년 공연 68건이 «검증에서 멈춤»에 있었다)
    if (r === "paused_source" && s > addDays(today, WINDOW_DAYS)) return "unchecked";
    // 쉬는 출처인데 받아 둔 그림이 없으면(부산 공공데이터 API 다봄 자료) 승인해도 공개되지 않는다 → «포스터 없음»
    if (r === "paused_source" && !(p.image_urls || []).length && !a.poster_url) return "poster";
    if (r) return "stuck";
    return s > addDays(today, WINDOW_DAYS) ? "unchecked" : "stuck";
}
/** 사람 판단에 들어가는 수집분인가(자동 공개 대기·끝난 것·아직 검사 전 빼고).
 *  «아직 검사 전(60일 뒤 행사)»은 공개 범위 밖이라 사람이 할 일이 없다 — 운영자 2026-12-06 «사람판단도 1차적으로 선별이 되서 올라와야지»
 *  (사람 판단 72건 가운데 66건이 창원문화재단 2027년 공연 같은 «아직 검사 전»이었다). 같은 기준을 lib/adminCounts.ts collectedHuman 이 쓴다 */
export const needsHuman = (k: Kind) => k !== "ready" && k !== "ended" && k !== "unchecked";

const HEAD: Record<Exclude<Kind, "ready" | "ended">, { title: string; todo: string }> = {
    nodate: { title: "날짜 없음", todo: "원문에서 시작일·끝나는 날을 확인해 넣고 «공개 승인»을 누르세요. «날짜 저장»만 하면 다음 정기 실행이 다시 검사합니다." },
    poster: { title: "포스터 없음·받지 못함", todo: "포스터 없는 행사는 공개하지 않습니다. 공식 포스터 주소를 넣거나 «반영 안 함»을 누르세요." },
    stuck: { title: "검증에서 멈춤", todo: "원문을 열어 날짜·장소·포스터를 확인하고 «공개 승인»을 누르거나 «반영 안 함»을 누르세요. 쉬는 출처는 정기 실행이 원문을 열지 않아 승인 없이는 공개되지 않습니다." },
    unchecked: { title: "아직 검사 전(60일 뒤 행사)", todo: "다음 정기 실행이 링크·중복·포스터를 미리 검사합니다. 통과하면 «자동 공개 대기»로 갑니다. 쉬는 출처 글은 공개 범위(60일)에 들어오면 «검증에서 멈춤»으로 옮겨져 승인을 기다립니다." },
};

/** 수집분(COLLECTED·PENDING) 공개 승인 — 카드와 자세히 보기 창이 같이 쓴다(운영자 2026-12-07 «카드안에서의 버튼도 통일»).
 *  날짜를 확인하고, 승인 표시를 쓴 뒤 바로 공개(specs/031)를 부른다. 확인 창에서 취소하면 { } */
export async function approveCollected(p: CollectedPost, start: string, end: string, email: string | undefined, today: string): Promise<{ error?: string; note?: string; next?: CollectedPost }> {
    if (!ISO.test(start) || !ISO.test(end)) return { error: "공개하려면 시작일과 끝나는 날을 넣어 주세요." };
    if (end < start) return { error: "끝나는 날이 시작일보다 앞입니다." };
    if (end < today) return { error: "이미 끝난 날짜입니다." };
    if (!window.confirm(`«${p.content?.title || "제목 없음"}»을(를) 공개 승인할까요?

원문(누리집)을 열어 날짜·장소·포스터를 확인했을 때만 승인해 주세요.
승인하면 바로 날짜·중복·포스터를 확인해 공개합니다. 걸리면 이유를 알려 드리고, 승인은 남아 다음 정기 실행이 다시 확인합니다.`)) return {};
    const farOk = askFarPublish(isFar(start, today) ? [String(p.content?.title || "제목 없음")] : []);
    const { data: cur, error: readErr } = await supabase.from("raw_posts").select("status,content").eq("id", p.id).maybeSingle();
    if (readErr || !cur || !["COLLECTED", "PENDING"].includes(cur.status)) return { error: "그사이 상태가 바뀌었습니다. 머리 줄 «새로고침»을 눌러 주세요." };
    const c0 = (cur.content || {}) as Record<string, unknown>;
    const prevSug = (c0.ai_suggestion || {}) as Record<string, string | undefined>;
    const changes = [{ field: "date_start", before: prevSug.date_start, after: start }, { field: "date_end", before: prevSug.date_end, after: end }]
        .filter(x => x.before !== x.after);
    const edited = changes.length ? withEdits(c0, email, changes) : c0;
    const content = {
        ...edited, ai_suggestion: { ...prevSug, date_start: start, date_end: end, ...(changes.length ? { date_by: "admin" } : {}) },
        publish_approved_at: new Date().toISOString(), publish_approved_by: email,
        ...(farOk ? { window_ok_by_admin: { at: new Date().toISOString(), by: email } } : {}),
    };
    const { data, error } = await supabase.from("raw_posts").update({ content }).eq("id", p.id).in("status", ["COLLECTED", "PENDING"]).select("id");
    if (error || !data?.length) return { error: `승인하지 못했습니다: ${error?.message || "권한 확인"}` };
    // 바로 공개(specs/031): 서버가 날짜·중복·포스터·링크를 보고 공개한다
    let note = "";
    try { note = publishSummary(await publishNow([p.id])); }
    catch (e) { note = `승인은 저장했지만 바로 공개하지 못했습니다(${e instanceof Error ? e.message : e}). 다음 정기 실행이 확인합니다.`; }
    const { data: after } = await supabase.from("raw_posts").select("status,content").eq("id", p.id).maybeSingle();
    return { note, next: { ...p, status: after?.status || p.status, content: (after?.content as CollectedPost["content"]) || content } };
}

/** 이 갈래의 수집분을 카드에서 공개 승인할 수 있나(날짜 없음·검증에서 멈춤) */
export const canApproveCollected = (k: Kind) => k === "nodate" || k === "stuck";

/** 수집분 카드 하나(공개 판단 «최근 결과»도 승인한 수집분을 이 카드로 보인다 — 자세히 창과 같은 단추).
 *  showTodo: 할 일 문장을 카드에 적는다. 묶음 안에서는 묶음 제목이 한 번 적으므로 넣지 않고, 홀로 나오는 «최근 결과»에서만 넣는다 */
export function CollectedCard({ p, kind, today, showTodo, onDone, onOpen }: { p: CollectedPost; kind: Kind; today: string; showTodo?: boolean; onDone: (id: string, next: CollectedPost | null) => void; onOpen?: (p: CollectedPost) => void }) {
    const a = p.content?.ai_suggestion || {};
    const [start, setStart] = useState(ISO.test(a.date_start || "") ? a.date_start! : "");
    const [end, setEnd] = useState(ISO.test(a.date_end || "") ? a.date_end! : "");
    const [poster, setPoster] = useState("");
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState("");
    const { email } = useAdmin();
    const { ask: askReject, dialog: rejectDialog } = useRejectDialog();

    // content 는 jsonb 라 통째로 바뀐다 → 쓰기 직전에 최신 값을 다시 읽어 고칠 칸만 바꾼다(정기 실행이 쓴 키를 지우지 않게)
    const patchSuggestion = async (patch: Record<string, string>) => {
        setBusy(true); setMsg("");
        const { data: cur, error: readErr } = await supabase.from("raw_posts").select("status,content").eq("id", p.id).maybeSingle();
        if (readErr || !cur || !["COLLECTED", "PENDING"].includes(cur.status)) {
            setBusy(false); setMsg("그사이 상태가 바뀌었습니다. 머리 줄 «새로고침»을 눌러 주세요."); return;
        }
        const prevSug = ((cur.content || {}).ai_suggestion || {}) as Record<string, string | undefined>;
        // 고치기 전 값을 admin_edits 에 남긴다(운영자 2026-11-29 반려·수정 기록)
        const edited = withEdits((cur.content || {}) as Record<string, unknown>, email || undefined,
            Object.entries(patch).filter(([k]) => !k.endsWith("_by")).map(([k, v]) => ({ field: k, before: prevSug[k], after: v })));
        const content = { ...edited, ai_suggestion: { ...prevSug, ...patch } };
        const { data, error } = await supabase.from("raw_posts").update({ content }).eq("id", p.id).in("status", ["COLLECTED", "PENDING"]).select("id");
        setBusy(false);
        if (error || !data?.length) { setMsg(`저장하지 못했습니다: ${error?.message || "권한 확인"}`); return; }
        onDone(p.id, { ...p, content });
    };
    const saveDates = () => {
        if (!ISO.test(start) || !ISO.test(end)) { setMsg("시작일과 끝나는 날을 모두 넣어 주세요."); return; }
        if (end < start) { setMsg("끝나는 날이 시작일보다 앞입니다."); return; }
        if (end < today) { setMsg("이미 끝난 날짜입니다."); return; }
        patchSuggestion({ date_start: start, date_end: end, date_by: "admin" });
    };
    // 정기 실행의 포스터 찾기는 ai_suggestion.poster_url 도 본다(find_poster) — 공식 출처의 원본 포스터 주소만
    const savePoster = () => {
        if (!/^https?:\/\/\S+/.test(poster.trim())) { setMsg("http 로 시작하는 공식 포스터 그림 주소를 넣어 주세요."); return; }
        patchSuggestion({ poster_url: poster.trim(), poster_by: "admin" });
    };

    const approved = typeof p.content?.publish_approved_at === "string" && !!p.content.publish_approved_at;
    const approve = async () => {
        setBusy(true); setMsg("");
        const r = await approveCollected(p, start, end, email || undefined, today);
        setBusy(false);
        if (r.error) { setMsg(r.error); return; }
        if (!r.next) return;   // 확인 창에서 취소
        alert(r.note);
        onDone(p.id, r.next);
    };

    const reject = async () => {
        const choice = await askReject(String(p.content?.title || "제목 없음"));
        if (!choice) return;
        setBusy(true); setMsg("");
        const { data: cur } = await supabase.from("raw_posts").select("status,content").eq("id", p.id).maybeSingle();
        if (!cur || !["COLLECTED", "PENDING"].includes(cur.status)) { setBusy(false); setMsg("그사이 상태가 바뀌었습니다. 머리 줄 «새로고침»을 눌러 주세요."); return; }
        const content = rejectedContent((cur.content || {}) as Record<string, unknown>, choice, email || undefined, cur.status);
        const { data, error } = await supabase.from("raw_posts").update({ status: "REJECTED", content }).eq("id", p.id).in("status", ["COLLECTED", "PENDING"]).select("id");
        setBusy(false);
        if (error || !data?.length) { setMsg(`처리하지 못했습니다: ${error?.message || "상태가 바뀜"}`); return; }
        onDone(p.id, null);
    };

    const reasonText = kind === "nodate" ? "날짜 없음 — 시작일·끝나는 날을 읽지 못함"
        : kind === "unchecked" ? `${md(a.date_start || "")} 시작 — 링크·중복·포스터 검사 전${holdOf(p)?.reason === "paused_source" ? " · 쉬는 출처" : ""} · ${md(addDays(a.date_start || "", -WINDOW_DAYS))}쯤 검사`
            : kind === "ready" ? `검사 통과 — ${md(addDays(a.date_start || "", -WINDOW_DAYS))}쯤 공개(시작 60일 전)` : holdText(holdOf(p));
    const todo = kind === "ready" ? "할 일 없음 — 공개일이 되면 정기 실행이 그대로 공개합니다. 공개하지 않을 글이면 «반영 안 함»." : HEAD[kind as keyof typeof HEAD]?.todo;
    const line = msg || (approved ? "승인됨 — 다음 정기 실행(10:00·16:00)이 날짜·중복을 확인한 뒤 공개합니다." : showTodo ? todo : "");
    // 모양은 공개 판단의 다른 탭과 같은 카드(JudgeCard). 단추만 다르다: 날짜 저장 / 포스터 주소 저장 / 반영 안 함
    return (<>
        {rejectDialog}
        <JudgeCard post={p} onOpen={onOpen ? () => onOpen(p) : undefined}
            reason={{ text: reasonText, tone: kind === "poster" || kind === "stuck" ? "red" : "dimmed", label: kind === "ready" || kind === "unchecked" ? "지금 상태" : "공개 안 된 이유" }}
            extra={kind === "poster"
                ? <input className="h-9 w-full min-w-0 rounded-[8px] border border-line bg-card px-2 text-[16px] text-ink sm:text-[14px]" value={poster} onChange={e => setPoster(e.currentTarget.value)} placeholder="공식 포스터 그림 주소 https://" aria-label="공식 포스터 그림 주소" />
                : canApproveCollected(kind) ? <DateFields start={start} end={end} onStart={setStart} onEnd={setEnd} /> : undefined}
            actions={<>
                <Button variant="default" size="xs" disabled={busy} onClick={reject} leftSection={<XCircle size={14} />}>반영 안 함</Button>
                {kind === "poster" && <Button color="teal" size="xs" disabled={busy} onClick={savePoster} leftSection={<CheckCircle size={14} />}>포스터 주소 저장</Button>}
                {(kind === "nodate" || kind === "stuck") && !approved && <Button variant="default" size="xs" disabled={busy} onClick={saveDates}>날짜 저장</Button>}
                {canApproveCollected(kind) && <Button color="teal" size="xs" disabled={busy || approved} onClick={approve} leftSection={<CheckCircle size={14} />}>{approved ? "승인됨" : "공개 승인"}</Button>}
            </>}
            note={line ? <p className={`text-[13px] leading-relaxed ${msg ? "font-semibold text-bad" : approved ? "text-accent" : "text-ink-soft"}`} role="status">{line}</p> : undefined}
        />
    </>);
}

const PAGE = 20;   // 한 번에 그리는 카드 수
/** 카드 목록을 20개씩 끊어 그린다(수집분 묶음·최근 결과·반영 안 한 것) */
export function CardList<T>({ items, render }: { items: T[]; render: (item: T) => ReactNode }) {
    const [shown, setShown] = useState(PAGE);
    return <><div className="grid gap-3">{items.slice(0, shown).map(render)}</div><MoreButton left={items.length - shown} onClick={() => setShown(n => n + PAGE)} /></>;
}

/** mode: «자동 공개 대기»(ready) 탭은 검사를 통과하고 공개일만 기다리는 글, «사람 판단»(human) 탭 아래쪽은 자동으로 공개되지 않는 글 */
export function CollectedQueue({ posts, loading, onChanged, onOpen, mode }: { posts: CollectedPost[]; loading: boolean; onChanged: (id: string, next: CollectedPost | null) => void; onOpen?: (p: CollectedPost) => void; mode: "ready" | "human" }) {
    const today = todayKST();
    const groups = useMemo(() => {
        const g: Record<Kind, CollectedPost[]> = { ready: [], nodate: [], poster: [], stuck: [], unchecked: [], ended: [] };
        for (const p of posts) g[kindOf(p, today)].push(p);
        const byStart = (x: CollectedPost, y: CollectedPost) => (x.content.ai_suggestion?.date_start || "").localeCompare(y.content.ai_suggestion?.date_start || "");
        g.ready.sort(byStart); g.poster.sort(byStart); g.stuck.sort(byStart); g.unchecked.sort(byStart);
        return g;
    }, [posts, today]);

    if (loading) return <Loading />;

    // «아직 검사 전(60일 뒤 행사)»은 사람 판단에서 빼고 이 탭 아래 접힌 묶음에 둔다(운영자 2026-12-06 «자동공개 대기 아래.»)
    // 두 목록 모두 다른 탭과 같은 카드(운영자 2026-12-07 «모든 카드형태 표시 동일하게 규격화», «모든 카드엔 원본 소스링크보기»)
    const cards = (list: CollectedPost[], k: Kind) => <CardList items={list} render={p => <CollectedCard key={p.id} p={p} kind={k} today={today} onDone={onChanged} onOpen={onOpen} />} />;
    if (mode === "ready") {
        return (
            <div>
                {groups.ready.length === 0 ? <Empty>공개일을 기다리는 글이 없습니다.</Empty> : cards(groups.ready, "ready")}
                {groups.unchecked.length > 0 && (
                    <Fold className="mt-6" lazy title={`${HEAD.unchecked.title} · 할 일 없음`} n={groups.unchecked.length}>
                        <p className="mb-3 px-1 text-[13px] leading-relaxed text-ink-soft">{HEAD.unchecked.todo}</p>
                        {cards(groups.unchecked, "unchecked")}
                    </Fold>
                )}
            </div>
        );
    }

    const human = (["nodate", "poster", "stuck"] as const);
    const total = human.reduce((n, k) => n + groups[k].length, 0);
    return (
        <section aria-label="자동으로 공개되지 않는 수집분">
            <SectionHead title="누리집·블로그·KOPIS 수집분" n={total} sub="그대로 두면 공개되지 않는 글" />
            {total === 0 && <Empty>남은 수집분이 없습니다.</Empty>}
            {human.filter(k => groups[k].length).map((k, i) => (
                <div key={k} className={i ? "mt-6" : ""}>
                    <h3 className="mb-2 px-1 text-[13px] leading-relaxed text-ink-soft"><b className="mr-1.5 text-[14px] text-ink">{HEAD[k].title} <span className="pica-num text-accent">{groups[k].length}</span></b><span className="font-normal">{HEAD[k].todo}</span></h3>
                    {cards(groups[k], k)}
                </div>
            ))}
            {groups.unchecked.length + groups.ended.length > 0 && (
                <p className="mt-4 px-1 text-[12.5px] leading-relaxed text-ink-soft">
                    여기서 뺀 글: {[groups.unchecked.length && `아직 검사 전(60일 뒤 행사) ${groups.unchecked.length}건은 «자동 공개 대기» 탭 아래`, groups.ended.length && `이미 끝난 것 ${groups.ended.length}건은 다음 정기 실행이 «만료»로 정리`].filter(Boolean).join(" · ")}
                </p>
            )}
        </section>
    );
}
