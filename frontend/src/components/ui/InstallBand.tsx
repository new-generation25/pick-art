"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Download, Ellipsis, Share, SquarePlus, X } from "lucide-react";
import { askInstall, installKind } from "@/lib/install";
import { chromeIntent, inAppBrowser, isAndroid } from "@/lib/inApp";
import { countSite, countSiteOnce, countUtmFromUrl } from "@/lib/countSite";
import { InstallGuide, useInstallKind } from "./InstallApp";

/**
 * 휴대폰 화면 맨 아래 «앱으로 설치» 띠 (12/19 운영자 «앱설치에 대한 안내가 없는거 아니야? 최하단 버튼에 만들던지»).
 * - 설치한 앱으로 열었으면(standalone) 보이지 않는다. 컴퓨터에서도 띠는 없다(꼬리말 «앱 설치»로 같은 안내를 연다)
 * - 설치 창을 띄울 수 있으면(안드로이드 크롬 등) 버튼이 바로 설치 창을 띄우고, 아이폰·그 밖은 설치 방법 시트를 연다
 * - 인스타·페이스북·카톡 앱 안 브라우저는 설치·알림이 안 되므로 «사파리·크롬에서 열기» 안내를 대신 보인다
 *   (방문자 대부분이 인스타에서 온다). 안드로이드는 «크롬으로 열기» 버튼이 바로 크롬을 연다
 * - X 를 누르면 7일 동안 숨긴다(이 기기 localStorage, 서버로 보내지 않음)
 * - 아래에 고정 막대가 있는 화면(행사 상세·단체 안내·설문 등)에서는 띠를 숨기고, 홈 «지도로 보기» 알약은 띠 위로 올린다(--pk-install-band)
 * 띠 노출·설치 누름·설치 완료·앱 안 브라우저 방문은 날짜별 숫자로만 센다(count_site, 관리자 현황 «앱 설치 안내»)
 */
const HIDE_KEY = "pica-install-band-hide-until";
const HIDE_DAYS = 7;
const OPEN_EVENT = "pica:install-open";
// 아래에 자기 고정 막대가 있거나 설치 안내가 이미 있는 화면
const NO_BAND = ["/events/", "/partners", "/venue-survey", "/login", "/signup", "/welcome", "/me", "/settings", "/tip", "/space-link"];
const SPACE_EDIT = /^\/venues\/[^/]+\/edit/;   // 아래에 저장 줄이 붙는 화면(specs/036)

/** 꼬리말 «앱 설치» 같은 다른 자리에서 설치 안내를 연다 */
export function openInstall() {
    window.dispatchEvent(new Event(OPEN_EVENT));
}

const isMobile = () =>
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

type Env = { app: string | null; android: boolean; mobile: boolean };

