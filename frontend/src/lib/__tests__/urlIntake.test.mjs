// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/urlIntake.test.mjs
// «새 행사는 주소만» 바로 처리의 판단 규칙(specs/026)
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkExtract, htmlToText, imageCandidates, imageSize, isHeld, isPrivateUrl, isSns, sameEvent, normTitle, looksLikeIcon, titleSimilarity } from "../urlIntake.ts";

test("주소 거르기: SNS·쉬는 사이트·내부 주소", () => {
    assert.equal(isSns("https://www.instagram.com/p/abc/"), true);
    assert.equal(isSns("https://www.gasc.or.kr/x"), false);
    assert.equal(isHeld("https://busandabom.net/play/view.nm?x=1"), true);
    assert.equal(isHeld("https://www.busan.go.kr/moca/exhibition01"), true);
    assert.equal(isHeld("https://example.or.kr/a", ["example.or.kr"]), true);
    assert.equal(isHeld("https://www.cwcf.or.kr/a"), false);
    for (const u of ["http://localhost:3000", "http://127.0.0.1/x", "http://10.0.0.5/", "http://192.168.1.2", "file:///etc/passwd", "http://intranet/"]) assert.equal(isPrivateUrl(u), true, u);
    assert.equal(isPrivateUrl("https://www.gasc.or.kr/perf/1"), false);
});

test("HTML → 글·그림 후보", () => {
    const html = `<html><head><meta property="og:image" content="/img/poster.jpg"><style>.a{}</style></head>
      <body><script>var x=1</script><h1>겨울&nbsp;음악회 &lt;1부&gt;</h1><p>2026.12.5(토)<br>누리홀</p>
      <img src="/img/logo.png"><img data-src="https://cdn.test/p2.jpg"></body></html>`;
    const t = htmlToText(html);
    assert.ok(t.includes("겨울 음악회 <1부>") && t.includes("누리홀") && !t.includes("var x"));
    const imgs = imageCandidates(html, "https://www.gasc.or.kr/perf/1");
    assert.equal(imgs[0], "https://www.gasc.or.kr/img/poster.jpg");
    assert.equal(imgs.at(-1), "https://www.gasc.or.kr/img/logo.png");   // 로고는 뒤로
    assert.equal(looksLikeIcon("https://x.kr/_res/portal/img/board/icon/ic16_pdf.png"), true);
});

test("칸 검사", () => {
    const ok = { decision: "event", reason: "", title: "겨울 음악회", category: "공연", region: "김해", venue: "누리홀", start: "2026-12-05", end: "2026-12-05",
        poster_url: "https://x.kr/p.jpg", price: "", time: "", description: "", source_name: "김해문화의전당", evidence: "본문" };
    assert.equal(checkExtract(ok, "2026-11-29"), null);
    assert.match(checkExtract({ ...ok, region: "경남" }, "2026-11-29"), /시군/);
    assert.match(checkExtract({ ...ok, start: "12월 5일" }, "2026-11-29"), /기간/);
    assert.match(checkExtract({ ...ok, end: "2026-11-01", start: "2026-11-01" }, "2026-11-29"), /끝난/);
    assert.match(checkExtract({ ...ok, poster_url: "" }, "2026-11-29"), /포스터/);
});

test("같은 행사 판정", () => {
    const e = { title: "‹메모›의 변주", start: "2026-12-05", end: "2026-12-07" };
    assert.equal(sameEvent(e, { title: "<메모>의 변주", event_date_start: "2026-12-01", event_date_end: "2026-12-31" }), true);   // 같은 제목, 기간 겹침
    assert.equal(sameEvent({ title: "송년음악회", start: "2026-12-20", end: "2026-12-20" }, { title: "2026 송년음악회 — 김해", event_date_start: "2026-12-20", event_date_end: "2026-12-20" }), true);
    assert.equal(sameEvent({ title: "송년음악회", start: "2026-12-20", end: "2026-12-20" }, { title: "신년음악회", event_date_start: "2026-12-20", event_date_end: "2026-12-20" }), false);
    assert.equal(normTitle("〈 A · B 〉"), "ab");
});

test("그림 크기 읽기: PNG·GIF", () => {
    const png = new Uint8Array(30); png.set([0x89, 0x50, 0x4e, 0x47]); png.set([0, 0, 0, 16], 16); png.set([0, 0, 0, 16], 20);
    assert.deepEqual(imageSize(png), { w: 16, h: 16 });
    const gif = new Uint8Array(12); gif.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x20, 0x03, 0x58, 0x02]);
    assert.deepEqual(imageSize(gif), { w: 800, h: 600 });
});

test("운영 시험에서 찾은 것(11/29): 카톡 파일 이름 포스터·한 글자 오타 제목", () => {
    assert.equal(looksLikeIcon("https://ticketnew.cwcf.or.kr/rev/upload/play/KakaoTalk_20260421_151723807_02.jpg"), false);
    assert.equal(looksLikeIcon("https://www.cwcf.or.kr/images/icon_facebook_artlink.gif"), true);
    assert.equal(looksLikeIcon("https://www.cwcf.or.kr/images/renew2024/common/logo.png"), true);
    assert.equal(looksLikeIcon("https://www.cwcf.or.kr/images/btn_artinfo_print.gif"), true);
    assert.equal(looksLikeIcon("https://x.kr/music/poster.jpg"), false);
    assert.ok(titleSimilarity("2026 창원역사민속관 명작영화콜렉숀", "2026 창원역사민속관 명작영화콜랙숀") >= 0.8);
    assert.equal(sameEvent({ title: "2026 창원역사민속관 명작영화콜렉숀", start: "2026-01-01", end: "2026-12-23" },
        { title: "2026 창원역사민속관 명작영화콜랙숀", event_date_start: "2026-01-01", event_date_end: "2026-12-23" }), true);
    assert.equal(sameEvent({ title: "송년음악회", start: "2026-12-20", end: "2026-12-20" }, { title: "신년음악회", event_date_start: "2026-12-20", event_date_end: "2026-12-20" }), false);
});
