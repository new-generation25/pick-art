"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { loginHref } from "@/lib/loginFlow";
import { effectiveLabel } from "@/lib/privacyVersion";
import { REJECT_REASONS, isLoggedOut, spaceErrorText } from "@/lib/spaceEdit";
import type { VenueProfile } from "@/lib/venuePublic";
import { SpaceForm, type EditVenue } from "./SpaceForm";
import { dropPhotos } from "./photos";
import { bad, h1, main, side } from "./style";

type Request = { status: "new" | "sent" | "expired" | "rejected" | "done"; reason: string | null };
type Gate = { state: "loading" | "login" | "error" | "closed" | "edit" } | { state: "before"; start: string } | { state: "ask"; handle: string | null; request: Request | null };

/** 고치기 화면의 문: 로그인했는지, 이 공간을 고칠 수 있는지 DB 에 묻고 알맞은 화면을 보인다 (specs/036 US1·US2) */
export function SpaceGate({ venue, profile, rev }: { venue: EditVenue; profile: VenueProfile | null; rev: number }) {
    const [gate, setGate] = useState<Gate>({ state: "loading" });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const load = useCallback(async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user) { setGate({ state: "login" }); return; }
        const { data, error: e } = await supabase.rpc("open_space_edit", { p_venue: venue.id });
        setGate(e || !data ? { state: "error" } : (data as Gate));
        const loose = (data as { loose?: string[] } | null)?.loose;
        if (loose?.length) void dropPhotos(loose);   // 올려 두고 저장하지 않은 사진의 공개 사본
    }, [venue.id]);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 처음 한 번 읽는다
    useEffect(() => { void load(); }, [load]);

    const ask = async () => {
        setBusy(true); setError("");
        const { error: e } = await supabase.rpc("ask_space_link", { p_venue: venue.id });
        if (e && isLoggedOut(e.message)) setGate({ state: "login" });
        else if (e) setError(e.message.includes("daily_limit") ? spaceErrorText(e.message) : "신청을 보내지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요."); else await load();
        setBusy(false);
    };

    if (gate.state === "edit") return <SpaceForm venue={venue} profile={profile} rev={rev} />;
    const back = <Link href={`/venues/${venue.id}`} className={side}>공간 페이지 보기</Link>;
    const p = "mt-3 text-[16px] leading-[1.7] text-ink";
    let body: React.ReactNode;
    if (gate.state === "loading") body = <p role="status" className={p}>불러오고 있어요</p>;
    else if (gate.state === "login") body = <>
        <h1 className={h1}>내 공간 고치기</h1>
        <p className={p}>로그인하면 «{venue.name}»의 운영 시간, 관람료, 사진을 직접 고칠 수 있어요.</p>
        <div className="mt-6 flex flex-wrap gap-2"><Link href={loginHref(`/venues/${venue.id}/edit`, "space")} prefetch={false} className={main}>로그인하기</Link></div>
    </>;
    else if (gate.state === "before") body = <>
        <h1 className={h1}>{effectiveLabel(gate.start)}부터 고칠 수 있어요</h1>
        <p className={p}>그날부터 «{venue.name}»의 운영 시간, 관람료, 사진을 직접 고칠 수 있어요.</p><div className="mt-6">{back}</div>
    </>;
    else if (gate.state === "closed") body = <><h1 className={h1}>여기서 고칠 수 없는 공간이에요</h1><div className="mt-6">{back}</div></>;
    else if (gate.state === "error") body = <>
        <h1 className={h1}>불러오지 못했어요</h1><p className={p}>인터넷 연결을 확인하고 다시 눌러 주세요.</p>
        <button type="button" onClick={() => { setGate({ state: "loading" }); void load(); }} className={`${main} mt-6`}>다시 불러오기</button>
    </>;
    else if (gate.state === "ask") {
        const r = gate.request, waiting = r?.status === "new" || r?.status === "sent";
        body = waiting ? <>
            <h1 className={h1}>신청을 받았어요</h1>
            <p className={p}>{gate.handle ? <>공식 인스타그램 <b>@{gate.handle}</b>으로 확인 링크를 보내 드려요. </> : "공간의 공식 인스타그램으로 확인 링크를 보내 드려요. "}인스타그램 메시지함과 메시지 요청함을 봐 주세요.</p>
            <div className="mt-6">{back}</div>
        </> : <>
            <h1 className={h1}>공간 분인지 한 번만 확인할게요</h1>
            {r?.status === "rejected" && <p className={p}>지난 신청에는 링크를 보내지 못했어요. {REJECT_REASONS[r.reason || ""] || ""}</p>}
            {r?.status === "expired" && <p className={p}>전에 보낸 링크는 기한이 지났어요. 다시 신청하면 새로 보내 드려요.</p>}
            <p className={p}>«{venue.name}» 공식 인스타그램{gate.handle && <> <b>@{gate.handle}</b></>}으로 확인 링크를 보내 드려요. 링크를 열고 로그인하면 이 공간을 고칠 수 있어요.</p>
            {error && <p role="alert" className={bad}>{error}</p>}
            <div className="mt-6 flex flex-wrap items-center gap-2"><button type="button" disabled={busy} onClick={ask} className={main}>{busy ? "보내고 있어요" : "확인 링크 받기"}</button>{back}</div>
        </>;
    }
    return <main className="mx-auto min-h-[60vh] max-w-[620px] px-4 pb-16 pt-10">{body}</main>;
}
