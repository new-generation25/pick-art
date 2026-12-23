// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/inApp.test.mjs
// 앱 안 브라우저 판별과 로그인 버튼 순서 (2026-12-23 «로그인에서 놓치는 다섯 곳» ④)
import { test } from "node:test";
import assert from "node:assert/strict";
import { inAppBrowser, kakaoFirst } from "../inApp.ts";

// 아래 UA 는 각 앱이 보내는 모양을 본뜬 예시다(버전 숫자는 다를 수 있다)
const UA = {
    instaIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 340.0.2.23.81 (iPhone15,2; iOS 17_5; ko_KR; ko; scale=3.00; 1179x2556; 620000000)",
    instaAndroid: "Mozilla/5.0 (Linux; Android 14; SM-S921N Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Instagram 340.0.0.22.109 Android (34/14; 480dpi; 1080x2340; samsung; SM-S921N; e1q; qcom; ko_KR; 620000000)",
    fbIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.98;FBBV/600000000;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/ko_KR;FBOP/5]",
    kakao: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0",
    naver: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 NAVER(inapp; search; 2000; 12.6.3; 15PRO)",
    line: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.10.0",
    androidWebview: "Mozilla/5.0 (Linux; Android 13; SM-A536N Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36",
    chromeAndroid: "Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.71 Mobile Safari/537.36",
    samsung: "Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36",
    safariIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    chromeIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1",
    chromePc: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
};

test("앱 안 브라우저는 앱 이름을 돌려준다", () => {
    assert.equal(inAppBrowser(UA.instaIos), "인스타그램");
    assert.equal(inAppBrowser(UA.instaAndroid), "인스타그램");
    assert.equal(inAppBrowser(UA.fbIos), "페이스북");
    assert.equal(inAppBrowser(UA.kakao), "카카오톡");
    assert.equal(inAppBrowser(UA.naver), "네이버");
    assert.equal(inAppBrowser(UA.line), "라인");
    assert.equal(inAppBrowser(UA.androidWebview), "앱");
});

test("보통 브라우저는 null", () => {
    for (const k of ["chromeAndroid", "samsung", "safariIos", "chromeIos", "chromePc"]) {
        assert.equal(inAppBrowser(UA[k]), null, k);
    }
    assert.equal(inAppBrowser(""), null);
});

test("앱 안 브라우저면 카카오가 먼저, 보통 브라우저는 그대로(구글 먼저)", () => {
    assert.equal(kakaoFirst(UA.instaIos), true);
    assert.equal(kakaoFirst(UA.instaAndroid), true);
    assert.equal(kakaoFirst(UA.fbIos), true);
    assert.equal(kakaoFirst(UA.chromeAndroid), false);
    assert.equal(kakaoFirst(UA.safariIos), false);
    assert.equal(kakaoFirst(UA.chromePc), false);
});
