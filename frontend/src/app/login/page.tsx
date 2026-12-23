"use client";

import { useSyncExternalStore } from "react";
import { SocialLoginButtons } from "@/components/ui/SocialLoginButtons";
import { LegalLinks } from "@/components/ui/LegalLinks";
import { loginLead, loginSmallText, loginWhy } from "@/lib/loginFlow";
import { kakaoFirst } from "@/lib/inApp";

// 로그인과 가입은 소셜 로그인 하나로 한다. 처음 온 사람은 /auth/callback 에서 가입 화면(/welcome)으로 간다.
// 맨 위 줄(Header)은 MainLayout 이 그린다. 색·글꼴은 공개 화면 종이 테마(specs/014 FR-001·002)
// 제목 아래 한 줄은 누른 자리(찜·장소 찜·알림·제보·협약)에 맞춘다(2026-12-23 «로그인에서 놓치는 다섯 곳» ⑤, lib/loginFlow).
// 앱 안 브라우저 안내(InAppNotice)는 로그인 버튼 사이에 있다(SocialLoginButtons).

// 주소의 검색 값. 이 화면 안에서는 바뀌지 않으므로 구독할 것이 없다. 서버 그림에서는 null(한 줄을 비워 둔다)
const noSubscribe = () => () => {};
// 맨 아래 작은 글은 로그인 권유 창과 같은 말(2026-12-23, lib/loginFlow loginSmallText). 카카오 로그인을 끈 때(SocialLoginButtons 와 같은 값)는 구글만
const KAKAO_ENABLED = process.env.NEXT_PUBLIC_KAKAO_LOGIN !== "off";

export default function LoginPage() {
    const search = useSyncExternalStore(noSubscribe, () => window.location.search, () => null);
    const lead = search === null ? null : loginLead(loginWhy(search));
    const ua = useSyncExternalStore(noSubscribe, () => navigator.userAgent, () => "");
    const small = loginSmallText(!KAKAO_ENABLED ? "google" : kakaoFirst(ua) ? "kakao" : "both");

    return (
        <main className="flex min-h-[70vh] items-center justify-center px-4 py-10">
            <div className="pica-box w-full max-w-md p-8">
                <div className="mb-8 text-center">
                    <h1 className="pica-display text-[30px] leading-tight text-ink">로그인</h1>
                    <p className="mt-2 min-h-[1.5em] text-[15px] text-ink-soft">{lead}</p>
                </div>

                <SocialLoginButtons />
                <div className="mt-4"><LegalLinks /></div>

                <p className="mt-6 text-center text-[13px] text-ink-soft">{small}</p>
            </div>
        </main>
    );
}
