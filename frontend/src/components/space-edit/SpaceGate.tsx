"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { loginHref } from "@/lib/loginFlow";
import { effectiveLabel } from "@/lib/privacyVersion";
import { agreementHandoff } from "@/lib/spaceHandoff";
import type { VenueProfile } from "@/lib/venuePublic";
import { SpaceForm, type EditVenue } from "./SpaceForm";
import { dropPhotos } from "./photos";
import { h1, main, side } from "./style";

type Gate = { state: "loading" | "login" | "error" | "closed" | "edit" | "cut" | "wait" | "taken" | "join" } | { state: "before"; start: string };
const MAIL = "pick.art.pica@gmail.com";

/** 고치기 화면의 문: 로그인했는지, 이 공간을 처음 등록한 계정인지 DB 에 묻고 알맞은 화면을 보인다 (specs/036 US1·US2) */
export function SpaceGate({ venue, profile, rev }: { venue: EditVenue; profile: VenueProfile | null; rev: number }) {
    const [gate, setGate] = useState<Gate>({ state: "loading" });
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

    // 파트너십 양식에 공간 이름과 지역을 채워 둔다. 이름이 달라지면 이 공간의 등록으로 이어지지 않는다.
    // 피카가 아는 공식 계정은 채우지 않는다 — 공간 분이 아닌 사람이 그대로 보내기 쉬워진다
    const fill = () => agreementHandoff.put({ applicant_type: "org", runs_space: true, org_name: venue.name, ...(venue.region && { region: venue.region }), ...(venue.district && { district: venue.district }) });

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
    else if (gate.state === "join") body = <>
        <h1 className={h1}>공간을 먼저 등록해 주세요</h1>
        <p className={p}>«{venue.name}»은 아직 등록한 계정이 없어요. 피카와 파트너십을 맺으면 등록돼요. 피카가 확인하면 그 계정으로 로그인해 바로 고칠 수 있어요.</p>
        <div className="mt-6 flex flex-wrap items-center gap-2"><Link href="/partners#join" prefetch={false} onClick={fill} className={main}>공간 등록하기</Link>{back}</div>
        <p className={`${p} text-[14px] text-ink-soft`}>이미 등록했다면 그때 쓴 계정으로 로그인해 주세요. <Link href="/me#settings" prefetch={false} className="font-bold text-accent">다른 계정으로 바꾸기</Link><br />그 계정인데도 이 화면이 나오면 {MAIL}으로 알려 주세요.</p>
    </>;
    else if (gate.state === "wait") body = <>
        <h1 className={h1}>등록한 내용을 확인하고 있어요</h1>
        <p className={p}>확인이 끝나면 이 계정으로 «{venue.name}» 페이지를 바로 고칠 수 있어요.</p><div className="mt-6">{back}</div>
    </>;
    else if (gate.state === "taken") body = <>
        <h1 className={h1}>처음 등록한 계정으로 로그인해 주세요</h1>
        <p className={p}>«{venue.name}»은 다른 계정으로 먼저 등록했어요. 그 계정으로 로그인하면 바로 고칠 수 있어요. 그 계정을 쓸 수 없다면 {MAIL}으로 알려 주세요.</p>
        <div className="mt-6 flex flex-wrap items-center gap-2"><Link href="/me#settings" prefetch={false} className={main}>다른 계정으로 바꾸기</Link>{back}</div>
    </>;
    else if (gate.state === "cut") body = <>
        <h1 className={h1}>이 계정으로는 고칠 수 없어요</h1>
        <p className={p}>«{venue.name}»을 운영하신다면 {MAIL}으로 알려 주세요.</p><div className="mt-6">{back}</div>
    </>;
    return <main className="mx-auto min-h-[60vh] max-w-[620px] px-4 pb-16 pt-10">{body}</main>;
}
