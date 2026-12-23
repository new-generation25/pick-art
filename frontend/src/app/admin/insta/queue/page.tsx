"use client";

// 현황 › 인스타 업로드 대기열 (specs/032, 운영자 2026-12-05 «인스타 업로드 대기열 기능을 피카에 넣어 거기서 검토하고 배정할수 있도록»,
// 문화정보 수집 세션이 전달). 표 insta_queue(관리자만 읽고 고침, 마이그레이션 20261205120000).
// PC(insta_state.py queue-push)가 카드를 올리고 날짜·순서를 자동 배정(assigned_by='auto')한다. 여기서 바꾸면 assigned_by=운영자가 되어
// PC 자동 배정이 다시 건드리지 않는다. 1회차 「게시」는 그날 approved(승인한 줄)만 slot 순으로 올린다(2026-12-06 운영자 «승인한 줄만 게시»).
// 카드 그림은 보기만 한다(디자인은 make_insta_cards.py 몫). 경고 계산은 lib/instaQueue.ts.
// 2026-12-07 운영자 «모든 카드형태 표시 동일하게 규격화», «인스타 업로드 대기열도 가로형 카드로», «상세보기가 안됨(팝업), 당연히 원본링크 보기 삽입»:
// 카드는 공개 판단과 같은 관리자 카드 틀(components/admin/AdminEventCard) — 아래 줄 왼쪽 «원문 열기»·«자세히», 오른쪽 단추(거절 쪽 → 승인 맨 오른쪽).
// 카드를 누르면 자세히 보기 창(카드 그림 크게·캡션·원문 링크·같은 단추).

