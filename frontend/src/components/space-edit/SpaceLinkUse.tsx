"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { loginHref } from "@/lib/loginFlow";
import { effectiveLabel } from "@/lib/privacyVersion";
import { spaceErrorText } from "@/lib/spaceEdit";
import { bad, h1, main, side } from "./style";

type Info = { state: "ok" | "used" | "expired" | "revoked" | "invalid" | "error"; venue_id?: string; name?: string; start?: string | null };

/** 인스타그램 메시지로 받은 확인 링크 (specs/036 US2). 여는 것만으로는 쓰이지 않고, 로그인한 뒤 단추를 눌러야 그 계정에 이어진다 */
export function SpaceLinkUse({ token }: { token: string }) {
    const router = useRouter();
    const [info, setInfo] = useState<Info | null>(null);
    const [who, setWho] = useState<string | null>(null);   // 로그인한 계정의 닉네임. null 이면 로그인 전
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
        (async () => {
            const [{ data, error: e }, { data: { session } }] = await Promise.all([supabase.rpc("space_link_state", { p_token: token }), supabase.auth.getSession()]);
            if (session?.user) {
                const { data: me } = await supabase.from("profiles").select("nickname").eq("id", session.user.id).maybeSingle();
                setWho((me?.nickname as string) || "");
            }
            setInfo(e || !data ? { state: "error" } : (data as Info));
        })();
    }, [token]);

    const use = async () => {
        setBusy(true); setError("");
        const { data, error: e } = await supabase.rpc("use_space_link", { p_token: token });
        if (e || !data) { setError(spaceErrorText(e?.message).replace("저장하지", "연결하지")); setBusy(false); return; }
        router.replace(`/venues/${data as string}/edit`);
    };

    const p = "mt-3 text-[16px] leading-[1.7] text-ink";
    let body: React.ReactNode;
    if (!info) body = <p role="status" className={p}>불러오고 있어요</p>;
    else if (info.state === "error") body = <><h1 className={h1}>불러오지 못했어요</h1><p className={p}>인터넷 연결을 확인하고 이 화면을 다시 열어 주세요.</p></>;
    else if (info.state !== "ok") body = <>
        <h1 className={h1}>{info.state === "used" ? "이미 쓴 링크예요" : info.state === "expired" ? "기한이 지난 링크예요" : info.state === "invalid" ? "링크 주소가 맞지 않아요" : "더 쓸 수 없는 링크예요"}</h1>
        <p className={p}>{info.state === "used" ? "이 링크를 쓴 계정으로 로그인하면 바로 고칠 수 있어요." : info.state === "invalid" ? "받은 메시지에서 다시 눌러 주세요." : "새 링크를 받았다면 그 링크를 열어 주세요. 없다면 다시 신청할 수 있어요."}</p>
        {info.venue_id && <Link href={`/venues/${info.venue_id}/edit`} prefetch={false} className={`${main} mt-6`}>{info.state === "used" ? "내 공간 고치기" : "다시 신청하기"}</Link>}
    </>;
    else if (info.start) body = <><h1 className={h1}>{effectiveLabel(info.start)}부터 쓸 수 있어요</h1><p className={p}>그날부터 이 링크를 열고 로그인하면 «{info.name}» 페이지를 직접 고칠 수 있어요.</p></>;
    else body = <>
        <h1 className={h1}>«{info.name}» 페이지를 직접 고칠 수 있어요</h1>
        {who === null ? <>
            <p className={p}>로그인하면 그 계정으로 운영 시간, 관람료, 사진을 고칠 수 있어요. 공간에서 계속 쓸 계정으로 로그인해 주세요.</p>
            <Link href={loginHref(`/space-link/${token}`, "space")} prefetch={false} className={`${main} mt-6`}>로그인하기</Link>
        </> : <>
            <p className={p}>지금 로그인한 계정{who && <> <b>{who}</b></>}에 이어 드릴게요. 링크는 한 번만 쓸 수 있어요.</p>
            {error && <p role="alert" className={bad}>{error}</p>}
            <div className="mt-6 flex flex-wrap items-center gap-2">
                <button type="button" disabled={busy} onClick={use} className={main}>{busy ? "잇고 있어요" : "이 계정으로 고치기"}</button>
                <Link href="/me#settings" prefetch={false} className={side}>다른 계정으로 바꾸기</Link>
            </div>
        </>}
    </>;
    return <main className="mx-auto min-h-[60vh] max-w-[620px] px-4 pb-16 pt-10">{body}</main>;
}
