// 인스타 DM 대화 한 개를 «누가 · 무엇을» 글자로 읽는다(javascript_tool 에 이 파일 내용을 그대로 넣는다).
// 2026-12-08 운영자 «왜 이렇게 오래걸려? 그냥 전체 대화를 읽고 어떻게 응답할지 결정 하면 되잖아».
// innerText 에는 말풍선이 왼쪽(상대)인지 오른쪽(우리)인지가 없어서 12/7 에 우리가 보낸 공유를 상대 것으로 읽었다.
// 그래서 글자마다 화면 위치를 재서 가른다: 상대 말풍선은 대화창 왼쪽 끝, 우리 것은 오른쪽 끝, 날짜·시각은 가운데.
// 결과: {msgs:[{who:"상대"|"우리"|"시각", text}], last_who, unsure}. unsure 가 있으면 그 대화만 스크린샷으로 본다.
(() => {
  const box = document.querySelector('div[role="textbox"][contenteditable="true"]');
  if (!box) return { error: "대화창 입력칸을 못 찾음 — 대화를 연 뒤에 부른다" };
  const tb = box.getBoundingClientRect();
  // 대화창 폭: 입력칸 왼쪽 조금 앞 ~ 화면 오른쪽 (입력칸 오른쪽 단추 자리까지)
  const paneL = tb.left - 50, paneR = Math.min(innerWidth, tb.right + 140), mid = (paneL + paneR) / 2;
  const skip = /^(확인한 시간:|\d+(분|시간|일) 전|메시지 입력\.\.\.|프로필 보기|.+ · Instagram)$/;
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const parts = []; let n;
  while ((n = w.nextNode())) {
    const s = n.textContent.trim();
    if (!s || skip.test(s)) continue;
    const rg = document.createRange(); rg.selectNodeContents(n);
    const b = rg.getBoundingClientRect();
    if (b.width < 1 || b.bottom > tb.top || b.left < paneL - 10 || b.right > paneR + 10) continue;
    let who;
    if (Math.abs((b.left + b.right) / 2 - mid) < 120 && b.width < 260) {
      // 가운데 글자: 날짜·시각이면 남기고, 그 밖(맨 위 이름·계정, «… 님이 메시지를 좋아합니다» 같은 안내)은 버린다
      if (/오전|오후|^\(?[월화수목금토일]\)|\d+월 \d+일|\d{4}[.년]|어제|오늘/.test(s)) who = "시각"; else continue;
    }
    else if (b.right > paneR - 90 || b.left > mid) who = "우리";   // 우리 말풍선: 오른쪽 끝에 붙거나(긴 줄) 가운데보다 오른쪽에서 시작(짧은 줄·공유 카드)
    else if (b.left < mid - 150) who = "상대";
    else who = "?";
    parts.push({ who, text: s, y: b.top });
  }
  // 맨 위 프로필 머리(이름·계정)는 첫 날짜·시각 줄 앞에 있다 → 버린다. 같은 쪽이 이어지면 한 말로 붙인다
  const first = parts.findIndex(p => p.who === "시각");
  const body = first > 0 && parts.slice(0, first).every(p => p.y < 400) ? parts.slice(first) : parts;
  const msgs = [];
  for (const p of body) {
    const last = msgs[msgs.length - 1];
    if (last && last.who === p.who && p.who !== "시각" && p.y - last.y < 400) { last.text += " " + p.text; last.y = p.y; }
    else msgs.push({ ...p });
  }
  const talk = msgs.filter(m => m.who === "상대" || m.who === "우리");
  return {
    msgs: msgs.slice(-12).map(({ who, text }) => ({ who, text: text.slice(0, 300) })),
    last_who: talk.length ? talk[talk.length - 1].who : null,
    unsure: msgs.filter(m => m.who === "?").map(m => m.text.slice(0, 60)),
  };
})()