import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge, Button, Group, Modal, Text } from "@mantine/core";
import { CheckCircle, ChevronLeft, ChevronRight, ExternalLink, PauseCircle, RotateCcw, XCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { clearAdminReadCache } from "@/lib/adminReadCache";
import { useAdmin } from "@/components/admin/AdminShell";
import { ActionBar, AdminEventCard } from "@/components/admin/AdminEventCard";
import { CardNote } from "@/app/admin/inbox/CardNote";
import { MemoNowButton } from "@/components/admin/MemoNowButton";
import { publishNow, publishSummary } from "@/app/admin/inbox/publishNow";
import { eventPeriod } from "@/components/admin/AdminEventDetail";
import { InstagramIcon } from "@/components/ui/InstagramLink";
import { IgHandle } from "@/app/admin/inbox/igLinks";
import { todayKST } from "@/lib/utils";
import {
    CONSENT_LABEL, FEED_CAP, STORY_CAP, PENDING, dayRows, eventDayGroups, lastFeedPost, nextSlot, postedDay, postedGroups, remain, skipText, spreadTimes, warningsOf, ymd,
    type Consent, type ConsentType, type QEvent, type QRow, type QStatus,
} from "@/lib/instaQueue";

const COLS = "id,event_id,kind,title,region,source_account,mentions,caption,card_urls,why,consent_basis,status,planned_date,slot,assigned_by,note,skipped_reason,posted_url,posted_at,created_by,created_at,updated_at,updated_by,consent_type,origin,venue,event_start,event_end,scale,urgency,planned_time,scheduled_at";
const STATUS_LABEL: Record<QStatus, string> = { queued: "승인 기다림", approved: "승인함", hold: "보류", rejected: "반려", posted: "게시함", skipped: "건너뜀" };
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const dayLabel = (d: string, today: string) => `${md(d)} (${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})${d === today ? " 오늘" : ""}`;
const who = (s: string | null) => (!s ? "" : s === "auto" ? "자동 배정" : s.split("@")[0]);
const fmtAt = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" }) : "";
/** 24시간제 시:분(한국 시각) */
const fmtHm = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" }) : "";
type EvRow = QEvent & { status?: string; poster_image_url?: string | null; original_url?: string | null; insta_post_url?: string | null };
type AskedRaw = { id: string; status: string; source_url: string | null; consent: Consent | null; title: string | null; reason: string | null; dend: string | null; image_urls?: string[] | null; notes: unknown; pick: { at?: string; by?: string } | null; make: { at?: string; by?: string } | null; skip: { at?: string; by?: string } | null };
type NoCard = { raw: AskedRaw; ev?: EvRow };
type Act = (ids: { id: string; patch: Partial<QRow> }[], done?: string) => Promise<boolean>;

/** 게시함 목록을 한 번에 읽는 줄 수 */
const POSTED_PAGE = 80;
const BACKFILL = "기록 옮김(posted.json)";
/** 시각을 정하지 않은 카드가 올라가는 기본 시각(운영자 2026-12-09 «시간 설정이 없으면(기본설정 오전11시) 업로드») — PC insta_queue.py DEFAULT_TIME 과 같은 값 */
const DEFAULT_TIME = "11:00";
/** 한국 시각 지금 HH:MM(+분) */
const nowHM = (plusMin = 0) => new Date(Date.now() + 9 * 3600e3 + plusMin * 60e3).toISOString().slice(11, 16);
/** Business Suite 예약은 지금부터 이만큼 뒤부터 건다(PC insta_queue.py SCHEDULE_LEAD_MIN 과 같은 값) */
const SCHEDULE_LEAD_MIN = 20;
/** −/+ 단추로 고를 수 있는 시각(한 시간 단위) */
const HOUR_MIN = 7, HOUR_MAX = 23;
/** «예약 수정»으로 바꿀 수 있는 시각 — 10시 이후(운영자 2026-12-15), 피드 10~21시(PC insta_queue.reschedule_check 와 같은 값) */
const RS_HOUR_MIN = 10, RS_HOUR_MAX = 21;
/** 시각 글자 — 오전·오후 없이 24시간제(운영자 2026-12-09 «오전 오후 구분없이 24시간제로 해»): 14:30 → 14:30 */
const hmText = (t: string) => t.slice(0, 5);
/** 그 시각이 이미 지났거나 예약하기엔 너무 가까운가(그러면 새 시각을 정해야 예약할 수 있다 — 바로 올리지 않는다, 운영자 2026-12-21). 시각이 없으면 기본 11시로 본다 */
const timeLate = (d: string, t: string | null | undefined, today: string) => { const e = t || DEFAULT_TIME; return d < today || (d === today && e < nowHM(SCHEDULE_LEAD_MIN)); };
/** 언제 올라가는지 — «예약 등록하기»를 누른 카드만 PC 가 그 시각으로 Meta Business Suite 예약을 건다. 승인만 한 카드는 예약하지 않는다(운영자 2026-12-21 «시간 수정, 예약 등록 후에 올리는 거잖아»)(운영자 2026-12-09 «업로드 시간도 설정할수 있도록», «Business Suite 예약»).
 *  시각이 없으면 기본 오전 11시(운영자 2026-12-09). 그 시각이 지난 카드는 바로 올리지 않는다(운영자 2026-12-21 «원래 프로세스는 예약을 등록하는 거잖아») */
const whenText = (d: string, today: string, t?: string | null) =>
    !timeLate(d, t, today) ? `${dayLabel(d, today)} ${hmText(t || DEFAULT_TIME)}`
        : d === today ? `${dayLabel(d, today)} 이후 새 시각` : dayLabel(d, today);
/** 지금 어느 단계이고 언제 올라가는지(운영자 2026-12-06 «어떻게 된 시스템인지 이해가 잘 되지 않아») */
function stageLine(r: QRow, today: string): string {
    const d = r.planned_date, when = d ? whenText(d, today, r.planned_time) : "";
    const isLate = !!d && d >= today && timeLate(d, r.planned_time, today);
    const late = isLate ? ` (${hmText(r.planned_time || DEFAULT_TIME)}이 지남 — 시각을 다시 정하세요)` : "";
    switch (r.status) {
        // 날짜·시각은 «올라갈 것»에서만 정한다(운영자 2026-12-21 «고를것 에서는 날짜 시간을 예약하는 칸이 아니고, 인스타로 올릴지 아닐지 검토하고 카드뉴스만 제작하는건데»)
        case "queued": return "승인 기다림 · 인스타에 올릴지 정해 주세요";
        case "approved": return d ? (d < today ? `승인함 · ${md(d)}에 올라가지 못했습니다` : isLate ? `승인함 · 예약 전${late}` : `승인함 · 예약 전 · «예약 등록하기»를 누르면 ${when}에 올라가게 예약합니다`) : "승인함 · 날짜를 정해 주세요";
        case "posted":
            // 예약을 걸어 둔 줄: posted_at = 예약 시각, 주소는 올라간 뒤에 채운다
            if (isScheduled(r)) return `예약 완료 · ${fmtAt(r.posted_at)}에 Business Suite가 올립니다 (예약 건 때 ${fmtAt(r.scheduled_at)}) — 시각을 바꾸려면 «예약 수정»`;
            if (r.scheduled_at && !r.posted_url) return `게시함(예약) · ${fmtAt(r.posted_at)} — 게시물 주소는 다음 회차가 채웁니다`;
            return `게시함 · ${fmtAt(r.posted_at) || (d ? md(d) : "")}`;
        case "hold": return "보류 · 승인하면 «올라갈 것»으로 갑니다";
        case "skipped": return "건너뜀 · 승인하면 «올라갈 것»에서 날짜·시각을 다시 정할 수 있습니다";
        default: return STATUS_LABEL[r.status];
    }
}
const STAGE_COLOR: Record<QStatus, string> = { queued: "orange", approved: "teal", posted: "gray", hold: "gray", rejected: "gray", skipped: "red" };
const STAGE_SHORT: Record<QStatus, string> = { queued: "승인 기다림", approved: "승인함 · 예약 전", posted: "게시함", hold: "보류", rejected: "반려", skipped: "건너뜀" };
/** Business Suite 예약을 걸었고 그 시각이 아직 안 온 줄(운영자 2026-12-09 «예약중이라고 모두 없어지면 안되고»).
 *  2026-12-15 운영자 «승인함 올라갈것과 예약등록 완료를 탭으로 구분할 필요가 없고, 버튼으로 예약등록이 됐는지 안됐는지만 표시» → «올라갈 것» 한 목록에 두고 카드 단추로 가른다 */
function isScheduled(r: QRow): boolean {
    return r.status === "posted" && !!r.scheduled_at && !r.posted_url && !!r.posted_at && Date.parse(r.posted_at) > Date.now();
}
const stageShort = (r: QRow) => isScheduled(r) ? `예약 완료 · ${fmtAt(r.posted_at)}` : STAGE_SHORT[r.status];
const stageColor = (r: QRow) => isScheduled(r) ? "teal" : STAGE_COLOR[r.status];
const CH_LABEL: Record<string, string> = { DM: "DM", dm: "DM", comment: "댓글" };
/** 허락 받은 때 한 줄(운영자 2026-12-05 «대기열에는 언제 dm허락 받았는지») */
const consentLine = (c?: Consent | null) => c?.status === "yes" && c.at
    ? `${CH_LABEL[c.channel || ""] || c.channel || "허락"} ${fmtAt(c.at)}${c.first_at && c.first_at.slice(0, 10) !== c.at.slice(0, 10) ? ` (물은 때 ${fmtAt(c.first_at)})` : ""}`
    : "";
const periodText = (s: string | null, e: string | null) => s ? eventPeriod({ event_date_start: s, event_date_end: e }) : e ? `~ ${eventPeriod({ event_date_start: e, event_date_end: null })}` : "날짜 없음";

/** 한 줄의 단추·날짜 칸·반려 사유 칸 — 카드와 자세히 보기 창이 같은 것을 쓴다(운영자 «카드안에서의 버튼도 통일») */
function useRowActions(r: QRow, rows: QRow[], act: Act, today: string) {
    const [busy, setBusy] = useState(false);
    const [rejecting, setRejecting] = useState(false);
    const [reason, setReason] = useState("");
    const run = async (ids: { id: string; patch: Partial<QRow> }[], done?: string) => { setBusy(true); const ok = await act(ids, done); setBusy(false); return ok; };
    const pending = PENDING.includes(r.status);
    const minDay = today;
    const dateOk = !!r.planned_date && r.planned_date >= minDay;
    const open = pending || r.status === "hold" || r.status === "skipped";   // 아직 올리지 않은 줄 — 단추를 보인다
    const toDate = (d: string) => d && run([{ id: r.id, patch: { planned_date: d, slot: nextSlot(rows, d, r.kind, r.id), skipped_reason: null } }], `${md(d)}로 옮겼습니다`);
    // 시각은 한 시간 단위 −/+ 단추로(운영자 2026-12-09 «예약 시간은 그냥 시간 단위로 +- 버튼으로»).
    // 시각은 늘 들어 있다 — 비어 있으면 11:00(운영자 2026-12-09 «11:00 로 기본 입력이 되어있어야지», DB 기본값도 11:00)
    // 누를 때마다 목록을 다시 불러오면 깜박이고 카드가 자리를 옮긴다(운영자 2026-12-09 «하나씩 누를때 마다 적용되면(깜박이면) 10번정도를 어떻게 눌러»)
    // → 숫자만 바로 바꾸고, 누르기를 멈추면 목록을 다시 그리지 않고 DB 에만 조용히 저장한다. 화면을 떠나면 남은 것을 바로 저장
    const { email } = useAdmin();
    const [hour, setHour] = useState<number>(Number((r.planned_time || DEFAULT_TIME).slice(0, 2)));
    const [timeState, setTimeState] = useState<"" | "saving" | "saved" | "error">("");
    const saveTimer = useRef<number | undefined>(undefined);
    const pendingTime = useRef<string | null>(null);
    const saveTimeQuiet = useCallback(async (t: string) => {
        pendingTime.current = null;
        setTimeState("saving");
        const who = email || "운영자";
        const { data, error } = await supabase.from("insta_queue")
            .update({ planned_time: t, assigned_by: who, updated_by: who, updated_at: new Date().toISOString() }).eq("id", r.id).select("id");
        setTimeState(error || !data?.length ? "error" : "saved");
    }, [email, r.id]);
    useEffect(() => () => {
        window.clearTimeout(saveTimer.current);
        if (pendingTime.current) void saveTimeQuiet(pendingTime.current);   // 저장 전에 카드가 사라져도 잃지 않게
    }, [saveTimeQuiet]);
    const defH = Number(DEFAULT_TIME.slice(0, 2));
    const setTimeQuiet = (nh: number) => {
        setHour(nh);
        setTimeState("");
        pendingTime.current = `${String(nh).padStart(2, "0")}:00`;
        window.clearTimeout(saveTimer.current);
        saveTimer.current = window.setTimeout(() => { if (pendingTime.current) void saveTimeQuiet(pendingTime.current); }, 1000);
    };
    const bump = (delta: number) => {
        const nh = Math.min(HOUR_MAX, Math.max(HOUR_MIN, hour + delta));
        if (nh !== hour) setTimeQuiet(nh);
    };
    const resetTime = () => setTimeQuiet(defH);
    /** 화면에 보이는 지금 시각(저장 전이어도) — 단계 줄·승인 단추가 이것을 쓴다 */
    const timeNow = `${String(hour).padStart(2, "0")}:00`;
    // «예약 수정»(운영자 2026-12-23 «인스타/ 올라갈것 에서 예약 수정버튼도 만들어»): 예약 완료 카드의 Business Suite 예약 시각을 바꾼다.
    // 화면은 바꿀 시각을 insta_now_requests(kind=reschedule, target_at)에 적고, PC(now_requests.py)가 Business Suite 에서 그 예약의 시각을 고친다.
    // 승인 취소로 되돌려 다시 예약하면 Business Suite 의 옛 예약이 남아 두 번 올라가므로, 예약을 새로 걸지 않고 시각만 바꾼다.
    const { reqs: nowReqs } = useContext(NowCtx);
    const scheduled = isScheduled(r);
    const curAt = r.posted_at ? new Date(Date.parse(r.posted_at) + 9 * 3600e3).toISOString() : "";   // 한국 시각 글자
    const [rsOpen, setRsOpen] = useState(false);
    const [rsDate, setRsDate] = useState(curAt.slice(0, 10) || today);
    const [rsHour, setRsHour] = useState(Math.min(RS_HOUR_MAX, Math.max(RS_HOUR_MIN, Number(curAt.slice(11, 13)) || defH)));
    const rsTarget = `${rsDate}T${String(rsHour).padStart(2, "0")}:00:00+09:00`;
    const rsLead = Date.now() + SCHEDULE_LEAD_MIN * 60e3;
    const rsLocked = !!r.posted_at && Date.parse(r.posted_at) < rsLead;   // 지금 예약 시각이 20분 안 — 바꿀 수 없다
    const rsWhy = rsLocked ? "지금 예약 시각이 20분 안이라 바꿀 수 없습니다"
        : Date.parse(rsTarget) < rsLead ? "바꿀 시각이 20분 안이거나 지났습니다"
        : r.posted_at && Math.abs(Date.parse(rsTarget) - Date.parse(r.posted_at)) < 60e3 ? "지금 예약 시각과 같습니다" : "";
    const rsLast = nowReqs.find(q => q.kind === "reschedule" && q.queue_id === r.id);
    const rsBusy = !!rsLast && (rsLast.status === "pending" || rsLast.status === "running");
    const rescheduleBox = scheduled && rsOpen && !rsBusy ? (
        <Group gap="xs" wrap="wrap" align="center">
            <label className="flex items-center gap-1 text-[13px] text-ink-soft">
                바꿀 날
                <input type="date" min={today} value={rsDate} onChange={e => e.currentTarget.value && setRsDate(e.currentTarget.value)} className="pica-date" aria-label="바꿀 날" />
            </label>
            <span className="flex items-center gap-1 text-[13px] text-ink-soft" role="group" aria-label="바꿀 시각">
                시각
                <Button variant="default" size="xs" radius="xl" px={10} disabled={rsHour <= RS_HOUR_MIN} onClick={() => setRsHour(h => Math.max(RS_HOUR_MIN, h - 1))} aria-label="한 시간 앞으로">−</Button>
                <span className="pica-num min-w-[64px] text-center text-[14px] font-bold text-ink" aria-live="polite">{`${String(rsHour).padStart(2, "0")}:00`}</span>
                <Button variant="default" size="xs" radius="xl" px={10} disabled={rsHour >= RS_HOUR_MAX} onClick={() => setRsHour(h => Math.min(RS_HOUR_MAX, h + 1))} aria-label="한 시간 뒤로">+</Button>
            </span>
            <NowButton ask={{ kind: "reschedule", queue_id: r.id, event_id: r.event_id, title: r.title, target_at: rsTarget }} label="이 시각으로 예약 수정" disabled={!!rsWhy}
                why={rsWhy || `10분 안에 PC가 Business Suite 예약을 ${fmtAt(r.posted_at)} → ${md(rsDate)} ${String(rsHour).padStart(2, "0")}:00으로 바꿉니다`} />
            <Button variant="subtle" color="gray" size="xs" radius="xl" onClick={() => setRsOpen(false)}>닫기</Button>
            {rsWhy && <span className="text-[12px] text-ink-soft">{rsWhy}</span>}
        </Group>
    ) : null;
    // 날짜·시각 칸은 승인한 카드에만(«올라갈 것»)
    const dateBox = r.status === "approved" ? (
        <Group gap="xs" wrap="wrap" align="center">
            <label className="flex items-center gap-1 text-[13px] text-ink-soft">
                올릴 날
                <input type="date" min={minDay} value={r.planned_date || ""} disabled={busy} onChange={e => toDate(e.currentTarget.value)} className="pica-date" aria-label="올릴 날" />
            </label>
            <span className="flex items-center gap-1 text-[13px] text-ink-soft" role="group" aria-label="올릴 시각"
                title={r.planned_date ? "정하면 그 시각으로 Business Suite 예약 게시 — «예약 등록하기»를 눌러야 예약됩니다" : "올릴 날을 먼저 정해 주세요"}>
                시각
                <Button variant="default" size="xs" radius="xl" px={10} disabled={busy || hour <= HOUR_MIN} onClick={() => bump(-1)} aria-label="한 시간 앞으로">−</Button>
                <span className="pica-num min-w-[64px] text-center text-[14px] font-bold text-ink" aria-live="polite">{hmText(`${String(hour).padStart(2, "0")}:00`)}</span>
                <Button variant="default" size="xs" radius="xl" px={10} disabled={busy || hour >= HOUR_MAX} onClick={() => bump(1)} aria-label="한 시간 뒤로">+</Button>
                {hour !== defH && <Button variant="subtle" color="gray" size="xs" radius="xl" px={6} disabled={busy} onClick={resetTime}>11:00으로</Button>}
                <span className={`min-w-[44px] text-[12px] ${timeState === "error" ? "font-semibold text-[#8f2218]" : "text-ink-soft"}`} aria-live="polite">
                    {timeState === "saving" ? "저장 중" : timeState === "saved" ? "저장됨" : timeState === "error" ? "저장 못 함" : ""}
                </span>
            </span>
            {/* 순서 올리기·내리기 화살표는 뺐다 — 같은 날은 올릴 시각 순으로 올라간다(운영자 2026-12-09 «+-도 있고 화살표도 있고») */}
        </Group>
    ) : null;
    // 단추 순서는 공개 판단과 같다: 거절 쪽(반려·보류·승인 취소) → 승인(맨 오른쪽)
    const buttons = open ? (<>
        <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={() => setRejecting(v => !v)} leftSection={<XCircle size={14} />}>반려</Button>
        {pending && <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={() => run([{ id: r.id, patch: { status: "hold", planned_date: null, slot: null } }], "보류했습니다")} leftSection={<PauseCircle size={14} />}>보류</Button>}
        {r.status === "approved" && <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={() => run([{ id: r.id, patch: { status: "queued" } }], "승인을 취소했습니다 — 다시 승인하기 전에는 올라가지 않습니다")} leftSection={<RotateCcw size={14} />}>승인 취소</Button>}
        {r.status !== "approved" && (
            // 승인은 올릴지만 정한다 — 날짜·시각은 «올라갈 것»에서. 잡아 둔 날이 없거나 지났으면 오늘로 넣어 두고 거기서 고치게 한다(예약 등록을 누르기 전에는 올라가지 않는다)
            <Button color="teal" size="xs" radius="xl" disabled={busy}
                onClick={() => run([{ id: r.id, patch: { status: "approved", skipped_reason: null, ...(dateOk ? {} : { planned_date: today, slot: nextSlot(rows, today, r.kind, r.id) }) } }], "승인했습니다 — «올라갈 것»에서 날짜·시각을 정하고 «예약 등록하기»를 누르세요")} leftSection={<CheckCircle size={14} />}>
                승인
            </Button>
        )}
        {r.status === "approved" && (
            // 예약 상태 표시(누르는 단추 아님) — PC 가 Business Suite 예약을 걸면 «예약 완료»로 바뀐다
            timeLate(r.planned_date || today, timeNow, today)
                ? <Button component="span" variant="light" color="gray" size="xs" radius="xl" style={{ cursor: "default" }} title="올릴 시각이 20분 안이거나 지나 예약할 수 없습니다 — 시각을 다시 정하거나 «긴급순으로 시간 배치하기»를 누른 뒤 «예약 등록하기»를 누르세요. 누르기 전에는 올라가지 않습니다">예약 전 · 시각 지남</Button>
                : <NowButton ask={{ kind: "schedule", queue_id: r.id, event_id: r.event_id, title: r.title }} label="예약 등록하기" disabled={busy}
                    why={`10분 안에 PC가 Business Suite에 ${md(r.planned_date || today)} ${timeNow} 예약을 겁니다(누르기 전에는 예약하지 않습니다)`} />
        )}
    </>) : scheduled ? (<>
        <Button component="span" variant="light" color="teal" size="xs" radius="xl" style={{ cursor: "default" }} leftSection={<CheckCircle size={14} />}
            title="Business Suite에 예약을 걸었습니다 — 시각은 «예약 수정»으로 바꾸고, 취소는 Business Suite «콘텐츠 › 예약됨»에서">예약 완료 · {fmtAt(r.posted_at)}</Button>
        {rsBusy
            ? <Button component="span" variant="light" color="violet" size="xs" radius="xl" style={{ cursor: "default" }}
                title={`요청 ${fmtAt(rsLast!.requested_at)}${rsLast!.started_at ? ` · 시작 ${fmtAt(rsLast!.started_at)}` : ""}`}>{rsLast!.status === "pending" ? "예약 수정 요청함 · 10분 안에 PC가 시작" : "예약 수정 처리 중"}</Button>
            : <Button variant="default" size="xs" radius="xl" disabled={rsLocked} onClick={() => setRsOpen(v => !v)}
                title={rsLocked ? "지금 예약 시각이 20분 안이라 바꿀 수 없습니다" : rsLast?.status === "failed" ? `지난 예약 수정이 끝나지 못했습니다: ${rsLast.result || ""}` : "Business Suite에 걸린 예약 시각을 바꿉니다"}>
                {rsLast?.status === "failed" ? "다시 예약 수정" : "예약 수정"}</Button>}
    </>) : r.posted_url ? (
        <Button component="a" href={r.posted_url} target="_blank" rel="noopener noreferrer" color="teal" size="xs" radius="xl" rightSection={<ExternalLink size={12} />}>게시물 보기</Button>
    ) : null;
    const rejectBox = rejecting ? (
        <div className="flex flex-wrap items-center gap-1.5">
            <input value={reason} onChange={e => setReason(e.currentTarget.value)} placeholder="반려 사유" aria-label="반려 사유"
                className="h-9 min-w-0 flex-1 basis-[200px] rounded-[8px] border border-line bg-card px-2 text-[13.5px] text-ink" />
            <Button color="dark" size="xs" radius="xl" disabled={busy || !reason.trim()}
                onClick={async () => { if (await run([{ id: r.id, patch: { status: "rejected", planned_date: null, slot: null, note: `반려: ${reason.trim()}${r.note ? `\n${r.note}` : ""}` } }], "반려했습니다")) setRejecting(false); }}>반려하기</Button>
        </div>
    ) : null;
    return { busy, run, dateBox: dateBox || rescheduleBox, buttons, rejectBox, timeNow };
}

/** «지금 제작»·«예약 등록하기» 요청(운영자 2026-12-16 «'지금제작'도 넣어서 누르면 클로드로 연결», «예약 등록하기 버튼은 없어?» → «10분으로»).
 *  화면은 DB insta_now_requests 에 줄을 적고, PC 작업 «pick-art 지금 요청»(10분마다 collector/tools/now_requests.py check)이 Claude 로 처리한다. */
type NowReq = { id: string; kind: "make" | "schedule" | "reschedule" | "memo"; raw_post_id: string | null; event_id: string | null; queue_id: string | null; status: string; requested_at: string; started_at: string | null; done_at: string | null; result: string | null };
type NowAsk = { kind: "make" | "schedule" | "reschedule"; raw_post_id?: string | null; event_id?: string | null; queue_id?: string | null; title?: string | null; target_at?: string | null };
const NowCtx = createContext<{ reqs: NowReq[]; ask: (x: NowAsk) => Promise<void> }>({ reqs: [], ask: async () => {} });
function NowButton({ ask: payload, label, disabled, why }: { ask: NowAsk; label: string; disabled?: boolean; why?: string }) {
    const { reqs, ask } = useContext(NowCtx);
    const [busy, setBusy] = useState(false);
    const last = reqs.find(q => q.kind === payload.kind && (payload.kind === "make" ? q.raw_post_id === payload.raw_post_id : q.queue_id === payload.queue_id));
    if (last && (last.status === "pending" || last.status === "running"))
        return <Button component="span" variant="light" color="violet" size="xs" radius="xl" style={{ cursor: "default" }}
            title={`요청 ${fmtAt(last.requested_at)}${last.started_at ? ` · 시작 ${fmtAt(last.started_at)}` : ""}`}>{last.status === "pending" ? `${label} 요청함 · 10분 안에 PC가 시작` : `${label} 처리 중`}</Button>;
    const failed = last?.status === "failed";
    return (
        <Button color="violet" size="xs" radius="xl" disabled={busy || disabled} title={failed ? `지난 요청이 끝나지 못했습니다: ${last?.result || ""}` : why}
            onClick={async () => { setBusy(true); await ask(payload); setBusy(false); }}>
            {failed ? `다시 ${label}` : label}
        </Button>
    );
}

/** 운영자 메모(처리한 세션이 «→ [처리됨 …]»을 덧붙인다) */
function MemoBox({ r, run, busy }: { r: QRow; run: (ids: { id: string; patch: Partial<QRow> }[], done?: string) => Promise<boolean>; busy: boolean }) {
    const [note, setNote] = useState(r.note || "");
    return (
        <div className="flex items-center gap-1.5">
            <input value={note} onChange={e => setNote(e.currentTarget.value)} placeholder="메모" aria-label="운영자 메모"
                className="h-8 min-w-0 flex-1 rounded-[8px] border border-line bg-card px-2 text-[13px] text-ink" />
            {note !== (r.note || "") && <Button variant="default" size="xs" radius="xl" disabled={busy} onClick={() => run([{ id: r.id, patch: { note: note.trim() || null } }], "메모를 저장했습니다")}>저장</Button>}
            {note === (r.note || "") && !!r.note?.trim() && <MemoNowButton queueId={r.id} eventId={r.event_id} title={r.title} disabled={busy} />}
        </div>
    );
}

type CardProps = { r: QRow; ev?: EvRow; rows: QRow[]; warnRows: QRow[]; today: string; act: Act; canMove?: boolean; consent?: Consent; origin: string | null; onOpen: () => void };

function cardBits(r: QRow, ev: EvRow | undefined, warnRows: QRow[], today: string) {
    const start = ymd(r.event_start) || ymd(ev?.event_date_start), end = ymd(r.event_end) || ymd(ev?.event_date_end);
    const left = remain(start, end, today);
    // 승인 전에는 날짜를 정하지 않으므로 날짜에 관한 경고(지난 날·그날 건수·행사 끝난 뒤)는 보이지 않는다
    const warns = warningsOf(r, warnRows, ev, today).filter(w => r.status !== "queued" || w.code === "same_source" || w.code === "no_consent");
    const skip = r.status === "skipped" || r.status === "hold" ? skipText(r, warnRows, today) : "";
    const lastPost = r.kind === "feed" ? lastFeedPost(warnRows, r.source_account, r.id) : null;
    return { start, end, left, warns, skip, lastPost };
}

function QueueCard({ r, ev, rows, warnRows, today, act, consent, origin, onOpen }: CardProps) {
    const { busy, run, dateBox, buttons, rejectBox, timeNow } = useRowActions(r, rows, act, today);
    const { start, end, left, warns, skip } = cardBits(r, ev, warnRows, today);
    return (
        <AdminEventCard thumb={r.card_urls?.[0] || ev?.poster_image_url} title={r.title || ev?.title || "(제목 없음)"} onOpen={onOpen} openLabel="자세히 · 캡션"
            dates={periodText(start, end)} place={[r.region || ev?.region, r.venue || ev?.venue].filter(Boolean).join(" · ")}
            head={<>
                <Badge color={stageColor(r)} variant="light" radius="md" style={{ textTransform: "none" }}>{stageShort(r)}</Badge>
                <Text size="sm" fw={700}>{r.kind === "feed" ? "피드" : "스토리"}{r.slot && r.status === "approved" && r.planned_date ? ` · ${md(r.planned_date)} ${r.slot}번째` : ""}</Text>
                {r.source_account && <Text size="sm" fw={700} style={{ wordBreak: "break-all" }}><IgHandle handle={r.source_account} /></Text>}
                {r.consent_type && <Badge color={r.consent_type === "standing" ? "teal" : "gray"} variant="light" size="sm" style={{ textTransform: "none" }}>{CONSENT_LABEL[r.consent_type]}</Badge>}
                {r.scale && <Badge variant="default" size="sm" style={{ textTransform: "none" }}>{r.scale}</Badge>}
                {left && <Badge color={left.urgent ? "orange" : "gray"} variant="light" size="sm" style={{ textTransform: "none" }}>{left.text}</Badge>}
            </>}
            reason={skip ? { label: r.status === "skipped" ? "건너뛴 이유" : "보류 이유", text: skip, tone: "red" } : undefined}
            status={<>
                <Text size="xs" fw={700} c={r.status === "queued" ? "orange.8" : r.status === "approved" ? "teal.8" : "dimmed"}>{stageLine({ ...r, planned_time: timeNow }, today)}</Text>
                {consentLine(consent) && <Text size="xs">허락 {consentLine(consent)}{r.consent_basis ? ` · 근거 ${r.consent_basis}` : ""}</Text>}
                {!consentLine(consent) && r.consent_basis && <Text size="xs">근거 {r.consent_basis}</Text>}
                {warns.map(w => <Text key={w.code} size="xs" fw={600} c="orange.8">⚠ {w.text}</Text>)}
                {r.created_by === BACKFILL && <Text size="xs" c="dimmed">대기열을 만들기 전(12/5 이전)에 올린 게시 기록을 옮긴 줄입니다.</Text>}
            </>}
            extra={dateBox || undefined}
            body={r.why || undefined}
            originalUrl={origin}
            actions={buttons}
            note={<>
                {rejectBox}
                <MemoBox r={r} run={run} busy={busy} />
                <Text size="xs" c="dimmed">마지막으로 고친 때 {fmtAt(r.updated_at)}{r.updated_by ? ` · ${who(r.updated_by)}` : ""}</Text>
            </>}
        />
    );
}

/** ② 허락 받음·카드 아직 카드의 단추(운영자 2026-12-08 «버튼은 카드뉴스 제작, 승인 등으로 버튼도 있어야지. 아무 버튼이 없으면 어떻게 결정하라고»).
 *  카드는 PC(make_insta_cards.py)가 만든다 — 화면은 요청을 적고(raw_posts.content.insta_make·insta_skip) PC 다음 회차(10:00·16:00)가 읽는다.
 *  빼기 → 단추 → 앱에 공개 승인(앱에 아직 없을 때) → 카드뉴스 제작(맨 오른쪽) */
function NoCardActions({ raw, ev, onDone }: { raw: AskedRaw; ev?: EvRow; onDone: (msg: string) => void }) {
    const { email } = useAdmin();
    const [busy, setBusy] = useState(false);
    const patch = async (change: (c: Record<string, unknown>) => void, done: string) => {
        setBusy(true);
        const { data: cur, error: readErr } = await supabase.from("raw_posts").select("status,content").eq("id", raw.id).maybeSingle();
        if (readErr || !cur) { setBusy(false); onDone(`바꾸지 못했습니다: ${readErr?.message || "글이 없습니다"}`); return false; }
        const c = { ...((cur.content || {}) as Record<string, unknown>) };
        change(c);
        const { data, error } = await supabase.from("raw_posts").update({ content: c }).eq("id", raw.id).eq("status", cur.status).select("id");
        setBusy(false);
        if (error || !data?.length) { onDone(`바꾸지 못했습니다: ${error?.message || "그사이 상태가 바뀌었습니다"}`); return false; }
        onDone(done);
        return true;
    };
    const stamp = () => ({ at: new Date().toISOString(), by: email || undefined });
    const published = ev?.status === "PUBLISHED";
    const approve = async () => {
        if (!window.confirm(`«${ev?.title || raw.title || "제목 없음"}»을(를) 피카 앱에 공개 승인할까요?\n\n허락받은 글입니다. 바로 날짜·중복·포스터를 확인해 공개합니다.`)) return;
        const ok = await patch(c => { c.publish_approved_at = new Date().toISOString(); c.publish_approved_by = email || undefined; c.consent_confirmed_by_admin = stamp(); }, "공개 승인했습니다");
        if (!ok) return;
        setBusy(true);
        try { alert(publishSummary(await publishNow([raw.id]))); }
        catch (e) { alert(`승인은 저장했지만 바로 공개하지 못했습니다(${e instanceof Error ? e.message : e}). 다음 정기 실행이 확인합니다.`); }
        setBusy(false);
        onDone("공개 승인했습니다");
    };
    return (<>
        <Button variant="default" size="xs" radius="xl" disabled={busy} leftSection={<XCircle size={14} />}
            onClick={() => { if (window.confirm("이 행사는 인스타 카드를 만들지 않을까요?\n\n«고를 것»에서 빠지고 PC 회차도 카드를 만들지 않습니다. 공개 판단 카드의 «인스타 대기열로»로 다시 넘길 수 있습니다.")) patch(c => { c.insta_skip = stamp(); delete c.insta_make; delete c.insta_pick; }, "«고를 것»에서 뺐습니다 — 카드를 만들지 않습니다"); }}>빼기</Button>
        {!published && raw.status === "REVIEW" && (
            <Button variant="light" color="teal" size="xs" radius="xl" disabled={busy} onClick={approve} leftSection={<CheckCircle size={14} />}>앱에 공개 승인</Button>
        )}
        {raw.make?.at
            ? <Button color="pink" size="xs" radius="xl" disabled={busy} title="다시 누르면 요청을 취소합니다" onClick={() => patch(c => { delete c.insta_make; }, "카드뉴스 제작 요청을 취소했습니다")} leftSection={<InstagramIcon size={14} />}>
                제작 요청함 {fmtAt(raw.make.at || null)} · 취소
            </Button>
            : <Button color="pink" size="xs" radius="xl" disabled={busy || !published} title={published ? "다음 PC 인스타 회차(10:00·16:00)가 이 행사 카드를 먼저 만들어 «올라갈 것»에 넣습니다(제작 요청이 곧 승인)" : "앱에 공개된 뒤에 카드를 만들 수 있습니다 — 먼저 «앱에 공개 승인»"}
                onClick={() => patch(c => { c.insta_make = stamp(); }, "카드뉴스 제작을 요청했습니다 — 다음 PC 인스타 회차(10:00·16:00)가 먼저 만들어 «올라갈 것»에 넣습니다")} leftSection={<InstagramIcon size={14} />}>
                카드뉴스 제작
            </Button>}
        <NowButton ask={{ kind: "make", raw_post_id: raw.id, event_id: ev?.id, title: ev?.title || raw.title }} label="지금 제작" disabled={busy || !published}
            why={published ? "10분 안에 PC가 Claude로 이 행사 카드를 만들어 «올라갈 것»에 넣습니다" : "앱에 공개된 뒤에 카드를 만들 수 있습니다"} />
    </>);
}

/** «카드 아직» 행사 카드 — 승인 기다림·올라갈 것 카드(QueueCard)와 같은 틀·같은 머리 배지로, 누르면 자세히 보기
 *  (운영자 2026-12-16 «카드들 보여지는 것을 같게 만들라니까», «고를것은 카드로 클릭이 왜 안돼») */
function noCardBits({ raw, ev }: NoCard, today: string) {
    const s = ymd(ev?.event_date_start), e = ymd(ev?.event_date_end) || ymd(raw.dend);
    const stage = raw.make?.at ? `카드뉴스 제작 요청함 · ${fmtAt(raw.make.at || null)}` : raw.pick ? "운영자가 넘김 · 카드 아직" : "허락 받음 · 카드 아직";
    const line = ev ? (ev.status === "PUBLISHED" ? (raw.make?.at ? "공개됨 · 다음 PC 인스타 회차(10:00·16:00)가 먼저 카드를 만들어 «올라갈 것»에 넣습니다" : "공개됨 · 다음 PC 정기 회차가 카드를 만듭니다(«카드뉴스 제작»을 누르면 먼저)") : `행사 ${ev.status || ""}`) : `앱에 아직 공개 전${raw.reason ? ` — ${raw.reason}` : ""} · «앱에 공개 승인»을 눌러야 카드를 만들 수 있습니다`;
    return { s, e, left: remain(s, e, today), stage, line, temp: raw.consent?.status === "yes" || !!raw.consent?.at };
}
function NoCardHead({ nc, left, stage, temp }: { nc: NoCard; left: ReturnType<typeof remain>; stage: string; temp: boolean }) {
    const { raw } = nc;
    return (<>
        <Badge color={raw.make?.at ? "pink" : "orange"} variant="light" radius="md" style={{ textTransform: "none" }}>{stage}</Badge>
        <Text size="sm" fw={700}>피드</Text>
        {raw.consent?.account && <Text size="sm" fw={700} style={{ wordBreak: "break-all" }}><IgHandle handle={raw.consent.account} /></Text>}
        {temp && <Badge color="gray" variant="light" size="sm" style={{ textTransform: "none" }}>{CONSENT_LABEL.temporary}</Badge>}
        {left && <Badge color={left.urgent ? "orange" : "gray"} variant="light" size="sm" style={{ textTransform: "none" }}>{left.text}</Badge>}
    </>);
}
// 포스터: 앱에 공개된 행사의 포스터, 아직 공개 전이면 대기함 글에 저장해 둔 그림(raw_posts.image_urls)
// (운영자 2026-12-22 «공개판단에서 인스타 대기열로 넘어왔는데 포스터가 왜 안보여?» — 공개 전 글은 행사 줄이 없어 빈 칸이었다)
const posterOf = ({ raw, ev }: NoCard): string | null => ev?.poster_image_url || raw.image_urls?.[0] || null;
function NoCardCard({ nc, today, onOpen, onDone }: { nc: NoCard; today: string; onOpen: () => void; onDone: (m: string) => void }) {
    const { raw, ev } = nc;
    const { s, e, left, stage, line, temp } = noCardBits(nc, today);
    return (
        <AdminEventCard thumb={posterOf(nc)} title={ev?.title || raw.title || "(제목 없음)"} onOpen={onOpen} openLabel="자세히"
            dates={periodText(s, e)} place={[ev?.region, ev?.venue].filter(Boolean).join(" · ")}
            head={<NoCardHead nc={nc} left={left} stage={stage} temp={temp} />}
            status={<>
                <Text size="xs" fw={700} c={raw.make?.at ? "pink.8" : "orange.8"}>{line}</Text>
                {raw.pick
                    ? <Text size="xs">운영자가 공개 판단에서 넘김 {fmtAt(raw.pick.at || null)}{raw.pick.by ? ` · ${who(raw.pick.by)}` : ""}</Text>
                    : <Text size="xs">허락 {consentLine(raw.consent) || "—"}</Text>}
            </>}
            originalUrl={raw.source_url || ev?.insta_post_url || ev?.original_url}
            actions={<NoCardActions raw={raw} ev={ev} onDone={onDone} />}
            note={<CardNote postId={raw.id} content={{ admin_notes: raw.notes }} title={raw.title} />} />
    );
}
function NoCardDetail({ nc, today, onClose, onDone }: { nc: NoCard; today: string; onClose: () => void; onDone: (m: string) => void }) {
    const { raw, ev } = nc;
    const { s, e, left, stage, line, temp } = noCardBits(nc, today);
    const origin = raw.source_url || ev?.insta_post_url || ev?.original_url || null;
    const isInsta = /instagram\.com/.test(origin || "");
    const label = "text-[12px] font-semibold text-ink-soft";
    return (
        <div className="grid gap-4 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
            <div>
                <Slides urls={posterOf(nc) ? [posterOf(nc)!] : []} />
                {origin
                    ? <a href={origin} target="_blank" rel="noopener noreferrer" className="mt-3 flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-4 text-[14.5px] font-bold text-white no-underline">
                        {isInsta ? <InstagramIcon size={18} /> : <ExternalLink size={16} aria-hidden />}{isInsta ? "인스타그램에서 원문 열기" : "원문 페이지 열기"}
                    </a>
                    : <p className="mt-3 rounded-[10px] bg-soft px-3 py-2 text-[12.5px] text-ink-soft">원문 주소 기록이 없습니다.</p>}
            </div>
            <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5"><NoCardHead nc={nc} left={null} stage={stage} temp={temp} /></div>
                <h2 className="mt-1 text-[19px] font-bold leading-snug text-ink" style={{ wordBreak: "break-word" }}>{ev?.title || raw.title || "(제목 없음)"}</h2>
                <p className="mt-1 text-[14px] text-ink">{periodText(s, e)} · {[ev?.region, ev?.venue].filter(Boolean).join(" · ") || "장소 없음"}{left ? ` · ${left.text}` : ""}</p>
                <section className="mt-3 rounded-[14px] bg-[var(--pk-accent-soft)] px-4 py-3" aria-label="지금 단계">
                    <p className={label}>지금 단계</p>
                    <p className="text-[15px] font-bold text-ink">{line}</p>
                    <p className="mt-1 text-[13px] text-ink-soft">카드가 만들어지면 «올라갈 것»에서 올릴 날·시각을 정합니다.</p>
                </section>
                <div className="mt-3 flex flex-wrap gap-2"><NoCardActions raw={raw} ev={ev} onDone={(m) => { onDone(m); onClose(); }} /></div>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13.5px] leading-snug">
                    <dt className="text-ink-soft">출처</dt><dd className="break-words text-ink">{raw.consent?.account ? <IgHandle handle={raw.consent.account} /> : "—"}</dd>
                    <dt className="text-ink-soft">허락</dt><dd className="break-words text-ink">{raw.pick ? `운영자가 넘김 ${fmtAt(raw.pick.at || null)}` : consentLine(raw.consent) || "—"}</dd>
                </dl>
                <section className="mt-4" aria-label="운영자 메모">
                    <p className={label}>운영자 메모</p>
                    <div className="mt-1"><CardNote postId={raw.id} content={{ admin_notes: raw.notes }} title={raw.title} /></div>
                </section>
                <div className="mt-4 flex justify-end"><Button variant="subtle" color="gray" size="xs" onClick={onClose}>닫기</Button></div>
            </div>
        </div>
    );
}