export function InstallBand() {
    const kind = useInstallKind();
    const pathname = usePathname() || "/";
    const [env, setEnv] = useState<Env | null>(null);
    const [dismissed, setDismissed] = useState(true);
    const [sheet, setSheet] = useState(false);
    const [busy, setBusy] = useState(false);
    const band = useRef<HTMLDivElement>(null);
    const envRef = useRef<Env | null>(null);

    useEffect(() => {
        const ua = navigator.userAgent;
        const e = { app: inAppBrowser(ua), android: isAndroid(ua), mobile: isMobile() };
        envRef.current = e;
        setEnv(e);
        let until = 0;
        try { until = Number(localStorage.getItem(HIDE_KEY) || 0); } catch { /* 저장소를 못 쓰면 띠를 보인다 */ }
        setDismissed(Date.now() < until);
        if (e.app) countSiteOnce("inapp_visit");
        countUtmFromUrl(window.location.search);   // utm 유입(첫 화면 주소에 utm 이 붙었을 때만)

        const onInstalled = () => countSite("app_installed");
        // 꼬리말 «앱 설치»: 설치 창을 띄울 수 있으면 바로, 아니면 시트
        const onOpen = () => {
            countSite("install_click");
            if (!envRef.current?.app && installKind() === "prompt") void askInstall();
            else setSheet(true);
        };
        window.addEventListener("appinstalled", onInstalled);
        window.addEventListener(OPEN_EVENT, onOpen);
        return () => {
            window.removeEventListener("appinstalled", onInstalled);
            window.removeEventListener(OPEN_EVENT, onOpen);
        };
    }, []);

    const show = !!env && env.mobile && !!kind && kind !== "standalone" && !dismissed && !NO_BAND.some(p => pathname.startsWith(p)) && !SPACE_EDIT.test(pathname);

    useEffect(() => {
        if (show && !env?.app) countSiteOnce("install_band_shown");
    }, [show, env]);

    // 띠 높이만큼: 지도 알약은 그 위로(--pk-install-band), 꼬리말 아래에는 여백(맨 아래 글자가 띠 밑에 깔리지 않게)
    useLayoutEffect(() => {
        if (!show || !band.current) return;
        const h = band.current.offsetHeight;
        const root = document.documentElement;
        root.style.setProperty("--pk-install-band", `${h}px`);
        const foot = document.querySelector("footer");
        const prev = foot?.style.paddingBottom ?? "";
        if (foot) foot.style.paddingBottom = `${parseFloat(getComputedStyle(foot).paddingBottom || "0") + h}px`;
        return () => {
            root.style.removeProperty("--pk-install-band");
            if (foot) foot.style.paddingBottom = prev;
        };
    }, [show]);

    const hide = () => {
        try { localStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_DAYS * 86400000)); } catch { /* 이번 화면에서만 숨긴다 */ }
        setDismissed(true);
    };

    const install = async () => {
        countSite("install_click");
        if (kind === "prompt") {
            setBusy(true);
            try { await askInstall(); } finally { setBusy(false); }
        } else setSheet(true);
    };

    return (
        <>
            {show && env && (
                <div ref={band} role="region" aria-label="앱 설치 안내"
                    className="fixed inset-x-0 bottom-0 z-[65] flex items-center gap-2 border-t border-line bg-card px-3 pt-2.5 pb-[calc(10px+env(safe-area-inset-bottom))] shadow-[0_-4px_14px_rgba(30,26,21,.08)]">
                    {env.app ? (
                        <>
                            <p className="min-w-0 flex-1 text-[13.5px] font-semibold leading-[1.4] text-ink">알림·설치는 사파리·크롬에서 할 수 있어요</p>
                            {env.android ? (
                                <a href={chromeIntent(window.location.href)} onClick={() => countSite("install_click")}
                                    className="flex h-10 flex-none items-center rounded-full bg-accent px-4 text-[14px] font-bold text-on-accent no-underline">크롬으로 열기</a>
                            ) : (
                                <button type="button" onClick={() => { countSite("install_click"); setSheet(true); }}
                                    className="h-10 flex-none rounded-full bg-accent px-4 text-[14px] font-bold text-on-accent">여는 방법</button>
                            )}
                        </>
                    ) : (
                        <button type="button" onClick={install} disabled={busy}
                            className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-[15px] font-bold text-on-accent disabled:opacity-50">
                            <Download size={17} aria-hidden className="flex-none" />
                            <span className="truncate">{busy ? "잠시만요…" : "피카 앱으로 설치하고 알림 받기"}</span>
                        </button>
                    )}
                    <button type="button" onClick={hide} aria-label="7일 동안 숨기기"
                        className="flex h-11 w-11 flex-none items-center justify-center rounded-full text-ink-soft">
                        <X size={20} aria-hidden />
                    </button>
                </div>
            )}
            {sheet && env && <InstallSheet app={env.app} android={env.android} kind={kind} onClose={() => setSheet(false)} />}
        </>
    );
}

