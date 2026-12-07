// 인스타 DM 받은편지함 목록을 한 번에 글자로 읽는다(https://www.instagram.com/direct/inbox/ 에서 javascript_tool 에 이 파일 내용을 그대로 넣는다).
// 2026-12-08 운영자 «왜 이렇게 오래걸려? 그냥 전체 대화를 읽고 어떻게 응답할지 결정 하면 되잖아».
// 결과: {me, items:[{name, last, kind, age}]}
//   kind: "우리 말"(«회원님:»으로 시작 — 열지 않는다) · "좋아요만"(«메시지를 좋아합니다» — 허락 아님, 열어 읽음만)
//         · "첨부"(«첨부 파일을 보냈습니다» — 우리가 보낸 공유일 수 있다, 열어서 ig_dm_thread.js 로 누가 보냈는지 본다)
//         · "막힘"(«… 메시지를 받을 수 없습니다») · "상대 말"(답 — 연다)
// age 는 목록의 «7시간»·«1일» 그대로. 지난 처리 시각(insta_state.py last-check) 이후 것만 연다.
await (async () => {
  await new Promise(r => setTimeout(r, 2500));
  const me = !!document.querySelector('a[href="/picka.news/"]');
  const rows = [...document.querySelectorAll('div[role="listitem"], div[role="button"]')]
    .map(e => e.innerText.split("\n").map(s => s.trim()).filter(s => s && s !== "·"))
    .filter(p => p.length >= 3 && p.some(x => /님$/.test(x)));
  const seen = new Set(), items = [];
  for (const p of rows) {
    const ni = p.findIndex(x => /님$/.test(x));
    if (ni < 0) continue;
    const name = p[ni].replace(/님$/, ""), last = p[ni + 1] || "", age = p[p.length - 1];
    if (seen.has(name)) continue; seen.add(name);
    const kind = /^회원님:/.test(last) ? "우리 말" : /메시지를 좋아합니다/.test(last) ? "좋아요만"
      : /첨부 파일을 보냈습니다/.test(last) ? "첨부" : /메시지를 받을 수 없습니다/.test(last) ? "막힘" : "상대 말";
    items.push({ name, last: last.slice(0, 120), kind, age });
  }
  return { me, n: items.length, items };
})()