/** 카드 그림 크게: 앞뒤 단추로 넘긴다 */
function Slides({ urls }: { urls: string[] }) {
    const [i, setI] = useState(0);
    if (!urls.length) return <div className="flex aspect-[4/5] w-full items-center justify-center rounded-[12px] bg-soft text-[13px] text-ink-soft">카드 그림 없음</div>;
    const k = Math.min(i, urls.length - 1);
    const nav = "absolute top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-ink/70 text-paper disabled:opacity-30";
    return (
        <div className="relative overflow-hidden rounded-[12px] bg-soft">
            {/* eslint-disable-next-line @next/next/no-img-element -- 저장소의 카드 그림을 그대로 보여 준다(관리자만 보는 창) */}
            <img src={urls[k]} alt={`카드 ${k + 1}/${urls.length}장`} className="aspect-[4/5] w-full object-contain" />
            <button type="button" className={`${nav} left-2`} disabled={k === 0} onClick={() => setI(k - 1)} aria-label="앞 장"><ChevronLeft size={18} /></button>
            <button type="button" className={`${nav} right-2`} disabled={k === urls.length - 1} onClick={() => setI(k + 1)} aria-label="다음 장"><ChevronRight size={18} /></button>
            <span className="pica-num absolute bottom-2 right-2 rounded-full bg-ink/75 px-2 py-0.5 text-[12px] font-bold text-paper">{k + 1}/{urls.length}</span>
        </div>
    );
}