/** 설치 방법 시트: 앱 안 브라우저면 외부 브라우저로 여는 방법, 아니면 기기별 설치 방법(InstallGuide) */
function InstallSheet({ app, android, kind, onClose }: { app: string | null; android: boolean; kind: ReturnType<typeof useInstallKind>; onClose: () => void }) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", esc);
        return () => window.removeEventListener("keydown", esc);
    }, [onClose]);

    const copy = async () => {
        try { await navigator.clipboard.writeText(window.location.href); setCopied(true); }
        catch { window.prompt("이 주소를 복사해 사파리·크롬에 붙여 넣어 주세요", window.location.href); }
    };

    return (
        <div className="fixed inset-0 z-[1100] flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
            <div role="dialog" aria-modal="true" aria-labelledby="install-sheet-title" onClick={e => e.stopPropagation()}
                className="w-full max-w-[440px] rounded-t-[20px] bg-paper px-5 pt-4 pb-[calc(20px+env(safe-area-inset-bottom))] sm:rounded-[20px]">
                <div className="mb-3 flex items-center justify-between">
                    <h2 id="install-sheet-title" className="text-[17px] font-bold text-ink">피카를 앱으로 설치하기</h2>
                    <button type="button" onClick={onClose} aria-label="닫기" className="flex h-11 w-11 items-center justify-center rounded-full text-ink-soft"><X size={20} aria-hidden /></button>
                </div>
                {app ? (
                    <div className="text-[13.5px] leading-[1.55] text-ink">
                        {/* 아이폰 사파리 시트와 같은 번호 단계로 보여 준다 (12/20 운영자 «이방법») */}
                        <p className="font-semibold">{app} 안에서 열렸어요. 앱 설치와 알림은 {android ? "크롬" : "사파리"}에서만 돼요.</p>
                        {android ? (
                            <ol className="mt-1.5 flex flex-col gap-1 text-ink-soft">
                                <li className="flex items-center gap-1.5"><b className="text-ink">1</b> 아래 <b className="text-ink">크롬으로 열기</b>를 눌러요</li>
                                <li className="flex items-center gap-1.5"><b className="text-ink">2</b> 크롬 화면 아래 <b className="text-ink">피카 앱으로 설치하고 알림 받기</b>를 눌러요</li>
                            </ol>
                        ) : (
                            <ol className="mt-1.5 flex flex-col gap-1 text-ink-soft">
                                <li className="flex items-center gap-1.5"><b className="text-ink">1</b> 오른쪽 위 <Ellipsis className="h-[17px] w-[17px] flex-none text-ink" aria-hidden /> 에서 <b className="text-ink">외부 브라우저로 열기</b>를 골라요</li>
                                <li className="flex items-center gap-1.5"><b className="text-ink">2</b> 사파리 아래의 <Share className="h-[17px] w-[17px] flex-none text-ink" aria-hidden /><b className="text-ink">공유</b> 버튼을 눌러요</li>
                                <li className="flex items-center gap-1.5"><b className="text-ink">3</b> <SquarePlus className="h-[17px] w-[17px] flex-none text-ink" aria-hidden /><b className="text-ink">홈 화면에 추가</b>를 골라요</li>
                                <li className="flex items-center gap-1.5"><b className="text-ink">4</b> 홈 화면의 피카를 열어 알림을 켜요</li>
                            </ol>
                        )}
                        <p className="mt-2 text-[13px] text-ink-soft">메뉴가 안 보이면 주소를 복사해 {android ? "크롬" : "사파리"}에 붙여 넣어 주세요.</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                            {android && (
                                <a href={chromeIntent(window.location.href)} className="flex h-11 items-center rounded-full bg-accent px-4 text-[14.5px] font-bold text-on-accent no-underline">크롬으로 열기</a>
                            )}
                            <button type="button" onClick={copy} className="h-11 rounded-full border border-ink bg-card px-4 text-[14.5px] font-bold text-ink">
                                {copied ? "주소를 복사했어요" : "주소 복사"}
                            </button>
                        </div>
                    </div>
                ) : (
                    <>
                        <InstallGuide kind={kind} />
                        <p className="mt-3 border-t border-line pt-3 text-[13px] leading-[1.55] text-ink-soft">
                            알림은 로그인한 뒤 <Link href="/me" onClick={onClose} className="font-bold text-ink underline underline-offset-4">내 정보</Link> › 휴대폰 알림에서 켜요.
                        </p>
                    </>
                )}
            </div>
        </div>
    );
}

/** 꼬리말 «앱 설치» 링크. 설치한 앱으로 열었으면 보이지 않는다 */
export function InstallFooterLink({ className }: { className?: string }) {
    const kind = useInstallKind();
    if (!kind || kind === "standalone") return null;
    return <button type="button" onClick={openInstall} className={className}>앱 설치</button>;
}