function QueueDetail({ r, ev, rows, warnRows, today, act, consent, origin, onClose }: Omit<CardProps, "onOpen" | "canMove"> & { onClose: () => void }) {
    const { busy, run, dateBox, buttons, rejectBox, timeNow } = useRowActions(r, rows, act, today);
    const { start, end, left, warns, skip, lastPost } = cardBits(r, ev, warnRows, today);
    const editable = PENDING.includes(r.status) || r.status === "hold" || r.status === "skipped";
    const [caption, setCaption] = useState(r.caption || "");
    const isInsta = /instagram\.com/.test(origin || "");
    const label = "text-[12px] font-semibold text-ink-soft";
    const dl: [string, ReactNode][] = [
        ["출처", <>{r.source_account ? <IgHandle handle={r.source_account} /> : "—"}{r.kind === "feed" && r.source_account ? <span className="text-ink-soft"> · 마지막 피드 {lastPost ? md(lastPost) : "기록 없음"}</span> : null}</>],
        ...(r.origin ? [["행사 출처", r.origin] as [string, ReactNode]] : []),
        ["근거", r.consent_basis || "—"],
        ...(consentLine(consent) ? [["허락", consentLine(consent)] as [string, ReactNode]] : []),
        ...(r.why ? [["한 줄", r.why] as [string, ReactNode]] : []),
        ...(r.posted_url ? [["게시", <a key="p" href={r.posted_url} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">{fmtAt(r.posted_at) || "게시물"}</a>] as [string, ReactNode]] : []),
    ];
    return (
        <div className="grid gap-4 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
            <div>
                <Slides urls={r.card_urls || []} />
                {origin
                    ? <a href={origin} target="_blank" rel="noopener noreferrer" className="mt-3 flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-4 text-[14.5px] font-bold text-white no-underline">
                        {isInsta ? <InstagramIcon size={18} /> : <ExternalLink size={16} aria-hidden />}{isInsta ? "인스타그램에서 원문 열기" : "원문 페이지 열기"}
                    </a>
                    : <p className="mt-3 rounded-[10px] bg-soft px-3 py-2 text-[12.5px] text-ink-soft">원문 주소 기록이 없습니다.</p>}
                {origin && <p className="mt-2 break-all text-[11.5px] leading-[1.5] text-ink-soft">{origin}</p>}
            </div>
            <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5">
                    <Badge color={stageColor(r)} variant="light" radius="md" style={{ textTransform: "none" }}>{stageShort(r)}</Badge>
                    <span className="text-[12.5px] font-semibold text-ink-soft">{r.kind === "feed" ? "피드" : "스토리"}{r.assigned_by !== "auto" && r.status !== "posted" ? ` · ${who(r.assigned_by)}이(가) 고침` : ""}</span>
                </p>
                <h2 className="mt-1 text-[19px] font-bold leading-snug text-ink" style={{ wordBreak: "break-word" }}>{r.title || ev?.title || "(제목 없음)"}</h2>
                <p className="mt-1 text-[14px] text-ink">{periodText(start, end)} · {[r.region || ev?.region, r.venue || ev?.venue].filter(Boolean).join(" · ") || "장소 없음"}{left ? ` · ${left.text}` : ""}</p>

                <section className="mt-3 rounded-[14px] bg-[var(--pk-accent-soft)] px-4 py-3" aria-label="지금 단계">
                    <p className={label}>지금 단계</p>
                    <p className="text-[15px] font-bold text-ink">{stageLine({ ...r, planned_time: timeNow }, today)}</p>
                    {skip && <p className="mt-1 text-[13.5px] leading-relaxed text-[#8f2218]">{skip}</p>}
                    {warns.map(w => <p key={w.code} className="mt-1 text-[13.5px] font-semibold leading-relaxed text-[#9a4b12]">⚠ {w.text}</p>)}
                </section>

                {dateBox && <div className="mt-3">{dateBox}</div>}
                <div className="mt-3"><ActionBar originalUrl={origin} actions={buttons} /></div>
                {rejectBox && <div className="mt-2">{rejectBox}</div>}

                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13.5px] leading-snug">
                    {dl.map(([k, v]) => <Fragment key={k}><dt className="text-ink-soft">{k}</dt><dd className="break-words text-ink">{v}</dd></Fragment>)}
                </dl>

                <section className="mt-4" aria-label="캡션">
                    <p className={label}>캡션 {editable ? "— 고친 뒤 저장하면 PC 자동 배정이 다시 덮어쓰지 않습니다" : ""}</p>
                    <textarea value={caption} onChange={e => setCaption(e.currentTarget.value)} readOnly={!editable} rows={Math.min(16, Math.max(5, caption.split("\n").length + 1))} aria-label="캡션"
                        className="mt-1 w-full rounded-[10px] border border-line bg-paper px-3 py-2 text-[13.5px] leading-relaxed text-ink" />
                    {(r.mentions?.length ?? 0) > 0 && <p className="text-[12px] text-ink-soft">태그 {r.mentions!.join(" ")}</p>}
                    {editable && (
                        <div className="mt-1 flex items-center gap-2">
                            <span className="text-[12px] text-ink-soft">{caption.length}자</span>
                            <Button color="teal" size="xs" radius="xl" ml="auto" disabled={busy || caption === (r.caption || "") || !caption.trim()} onClick={() => run([{ id: r.id, patch: { caption } }], "캡션을 저장했습니다")}>캡션 저장</Button>
                        </div>
                    )}
                </section>

                <section className="mt-4" aria-label="운영자 메모">
                    <p className={label}>운영자 메모</p>
                    <div className="mt-1"><MemoBox r={r} run={run} busy={busy} /></div>
                    <p className="mt-1 text-[11.5px] text-ink-soft">마지막으로 고친 때 {fmtAt(r.updated_at)}{r.updated_by ? ` · ${who(r.updated_by)}` : ""}</p>
                </section>
                <div className="mt-4 flex justify-end"><Button variant="subtle" color="gray" size="xs" onClick={onClose}>닫기</Button></div>
            </div>
        </div>
    );
}

export default function InstaQueuePage() {
    const { email } = useAdmin();
    const today = todayKST();
    const [rows, setRows] = useState<QRow[] | null>(null);
    const [past, setPast] = useState<QRow[]>([]);
    const [all, setAll] = useState<QRow[]>([]);
    const [postedMax, setPostedMax] = useState(POSTED_PAGE);   // 게시함 목록에서 읽을 줄 수(«이전 게시물 더 보기»로 늘린다)
    const [postedTotal, setPostedTotal] = useState(0);         // DB 의 posted 전체 건수(예약 완료 포함)
    const [fConsent, setFConsent] = useState<"" | ConsentType>("");
    const [fRegion, setFRegion] = useState("");
    const [byEvent, setByEvent] = useState(false);   // «올라갈 것»을 행사 날짜로 묶어 보기(운영자 2026-12-21 «행사일시로 배치 버튼»)
    const [events, setEvents] = useState<Record<string, EvRow>>({});
    const [consents, setConsents] = useState<Record<string, Consent>>({}); // raw_post_id → 허락 기록
    const [rawUrls, setRawUrls] = useState<Record<string, string>>({});    // raw_post_id → 원 게시물 주소
    const [noCard, setNoCard] = useState<NoCard[]>([]);
    const [err, setErr] = useState("");
    const [msg, setMsg] = useState("");
    const [detailId, setDetailId] = useState<string | null>(null);
    const [noCardId, setNoCardId] = useState<string | null>(null);
    const [nowReqs, setNowReqs] = useState<NowReq[]>([]);   // «카드 아직» 행사 자세히 보기(운영자 2026-12-16 «고를것은 카드로 클릭이 왜 안돼»)

    const load = useCallback(async () => {
        // 지금 요청(최근 3일) — 표가 없으면 단추만 «요청함» 표시 없이 보인다
        void supabase.from("insta_now_requests").select("id,kind,raw_post_id,event_id,queue_id,status,requested_at,started_at,done_at,result")
            .gte("requested_at", new Date(Date.now() - 3 * 864e5).toISOString()).order("requested_at", { ascending: false })
            .then(({ data }) => setNowReqs((data || []) as NowReq[]));
        const [live, done, inQueue, asked] = await Promise.all([
            supabase.from("insta_queue").select(COLS).in("status", ["queued", "approved", "hold", "skipped", "posted"]).or(`status.neq.posted,planned_date.gte.${today}`),
            // 목록은 최근 것만 읽고(전송량) 건수는 count 로 전체를 받는다 — 읽은 줄만 세어 «게시함»이 75건에서 멈춰 있었다(운영자 2026-12-21).
            // 건너뜀은 posted_at 이 없어 맨 뒤로 밀려 잘리므로 위 줄에서 읽는다
            supabase.from("insta_queue").select(COLS, { count: "exact" }).eq("status", "posted").order("posted_at", { ascending: false, nullsFirst: false }).limit(postedMax),
            supabase.from("insta_queue").select("event_id"),
            // 허락(DM·댓글 yes)을 받은 글 — 아직 카드가 없는 것을 위에 보이려고(운영자 2026-12-05 «동의를 받았는데, 아직 콘텐츠가 만들어지지 않은것»)
            supabase.from("raw_posts").select("id,status,source_url,image_urls,consent:content->consent_ask,title:content->>title,reason:content->>review_reason,dend:content->ai_suggestion->>date_end,notes:content->admin_notes,pick:content->insta_pick,make:content->insta_make,skip:content->insta_skip")
                // 허락받은 글 + 공개 판단에서 «인스타 대기열로» 넘긴 글(content.insta_pick, 운영자 2026-12-07)
                .or("content->consent_ask->>status.eq.yes,content->insta_pick.not.is.null").not("status", "in", "(REJECTED,DUPLICATE,EXPIRED)"),
        ]);
        const e = live.error || done.error;
        if (e) { setErr(/insta_queue/.test(e.message) && /exist|find/.test(e.message) ? "대기열 표(insta_queue)가 아직 DB 에 없습니다. 마이그레이션 적용 뒤에 보입니다." : `대기열을 읽지 못했습니다: ${e.message}`); setRows([]); return; }
        const allRows = [...(live.data || []), ...(done.data || [])] as QRow[];
        const askedRows = (asked.data || []) as unknown as AskedRaw[];
        const ids = [...new Set(allRows.map(r => r.event_id).filter(Boolean))] as string[];
        const evs: Record<string, EvRow> = {};
        const EV = "id,title,event_date_start,event_date_end,region,venue,raw_post_id,status,poster_image_url,original_url,insta_post_url";
        const [byId, byRaw] = await Promise.all([
            ids.length ? supabase.from("events").select(EV).in("id", ids) : Promise.resolve({ data: [] }),
            askedRows.length ? supabase.from("events").select(EV).in("raw_post_id", askedRows.map(a => a.id)) : Promise.resolve({ data: [] }),
        ]);
        for (const x of [...((byId.data || []) as EvRow[]), ...((byRaw.data || []) as EvRow[])]) evs[x.id] = x;
        setEvents(evs);
        // 허락 시각·원 게시물 주소: 행사의 raw_post_id → raw_posts
        const rawIds = [...new Set(Object.values(evs).map(x => x.raw_post_id).filter(Boolean))] as string[];
        const cons: Record<string, Consent> = {}, urls: Record<string, string> = {};
        for (const a of askedRows) { if (a.consent) cons[a.id] = a.consent; if (a.source_url) urls[a.id] = a.source_url; }
        const missing = rawIds.filter(id => !cons[id] || !urls[id]);
        for (let i = 0; i < missing.length; i += 200) {
            const { data } = await supabase.from("raw_posts").select("id,source_url,consent:content->consent_ask").in("id", missing.slice(i, i + 200));
            for (const x of (data || []) as unknown as { id: string; source_url: string | null; consent: Consent | null }[]) {
                if (x.consent && !cons[x.id]) cons[x.id] = x.consent;
                if (x.source_url) urls[x.id] = x.source_url;
            }
        }
        setConsents(cons); setRawUrls(urls);
        // 허락은 받았는데 대기열(카드)에 아직 없는 것
        const queued = new Set(((inQueue.data || []) as { event_id: string | null }[]).map(x => x.event_id).filter(Boolean));
        const evByRaw = new Map(((byRaw.data || []) as EvRow[]).map(x => [x.raw_post_id, x]));
        const nc: NoCard[] = [];
        for (const a of askedRows) {
            const ev = evByRaw.get(a.id);
            if (ev && queued.has(ev.id)) continue;
            if (a.skip?.at) continue;   // ②에서 «빼기»한 글(content.insta_skip)
            const end = ymd(ev?.event_date_end) || ymd(ev?.event_date_start) || ymd(a.dend);
            if (end && end < today) continue;
            nc.push({ raw: a, ev });
        }
        nc.sort((x, y) => (ymd(x.ev?.event_date_end) || ymd(x.raw.dend) || "9999").localeCompare(ymd(y.ev?.event_date_end) || ymd(y.raw.dend) || "9999"));
        setNoCard(nc);
        setErr("");
        setPostedTotal(done.count ?? 0);
        setRows((live.data || []) as QRow[]);
        setAll(allRows);
        // 게시함은 오늘 것까지 모두 맨 뒤 «게시함»에(운영자 2026-12-05 «인스타 업로드 된 것은 뒤쪽으로 순서대로 배치»). 건너뜀은 «보류·건너뜀»에
        const seen = new Set<string>();
        setPast(allRows.filter(r => (r.status === "posted" || r.status === "skipped") && !seen.has(r.id) && seen.add(r.id)));
    }, [today, postedMax]);
    useEffect(() => { (async () => { await load(); })(); }, [load]);

    const act = useCallback<Act>(async (list, done) => {
        if (!list.length) return true;
        const stamp = { assigned_by: email || "운영자", updated_by: email || "운영자", updated_at: new Date().toISOString() };
        for (const { id, patch } of list) {
            const { data, error } = await supabase.from("insta_queue").update({ ...patch, ...stamp }).eq("id", id).select("id");
            if (error || !data?.length) { setMsg(`바꾸지 못했습니다: ${error?.message || "관리자 권한을 확인해 주세요"}`); await load(); return false; }
        }
        setMsg(done || "바꿨습니다");
        await load();
        return true;
    }, [email, load]);

    // 단계별 묶음(운영자 2026-12-06 «인스타 업로드 대기열 페이지를 다시 수정해. 어떻게 된 시스템인지 이해가 잘 되지 않아»):
    // 보이는 순서(운영자 2026-12-09 «승인기다림 > 허락받음 카드아직 > 승인함 이 순서대로»): 운영자가 먼저 할 일부터
    // ① 승인 기다림(queued) → ② 허락 받음·카드 아직(카드가 생기면 ①로) → ③ 승인함(approved, «예약 등록하기»를 눌러야 예약) → ④ 게시함. 보류·건너뜀은 따로.
    const groups = useMemo(() => {
        const r = rows || [];
        const schedN = past.filter(isScheduled).length;
        const byDate = (list: QRow[]) => [...list].sort((a, b) => (a.planned_date || "9999").localeCompare(b.planned_date || "9999") || (a.kind === b.kind ? 0 : a.kind === "feed" ? -1 : 1) || (a.planned_time || DEFAULT_TIME).localeCompare(b.planned_time || DEFAULT_TIME) || (a.slot ?? 1e9) - (b.slot ?? 1e9));
        return {
            wait: byDate(r.filter(x => x.status === "queued")),
            ok: byDate(r.filter(x => x.status === "approved")),
            stuck: [...r.filter(x => x.status === "hold"), ...past.filter(x => x.status === "skipped")],
            // ④ 예약 등록 완료: 예약 시각이 아직 안 온 줄 — 올라갈 시각 순(가까운 것부터). 시각이 지나면 ⑤ 게시함으로
            sched: past.filter(isScheduled).sort((a, b) => (a.posted_at || "").localeCompare(b.posted_at || "")),
            posted: postedGroups(past.filter(x => x.status === "posted" && !isScheduled(x))),
            postedN: Math.max(0, postedTotal - schedN),   // 전체 게시 건수(목록에 읽은 것만이 아니라)
        };
    }, [rows, past, postedTotal]);
    // 경고(같은 출처 7일)는 지난날 게시한 줄까지 넣어 센다(12/7: 전날 게시한 같은 출처를 못 보고 승인 → 게시 단계가 건너뜀)
    // 승인 전(queued) 줄은 PC 가 임시로 적어 둔 날이 있을 뿐 날을 차지하지 않는다 — 건수·간격·경고를 셀 때 뺀다
    const warnRows = useMemo(() => { const ids = new Set((rows || []).map(r => r.id)); return [...(rows || []), ...all.filter(x => !ids.has(x.id))].filter(x => x.status !== "queued"); }, [rows, all]);
    const rawOf = (r: QRow) => r.event_id ? events[r.event_id]?.raw_post_id : null;
    const consentOf = (r: QRow) => { const raw = rawOf(r); return raw ? consents[raw] : undefined; };
    const originOf = (r: QRow) => { const raw = rawOf(r); const ev = r.event_id ? events[r.event_id] : undefined; return (raw && rawUrls[raw]) || ev?.insta_post_url || ev?.original_url || null; };
    const [tab, setTab] = useState<"" | "pick" | "ok" | "posted" | "stuck">("");
    const cur = tab || (groups.wait.length || noCard.length ? "pick" : "ok");

    const regions = useMemo(() => [...new Set((rows || []).map(r => r.region).filter(Boolean))].sort() as string[], [rows]);
    /** 행사 시작·끝(대기열 줄에 없으면 행사 표의 날짜) */
    const spanOf = (r: QRow) => { const ev = r.event_id ? events[r.event_id] : undefined; return { start: ymd(r.event_start) || ymd(ev?.event_date_start), end: ymd(r.event_end) || ymd(ev?.event_date_end) }; };
    const urgencyOf = (r: QRow) => { const { start, end } = spanOf(r); return remain(start, end, today)?.key ?? 1e7; };
    // 보기만 거른다. 순서는 남은 날(시작·종료)이 짧은 것부터
    const view = (list: QRow[]) => {
        const out = list.filter(r => (!fConsent || r.consent_type === fConsent) && (!fRegion || r.region === fRegion));
        return [...out].sort((a, b) => urgencyOf(a) - urgencyOf(b) || (a.slot ?? 1e9) - (b.slot ?? 1e9));
    };
    const head = "mb-2 mt-6 px-1 text-[15px] font-bold text-ink";
    const grid = "grid gap-4";
    const box = "rounded-[14px] bg-card px-4 py-3 text-[13.5px] text-ink-soft";
    const card = (r: QRow, canMove = false) => <QueueCard key={`${r.id}-${r.updated_at}`} r={r} ev={r.event_id ? events[r.event_id] : undefined} rows={rows || []} warnRows={warnRows}
        today={today} act={act} canMove={canMove} consent={consentOf(r)} origin={originOf(r)} onOpen={() => setDetailId(r.id)} />;
    /** 날짜별 묶음 — 제목에 그날 전체 배정(승인함+게시함) 피드·스토리 수 */
    // 예약 완료 줄은 실제로 올라갈 날(posted_at = 예약 시각), 나머지는 올릴 날
    const dayOf = (x: QRow) => isScheduled(x) ? postedDay(x) : (x.planned_date || "");
    const timeOf = (x: QRow) => isScheduled(x) ? fmtHm(x.posted_at) : (x.planned_time || DEFAULT_TIME).slice(0, 5);
    // 운영자 2026-12-16 «올라갈것에도 게시할것 처럼 날짜별 묶어서»: «올라갈 것»은 «급한 순»과 상관없이 늘 날짜별(게시함과 같이)
    const byDay = (list: QRow[]) => {
        const shown = list.filter(r => (!fConsent || r.consent_type === fConsent) && (!fRegion || r.region === fRegion))
            .sort((a, b) => (dayOf(a) || "9999").localeCompare(dayOf(b) || "9999") || timeOf(a).localeCompare(timeOf(b)));
        const ds = [...new Set(shown.map(dayOf))], counted = (rows || []).filter(x => x.status !== "queued");
        if (!ds.length) return <p className={`mt-3 ${box}`}>{list.length ? "거른 조건에 맞는 카드가 없습니다." : "없습니다."}</p>;
        return ds.map(d => {
            const feed = d ? dayRows(counted, d, "feed").length : 0, story = d ? dayRows(counted, d, "story").length : 0;
            return (
                <section key={d || "none"} aria-label={d ? dayLabel(d, today) : "날짜 없음"}>
                    <h3 className={head}>
                        {d ? dayLabel(d, today) : "날짜 없음"}
                        {d && <span className={`pica-num ml-2 text-[13px] font-semibold ${feed > FEED_CAP || story > STORY_CAP ? "text-[#9a4b12]" : "text-ink-soft"}`}>그날 잡힌 것 피드 {feed}/{FEED_CAP} · 스토리 {story}/{STORY_CAP}</span>}
                    </h3>
                    <div className={grid}>{shown.filter(x => dayOf(x) === d).map(r => card(r, true))}</div>
                </section>
            );
        });
    };
    /** «행사일시로 배치»: 올릴 날 대신 행사 날짜로 묶어 본다(올릴 날·시각은 그대로) */
    const byEventDay = (list: QRow[]) => {
        const shown = list.filter(r => (!fConsent || r.consent_type === fConsent) && (!fRegion || r.region === fRegion));
        if (!shown.length) return <p className={`mt-3 ${box}`}>{list.length ? "거른 조건에 맞는 카드가 없습니다." : "없습니다."}</p>;
        return eventDayGroups(shown, spanOf, today).map(g => {
            const t = g.key === "ongoing" ? "하고 있는 행사 — 끝나는 날 순" : g.key === "ended" ? "끝난 행사" : g.key === "none" ? "행사 날짜 없음" : `행사 ${dayLabel(g.key, today)}`;
            return (
                <section key={g.key} aria-label={t}>
                    <h3 className={head}>{t}<span className="pica-num ml-2 text-[13px] font-semibold text-ink-soft">{g.items.length}건</span></h3>
                    <div className={grid}>{g.items.map(r => card(r, false))}</div>
                </section>
            );
        });
    };
    // 탭 4개(운영자 2026-12-15 «승인함 올라갈것과/예약등록 완료를 탭으로 구분할 필요가 없고, 버튼으로 예약등록이 됐는지 안됐는지만 표시. 그 앞단계도 마찬가지»):
    // 고를 것 = 승인 기다림(카드 있음 → «승인») + 허락 받음·카드 아직(→ «카드뉴스 제작»), 올라갈 것 = 승인함(예약 전) + 예약 완료
    const STEPS = [
        { k: "pick", n: groups.wait.length + noCard.length, t: "고를 것", d: "인스타에 올릴지 정하는 곳입니다. 날짜·시각은 여기서 정하지 않고 «올라갈 것»에서 정합니다. 카드가 있으면 «승인», 카드가 아직 없으면 «카드뉴스 제작»을 누릅니다(제작 요청이 곧 승인 — 만들어지면 바로 «올라갈 것»으로). 누르지 않은 행사도 PC 정기 회차가 카드를 만들어 여기 «승인 기다림»으로 넣습니다. 카드 없는 행사는 피카 앱에 공개돼 있어야 만들 수 있습니다." },
        { k: "ok", n: groups.ok.length + groups.sched.length, t: "올라갈 것", d: "승인한 카드를 올라갈 날·시각 순으로 보입니다. «예약 등록하기»를 누르면 10분 안에 PC가 그 시각으로 Meta Business Suite 예약을 걸고(누르기 전에는 예약하지도 올리지도 않습니다), 걸면 «예약 완료 · 시각»으로 바뀝니다. 예약 완료된 카드의 시각은 «예약 수정»으로 바꿉니다(10분 안에 PC가 Business Suite 예약 시각을 바꿉니다). 예약 취소는 Business Suite «콘텐츠 › 예약됨»에서 합니다. 예약 전 카드는 «승인 취소»로 되돌릴 수 있습니다(피드 하루 8 · 스토리 5 · 같은 출처 피드 7일에 1건)." },
        { k: "posted", n: groups.postedN, t: "게시함", d: "인스타에 올라간 것. 최근 날부터, 같은 날은 올린 순서. «게시물 보기»를 누르면 실제 게시물이 열립니다." },
        { k: "stuck", n: groups.stuck.length, t: "보류 · 건너뜀", d: "운영자가 보류했거나 게시 단계가 올리지 못한 카드. 카드마다 건너뛴 이유와 언제부터 올릴 수 있는지 적혀 있습니다. 승인하면 «올라갈 것»으로 가고, 거기서 날짜·시각을 정합니다." },
    ] as const;
    const step = STEPS.find(x => x.k === cur)!;
    const detail = detailId ? all.find(r => r.id === detailId) || (rows || []).find(r => r.id === detailId) || null : null;

    const askNow = useCallback(async (x: NowAsk) => {
        const { error } = await supabase.from("insta_now_requests").insert({ ...x, requested_by: email || "운영자" });
        setMsg(error ? `요청하지 못했습니다: ${error.message}` : `${x.kind === "make" ? "지금 제작" : x.kind === "reschedule" ? "예약 수정" : "예약 등록"}을 요청했습니다 — 10분 안에 PC가 시작합니다(PC가 꺼져 있으면 다음 회차가 합니다)`);
        await load();
    }, [email, load]);
    // 요청이 기다리거나 도는 동안은 1분마다 다시 읽어 끝난 것을 보인다(PC 가 바꾼 것을 보려고 관리자 읽기 기억을 비우고 읽는다)
    const nowBusy = nowReqs.some(q => q.status === "pending" || q.status === "running");
    useEffect(() => { if (!nowBusy) return; const t = window.setInterval(() => { clearAdminReadCache(); void load(); }, 60_000); return () => window.clearInterval(t); }, [nowBusy, load]);
    const nowCtx = useMemo(() => ({ reqs: nowReqs, ask: askNow }), [nowReqs, askNow]);
    // 운영자 2026-12-18 «각각이 아닌 한번에 할수 있는 버튼도 만들어(상단에)»: 예약할 수 있는 승인 카드(시각이 20분 넘게 남음)
    // 가운데 예약 요청이 아직 없거나(기다림·처리 중이 아닌) 줄을 한 번에 요청한다. PC 는 기다리는 요청을 한 번에 모아 처리한다.
    const schedTargets = useMemo(() => (groups.ok || []).filter(r => !timeLate(r.planned_date || today, r.planned_time, today)
        && !nowReqs.some(q => q.kind === "schedule" && q.queue_id === r.id && (q.status === "pending" || q.status === "running"))), [groups.ok, nowReqs, today]);
    const schedWaiting = nowReqs.filter(q => q.kind === "schedule" && (q.status === "pending" || q.status === "running")).length;
    const [bulkBusy, setBulkBusy] = useState(false);
    const askScheduleAll = useCallback(async () => {
        if (!schedTargets.length) return;
        setBulkBusy(true);
        const { error } = await supabase.from("insta_now_requests").insert(schedTargets.map(r => ({
            kind: "schedule", queue_id: r.id, event_id: r.event_id, title: r.title, requested_by: email || "운영자" })));
        setMsg(error ? `요청하지 못했습니다: ${error.message}` : `예약 등록 ${schedTargets.length}건을 한 번에 요청했습니다 — 10분 안에 PC가 시작합니다(PC가 꺼져 있으면 다음 회차가 합니다)`);
        await load();
        setBulkBusy(false);
    }, [schedTargets, email, load]);
    // 운영자 2026-12-21 «긴급순으로 시간 배치하기(자동 시간 배분)», «2시간 정도 기준»: 예약 전 승인 카드를 급한 순으로 2시간 간격에 놓는다(규칙은 lib spreadTimes).
    // 예약 완료·예약 요청 중인 카드는 건드리지 않고 그 시각을 비켜 간다. −/+ 로 바꾼 시각은 목록에 다시 읽지 않으므로 누를 때 DB 를 새로 읽는다.
    const [spreadBusy, setSpreadBusy] = useState(false);
    const spreadAll = async () => {
        setSpreadBusy(true);
        const [cur, req] = await Promise.all([
            supabase.from("insta_queue").select(COLS).eq("status", "approved"),
            supabase.from("insta_now_requests").select("queue_id").eq("kind", "schedule").in("status", ["pending", "running"]),
        ]);
        if (cur.error || req.error) { setMsg(`시각을 나누지 못했습니다: ${(cur.error || req.error)!.message}`); setSpreadBusy(false); return; }
        const asked = new Set((req.data || []).map(q => q.queue_id));
        const fresh = (cur.data || []) as QRow[];
        const minOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
        const busy = [
            ...past.filter(r => r.status === "posted" && r.posted_at && postedDay(r) >= today).map(r => ({ day: postedDay(r), min: minOf(fmtHm(r.posted_at)), kind: r.kind })),
            ...fresh.filter(r => asked.has(r.id) && r.planned_date).map(r => ({ day: r.planned_date!, min: minOf(r.planned_time || DEFAULT_TIME), kind: r.kind })),
        ];
        const { updates, left } = spreadTimes(fresh.filter(r => !asked.has(r.id)), warnRows, busy, urgencyOf, r => { const x = spanOf(r); return x.end || x.start; }, today, nowHM());
        const who = email || "운영자";
        let saved = 0, fail = "";
        for (const u of updates) {
            const { data, error } = await supabase.from("insta_queue")
                .update({ planned_date: u.planned_date, planned_time: u.planned_time, slot: u.slot, assigned_by: who, updated_by: who, updated_at: new Date().toISOString() })
                .eq("id", u.id).eq("status", "approved").select("id");
            if (error) { fail = error.message; break; }
            saved += data?.length || 0;
        }
        const days = [...new Set(updates.map(u => u.planned_date))].sort()
            .map(d => `${md(d)} ${[...new Set(updates.filter(u => u.planned_date === d).map(u => Number(u.planned_time.slice(0, 2))))].sort((a, b) => a - b).join("·")}시`).join(", ");
        const rest = left.length ? ` ${left.length}건은 행사가 끝나기 전에 남은 자리가 없어 그대로 두었습니다.` : "";
        setMsg(fail ? `${saved}건만 바꾸고 멈췄습니다: ${fail}`
            : saved ? `급한 순으로 ${saved}건을 2시간 간격으로 나눴습니다 — ${days}. 예약은 아직 걸지 않았습니다.${rest}` : `시각을 나눌 카드가 없습니다.${rest}`);
        await load();
        setSpreadBusy(false);
    };

    return (
        <NowCtx.Provider value={nowCtx}>
        <div className="pt-4">
            <h1 className="pica-display text-[25px] leading-tight text-ink">인스타 업로드 대기열</h1>
            <p className="mt-0.5 max-w-3xl text-[13px] leading-relaxed text-ink-soft">
                카드는 «고를 것» → «올라갈 것» → «게시함» 순서로 넘어갑니다. <b className="text-ink">운영자가 할 일은 «고를 것»에서 인스타에 올릴지 정해 «승인»이나 «카드뉴스 제작»을 누르는 것</b>이고(제작 요청한 카드는 만들어지면 바로 «올라갈 것»), 그다음 «올라갈 것»에서 날짜·시각을 정하고 <b className="text-ink">«예약 등록하기»나 «예약 한꺼번에 등록»을 눌러야 올라갑니다</b>(승인만 한 카드는 PC가 예약하지 않습니다). 시각은 −/+ 한 시간 단위(24시간제, 기본 11:00)이고, 그 시각으로 Business Suite 예약 게시가 걸립니다.
                날짜·순서·캡션을 바꾸거나 보류·반려한 카드는 PC 자동 배정이 다시 건드리지 않습니다. 카드를 누르면 카드 그림·캡션을 크게 봅니다.
            </p>
            {err && <p className="pica-err mt-3" role="alert">{err}</p>}
            {msg && <p className="mt-2 text-[13px] font-semibold text-accent" role="status">{msg}</p>}
            {!rows && <p className="py-10 text-center text-[15px] font-semibold text-ink-soft">불러오는 중…</p>}

            {rows && !err && (
                <nav className="mt-4 grid gap-2 grid-cols-2 lg:grid-cols-4" aria-label="단계">
                    {STEPS.map(x => (
                        <button key={x.k} type="button" aria-pressed={cur === x.k} onClick={() => setTab(x.k)}
                            className={`flex flex-col items-start rounded-[14px] px-3.5 py-2.5 text-left ${cur === x.k ? "bg-ink text-paper" : "bg-card text-ink shadow-[0_1px_4px_rgba(30,26,21,.08)]"}`}>
                            <span className="text-[13px] font-bold">{x.t}</span>
                            <span className={`pica-num text-[22px] font-bold leading-tight ${x.k === "pick" && x.n && cur !== x.k ? "text-[#9a4b12]" : ""}`}>{x.n}<span className="ml-0.5 text-[13px] font-semibold">건</span></span>
                        </button>
                    ))}
                </nav>
            )}
            {rows && !err && <p className="mt-3 max-w-3xl rounded-[12px] bg-paper px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink">{step.d}</p>}

            {rows && !err && (cur === "pick" || cur === "ok") && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]" aria-label="거르기·정렬">
                    <select value={fConsent} onChange={e => setFConsent(e.currentTarget.value as "" | ConsentType)} aria-label="동의 종류" className="h-9 rounded-full border border-line bg-card px-3 text-ink">
                        <option value="">동의 종류 전체</option>
                        {(Object.keys(CONSENT_LABEL) as ConsentType[]).map(k => <option key={k} value={k}>{CONSENT_LABEL[k]}</option>)}
                    </select>
                    <select value={fRegion} onChange={e => setFRegion(e.currentTarget.value)} aria-label="지역" className="h-9 rounded-full border border-line bg-card px-3 text-ink">
                        <option value="">지역 전체</option>
                        {regions.map(x => <option key={x} value={x}>{x}</option>)}
                    </select>
                    {cur === "ok" && <>
                        <Button variant={byEvent ? "filled" : "default"} color="dark" radius="xl" size="sm" aria-pressed={byEvent} onClick={() => setByEvent(v => !v)}
                            title={byEvent ? "다시 누르면 올릴 날 순으로 봅니다" : "행사 날짜가 빠른 순으로 묶어 봅니다. 올릴 날·시각은 바뀌지 않습니다"}>행사일시로 배치</Button>
                        <Button color="violet" variant="light" radius="xl" size="sm" disabled={spreadBusy || !groups.ok.length} onClick={() => { void spreadAll(); }}
                            title="예약 전 카드를 급한 순으로 10~21시에 2시간 간격으로 놓습니다(직접 정한 시각도 바뀝니다). 그날 자리가 모자라면 덜 급한 카드는 다음 날로 넘깁니다. 예약 완료된 카드는 그대로입니다">
                            {spreadBusy ? "시각 나누는 중" : "긴급순으로 시간 배치하기"}
                        </Button>
                        <Button color="violet" radius="xl" size="sm" disabled={bulkBusy || !schedTargets.length} onClick={() => { void askScheduleAll(); }}
                            title={schedTargets.length ? `승인한 카드 ${schedTargets.length}건을 각자 정한 날·시각으로 Business Suite에 예약합니다` : "예약할 수 있는 승인 카드가 없습니다(시각이 20분 안이거나 지난 카드는 «긴급순으로 시간 배치하기»로 새 시각을 잡으세요)"}>
                            {schedTargets.length ? `예약 한꺼번에 등록 · ${schedTargets.length}건` : "예약 한꺼번에 등록 · 할 카드 없음"}
                        </Button>
                        {schedWaiting > 0 && <span className="text-[13px] font-semibold text-ink-soft">예약 요청 {schedWaiting}건 기다림·처리 중</span>}
                    </>}
                </div>
            )}

            {/* ② 허락 받음·카드 아직: 같은 카드 틀(운영자 2026-12-07 «허락받음 카드아직도 동일한 카드형태»). 단추 없음 — 카드는 PC 정기 회차가 만든다 */}
            {rows && !err && cur === "pick" && groups.wait.length > 0 && <>
                <h3 className={head}>승인 기다림 — 남은 날이 짧은 순</h3>
                {view(groups.wait).length ? <div className={grid}>{view(groups.wait).map(r => card(r))}</div> : <p className={box}>거른 조건에 맞는 카드가 없습니다.</p>}
            </>}
            {rows && !err && cur === "pick" && !groups.wait.length && !noCard.length && <p className={`mt-3 ${box}`}>없습니다.</p>}
            {rows && !err && cur === "pick" && noCard.length > 0 && <h3 className={head}>카드 아직 — «카드뉴스 제작»을 누르면 다음 PC 회차가 먼저 만듭니다</h3>}
            {rows && !err && cur === "pick" && (
                noCard.length ? (
                    <div className={`mt-3 ${grid}`}>
                        {noCard.map(nc => <NoCardCard key={nc.raw.id} nc={nc} today={today} onOpen={() => setNoCardId(nc.raw.id)} onDone={(m) => { setMsg(m); load(); }} />)}
                    </div>
                ) : null
            )}
            {rows && !err && cur === "ok" && (byEvent ? byEventDay([...groups.ok, ...groups.sched]) : byDay([...groups.ok, ...groups.sched]))}
            {rows && !err && cur === "stuck" && (groups.stuck.length ? <div className={`mt-3 ${grid}`}>{view(groups.stuck).map(r => card(r, false))}</div> : <p className={`mt-3 ${box}`}>없습니다.</p>)}
            {rows && !err && cur === "posted" && (
                groups.posted.length ? groups.posted.map(g => (
                    <section key={g.day} aria-label={dayLabel(g.day, today)}>
                        <h3 className={head}>
                            {dayLabel(g.day, today)}
                            <span className="pica-num ml-2 text-[13px] font-semibold text-ink-soft">피드 {g.rows.filter(x => x.kind === "feed").length} · 스토리 {g.rows.filter(x => x.kind === "story").length}</span>
                        </h3>
                        <div className={grid}>{g.rows.map(r => card(r, false))}</div>
                    </section>
                )) : <p className={`mt-3 ${box}`}>아직 없습니다.</p>
            )}
            {rows && !err && cur === "posted" && postedTotal > postedMax && (
                <div className="mt-4 flex justify-center">
                    <Button variant="default" radius="xl" size="sm" onClick={() => setPostedMax(n => n + POSTED_PAGE)}>이전 게시물 더 보기 · {postedTotal - postedMax}건 남음</Button>
                </div>
            )}

            <Modal opened={!!noCardId} onClose={() => setNoCardId(null)} size="xl" centered title={<span className="text-[13px] font-semibold text-ink-soft">허락 받음 · 카드 아직 — 자세히 보기</span>}
                classNames={{ content: "pica-portal" }} styles={{ body: { paddingTop: 0 } }}>
                {(() => { const nc = noCard.find(x => x.raw.id === noCardId); return nc ? <NoCardDetail nc={nc} today={today} onClose={() => setNoCardId(null)} onDone={(m) => { setMsg(m); load(); }} /> : null; })()}
            </Modal>
            <Modal opened={!!detail} onClose={() => setDetailId(null)} size="xl" centered title={<span className="text-[13px] font-semibold text-ink-soft">업로드 대기열 카드 자세히 보기</span>}
                classNames={{ content: "pica-portal" }} styles={{ body: { paddingTop: 0 } }}>
                {detail && <QueueDetail key={`${detail.id}-${detail.updated_at}`} r={detail} ev={detail.event_id ? events[detail.event_id] : undefined} rows={rows || []} warnRows={warnRows}
                    today={today} act={act} consent={consentOf(detail)} origin={originOf(detail)} onClose={() => setDetailId(null)} />}
            </Modal>
        </div>
        </NowCtx.Provider>
    );
}
