"""공간 안내 설문을 «실제 페이지처럼» 눌러 볼 수 있는 한 파일 HTML 로 만든다(운영자 검토용, 저장 안 함).

- 문항: docs/partner/venue_survey_items.json
- 미리 찾은 답: docs/partner/venue_prefill/merged_2026-12-18.json 에서 유형마다 칸이 가장 많은 공간 하나(retype 기준)
- 모양: frontend/src/components/venue-survey/SurveyApp.tsx 의 색·버튼·카드 모양을 그대로 옮김
사용 (저장소 루트): PYTHONIOENCODING=utf-8 python collector/tools/venue_survey_mock.py
→ docs/partner/venue_survey_v2_mock.html
"""
import json, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
P = lambda *a: os.path.join(ROOT, *a)
survey = json.load(open(P("docs/partner/venue_survey_items.json"), encoding="utf-8"))
merged = {v["token"]: v for v in json.load(open(P("docs/partner/venue_prefill/merged_2026-12-18.json"), encoding="utf-8"))["venues"]}
retype = json.load(open(P("docs/partner/venue_prefill/retype_2026-12-18.json"), encoding="utf-8"))["venues"]

samples = {}
for x in retype:
    v = merged.get(x["token"])
    t = x["new_type"]
    if not v or t not in {ty["id"] for ty in survey["types"]}:
        continue
    if t not in samples or len(v["fields"]) > len(samples[t]["fields"]):
        samples[t] = {"name": x["name"], "region": v.get("region", ""),
                      "fields": {k: {"value": f.get("value", ""), "kind": f.get("kind", ""), "date": f.get("source_date", "")}
                                 for k, f in v["fields"].items()}}

data = json.dumps({"survey": survey, "samples": samples}, ensure_ascii=False).replace("</", "<\\/")

HTML = r"""<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>공간 안내 설문 — 실제 화면 미리보기</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable.min.css">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Black+Han+Sans&display=swap">
<style>
:root{--paper:#ecede6;--card:#f7f7f2;--ink:#1a1a1a;--soft:#55554f;--line:#1a1a1a;--accent:#2350d8;--accent-soft:#e3e9fb;--mark:#ff4fa3;--err:#b3261e}
*{box-sizing:border-box}html,body{margin:0}body{background:var(--paper);color:var(--ink);font-family:"Pretendard Variable",Pretendard,"Malgun Gothic",sans-serif;-webkit-font-smoothing:antialiased}
.display{font-family:"Black Han Sans","Pretendard Variable",sans-serif;font-weight:400;letter-spacing:-.01em;text-shadow:3px 2px 0 rgba(255,79,163,.85)}
.topbar{position:fixed;top:0;left:0;right:0;height:60px;background:var(--paper);border-bottom:1.5px solid var(--ink);display:flex;align-items:center;padding:0 20px;z-index:10}
.topbar b{font-family:"Black Han Sans",sans-serif;font-size:24px;font-weight:400;text-shadow:2px 1.5px 0 rgba(255,79,163,.9)}
.wrap{max-width:480px;margin:0 auto;padding:76px 24px 96px}
.dev{margin-top:12px;border-radius:16px;background:#fff4d6;box-shadow:inset 0 0 0 1.5px #e8c66a;padding:12px 16px;font-size:14px;line-height:1.55}
.dev .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.chip{border:0;border-radius:999px;padding:5px 11px;font-size:13px;font-weight:700;background:var(--card);color:var(--ink);box-shadow:inset 0 0 0 1px #cfc5b4;cursor:pointer;font-family:inherit}
.chip.on{background:var(--ink);color:var(--paper)}
.btn{display:inline-flex;min-height:52px;align-items:center;justify-content:center;border-radius:999px;padding:0 24px;font-size:16px;font-weight:700;border:0;cursor:pointer;font-family:inherit;text-decoration:none;width:100%}
.primary{background:var(--accent);color:#fff}.secondary{background:var(--card);color:var(--ink);box-shadow:inset 0 0 0 1.5px #cfc5b4}
.card{border-radius:24px;background:var(--card);box-shadow:0 1px 4px rgba(30,26,21,.06)}
fieldset.card{border:0;margin:0;padding:24px 20px;display:flex;flex-direction:column;gap:28px}
legend{float:left;width:100%;font-size:19px;font-weight:700;line-height:1.35;padding:0}
legend span{display:block;margin-top:8px;font-size:14.5px;font-weight:400;line-height:1.6;color:var(--soft)}
.q{font-size:16.5px;font-weight:700;line-height:1.4}
.hint{margin-top:2px;font-size:13.5px;color:var(--soft)}
.opts{margin-top:10px;display:flex;flex-direction:column;gap:8px;border-radius:16px}
.opt{display:flex;min-height:52px;align-items:center;gap:12px;border-radius:14px;padding:10px 16px;font-size:15.5px;line-height:1.35;background:var(--card);box-shadow:inset 0 0 0 1.5px #cfc5b4;cursor:pointer}
.opt.on{background:var(--accent-soft);color:var(--accent);font-weight:700;box-shadow:inset 0 0 0 1.5px var(--accent)}
.opt.dis{opacity:.45}.opt input{width:20px;height:20px;flex:none;accent-color:var(--accent)}
.field{width:100%;border:0;border-radius:14px;background:var(--paper);padding:14px 16px;font-size:16px;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--line);outline:none;font-family:inherit;margin-top:10px}
.field:focus{background:var(--card);box-shadow:inset 0 0 0 2px var(--accent)}.field.num{max-width:12rem}
.count{margin-top:4px;text-align:right;font-size:12.5px;color:var(--soft)}
.bad .opts,.bad .field,.bad .confirm{box-shadow:inset 0 0 0 2px var(--err)!important}.errtext{margin-top:6px;font-size:13.5px;font-weight:600;color:var(--err)}
.clear{margin-top:4px;background:none;border:0;padding:6px 0;font-size:13.5px;color:var(--soft);text-decoration:underline;text-underline-offset:4px;cursor:pointer;font-family:inherit}
.check{display:flex;gap:12px;border-radius:14px;background:var(--paper);padding:16px;cursor:pointer}.check input{width:24px;height:24px;flex:none;margin-top:1px;accent-color:var(--accent)}.check span{font-size:16px;font-weight:700;line-height:1.4}
.confirm{border-radius:18px;background:var(--paper);padding:16px;box-shadow:inset 0 0 0 1.5px #cfc5b4}
.confirm .lab{font-size:13px;font-weight:700;color:var(--accent)}.confirm .val{margin-top:4px;font-size:16.5px;font-weight:700;line-height:1.45}
.confirm .src{margin-top:4px;font-size:12.5px;color:var(--soft)}
.cbtns{margin-top:12px;display:flex;flex-wrap:wrap;gap:6px}
.cb{border:0;border-radius:999px;min-height:40px;padding:0 14px;font-size:14px;font-weight:700;background:var(--card);color:var(--ink);box-shadow:inset 0 0 0 1.5px #cfc5b4;cursor:pointer;font-family:inherit}
.cb.on{background:var(--accent);color:#fff;box-shadow:none}
.fix{margin-top:14px;padding-top:14px;border-top:1.5px dashed #cfc5b4}
.photos{margin-top:10px;display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.slot{position:relative;aspect-ratio:1;border-radius:14px;background:var(--paper);box-shadow:inset 0 0 0 1.5px #cfc5b4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:12.5px;color:var(--soft);cursor:pointer;overflow:hidden;text-align:center;padding:4px}
.slot b{font-size:22px;font-weight:400;color:var(--accent);line-height:1}.slot img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.slot .x{position:absolute;top:4px;right:4px;width:24px;height:24px;border-radius:999px;border:0;background:rgba(26,26,26,.75);color:#fff;font-size:14px;cursor:pointer;z-index:2}
.slot .nm{position:absolute;left:0;right:0;bottom:0;background:rgba(26,26,26,.6);color:#fff;font-size:11.5px;padding:3px;z-index:1}
.note{margin-top:20px;border-radius:14px;background:var(--accent-soft);padding:12px 16px;font-size:15px;line-height:1.6}
.alert{border-radius:14px;background:#f3e2dd;padding:12px 16px;font-size:15px}
.back{background:none;border:0;padding:10px 0;font-size:14px;font-weight:700;color:var(--soft);text-decoration:underline;text-underline-offset:4px;cursor:pointer;font-family:inherit}
.eyebrow{margin-top:8px;font-size:13px;font-weight:700;letter-spacing:.02em;color:var(--accent)}
h1.display{margin:8px 0 0;font-size:30px;line-height:1.3}
p.lead{margin:8px 0 0;font-size:15px;line-height:1.6;color:var(--soft)}
form{margin-top:28px;display:flex;flex-direction:column;gap:16px}
.grid{display:grid;gap:12px;margin-top:28px}
.linkbox{margin-top:24px;padding:20px;font-size:14.5px;line-height:1.6}
.linkbox .url{margin-top:8px;border-radius:12px;background:var(--paper);padding:10px 12px;font-family:ui-monospace,monospace;font-size:13px;word-break:break-all}
.grp{border-top:1.5px solid #e0ddd2;padding-top:10px}.gl{font-size:13px;font-weight:700;color:var(--accent);margin-bottom:2px}
.row{display:grid;grid-template-columns:76px 1fr auto;gap:4px 10px;align-items:start;padding:9px 0;border-bottom:1px dashed #e0ddd2}
.row .rl{font-size:13.5px;color:var(--soft);padding-top:2px}.row .rv{font-size:15.5px;font-weight:600;line-height:1.45;word-break:break-all}
.row .rfix{background:none;border:0;padding:2px 0;font-size:13.5px;font-weight:700;color:var(--accent);text-decoration:underline;text-underline-offset:3px;cursor:pointer;font-family:inherit;white-space:nowrap}
.row .fix{grid-column:1/-1;margin-top:6px;border-top:0;padding:12px;border-radius:14px;background:var(--paper)}
.row .tag{display:inline-block;font-size:12px;font-weight:700;color:#fff;background:var(--accent);border-radius:6px;padding:1px 6px;margin-left:4px}
.gs{margin-top:6px;font-size:12px;color:var(--soft)}.okall{margin-top:4px}
.bullets{margin:16px 0 0;padding-left:20px;font-size:15.5px;line-height:1.7}
</style></head><body>
<div class="topbar"><b>피카</b></div>
<div class="wrap"><div class="dev" id="dev"></div><div id="app"></div></div>
<script id="data" type="application/json">__DATA__</script>
<script>
const D=JSON.parse(document.getElementById('data').textContent),S=D.survey;
const TYPES=S.types, ITEMS={};S.sections.forEach(s=>s.items.forEach(i=>ITEMS[i.id]=i));
const itemPrefill={};S.prefill_fields.forEach(p=>p.items.forEach(id=>{(itemPrefill[id]=itemPrefill[id]||[]).push(p.key)}));
const ctypeItem=ITEMS.c_type;
// 예매처(작품 하나)에서 온 값 중 공연마다 다를 수 있는 칸 — «늘 같아요/공연마다 달라요»로 묻는다
const PER_SHOW=new Set(['ticket_pickup','entry_start','seat_assign','late_entry','discounts','running_time','participation','photo']);
let st={type:'theater',view:'form1',ans:{},cards:{},errs:{},withPrefill:true,photos:[],notice:''};
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const typeLabel=id=>TYPES.find(t=>t.id===id).label;
const curType=()=>{const o=st.ans.c_type;const t=TYPES.find(t=>t.label===o);return t?t.id:null};
const sample=()=>st.withPrefill?D.samples[st.type]:null;
function reset(){st.ans={c_type:typeLabel(st.type)};st.cards={};st.allOk=false;st.errs={};st.photos=[];st.notice='';}
function shown(it){if(!it.show_if)return true;return Object.entries(it.show_if).every(([k,v])=>{const a=st.ans[k];const vs=Array.isArray(v)?v:[v];return Array.isArray(a)?a.some(x=>vs.includes(x)):vs.includes(a)})}
function sections(part){const t=curType();return S.sections.filter(s=>s.part===part&&(!t?s.id==='common'||s.id==='intro'||s.id==='submit':s.applies.includes(t)))}
// 이 유형에서 보이는 문항 중 미리 찾은 값이 있는 칸 → 카드
function prefillCards(part){const sm=sample();if(!sm)return[];const vis=new Set();sections(part).forEach(s=>s.items.forEach(i=>vis.add(i.id)));
 return S.prefill_fields.filter(p=>sm.fields[p.key]&&sm.fields[p.key].value&&(p.items.length?p.items.some(id=>vis.has(id)):part===1)).map(p=>({...p,items:p.items.filter(id=>vis.has(id)),f:sm.fields[p.key]}))}
function coveredIds(part){const c=new Set();prefillCards(part).forEach(p=>p.items.forEach(id=>c.add(id)));return c}
const kindWord=k=>({'공식':'누리집·공식 안내','인스타':'인스타 소개글','예매처':'예매처 안내','KOPIS':'KOPIS 공연시설 정보','피카':'피카에 올라온 행사','기사':'기사','후기':'후기','링크페이지':'인스타 링크 페이지','관광정보':'관광 안내','검색요약':'검색 결과','공공안내':'공공 안내'}[k]||k||'자료');
function render(){renderDev();const a=document.getElementById('app');a.innerHTML=({landing:vLanding,form1:()=>vForm(1),form2:()=>vForm(2),done:vDone})[st.view]();bind();}
function renderDev(){const sm=D.samples[st.type];document.getElementById('dev').innerHTML=`<b>미리보기 — 저장되지 않아요.</b> 운영자 확인용으로 실제 설문 화면을 그대로 옮겼어요.
 <div class="chips">${TYPES.map(t=>`<button class="chip ${t.id===st.type?'on':''}" data-type="${t.id}">${esc(t.label.replace(/\(.*\)/,''))}</button>`).join('')}</div>
 <div class="chips"><button class="chip ${st.withPrefill?'on':''}" data-pf="1">공간별 링크(미리 찾은 답 있음${sm?': '+esc(sm.name):''})</button><button class="chip ${!st.withPrefill?'on':''}" data-pf="0">공용 링크(미리 찾은 답 없음)</button></div>
 <div class="chips">${['landing','form1','form2','done'].map(v=>`<button class="chip ${st.view===v?'on':''}" data-view="${v}">${{landing:'첫 화면',form1:'1부',form2:'2부',done:'끝'}[v]}</button>`).join('')}</div>`}
function vLanding(){const sm=sample();const nm=sm?sm.name:'';return `<div style="padding-top:20px">
 <p class="eyebrow">피카 · 공간 안내 설문</p>
 ${nm?`<p style="margin:10px 0 0;font-size:17px;font-weight:700">${esc(nm)}</p>`:''}<h1 class="display" style="font-size:32px">처음 오는 사람에게<br>우리 공간을 소개해 주세요</h1>
 <p class="lead" style="color:var(--ink);font-size:15.5px">피카는 부산·경남의 작은 공연과 전시를 지역과 날짜별로 모아 보여 주는 곳이에요. 처음 가는 사람이 «거기 어떻게 들어가지?» 하고 망설이지 않도록 공간마다 이용 안내를 싣고 있어요.</p>
 <ul class="bullets"><li>1부 이용 안내 — 5~8분${sm?'. 피카가 미리 찾은 답은 «맞아요»만 눌러 주세요':''}</li><li>2부 공간 이야기·숫자·사진 — 모두 선택, 1부 뒤 바로 이어져요</li><li>공간 이름이 나오는 글은 싣기 전에 보여 드려요</li></ul>
 <div class="grid"><button class="btn primary" data-go="form1">시작하기</button></div></div>`}
function vRow(p){const c=st.cards[p.key];const ui=S.confirm_ui;const per=p.f.kind==='예매처'&&ui.per_show_keys.includes(p.key);
 const stTxt=c?({corrected:'고칠게요',unknown:'모르겠어요',varies:'공연마다 달라요'})[c.status]:'';
 let fix='';if(c){const qs=c.status==='corrected'?(p.items.length?p.items.map(id=>ITEMS[id]).filter(shown).map(it=>vQ(it)).join(''):`<div id="q-fix-${p.key}"><input class="field" data-fix="${p.key}" value="${esc(c.value||'')}" placeholder="바른 값을 적어 주세요"></div>`):'';
  fix=`<div class="fix"><div class="cbtns" style="margin-top:0"><button type="button" class="cb ${c.status==='corrected'?'on':''}" data-card="${p.key}" data-st="corrected">바르게 적기</button><button type="button" class="cb ${c.status==='unknown'?'on':''}" data-card="${p.key}" data-st="unknown">이 줄은 모르겠어요</button>${per?`<button type="button" class="cb ${c.status==='varies'?'on':''}" data-card="${p.key}" data-st="varies">공연마다 달라요</button>`:''}<button type="button" class="cb" data-card="${p.key}" data-st="">취소</button></div>${qs?`<div style="margin-top:14px;display:flex;flex-direction:column;gap:20px">${qs}</div>`:''}</div>`}
 return `<div class="row ${c?'open':''}" id="q-card-${p.key}"><div class="rl">${esc(p.label)}</div><div class="rv">${esc(p.f.value)}${per?' *':''}${stTxt?` <span class="tag">${stTxt}</span>`:''}</div><button type="button" class="rfix" data-row="${p.key}">${c?'접기':'고치기'}</button>${fix}</div>`}
function vSummary(cards,part){const ui=S.confirm_ui;const by={};cards.forEach(p=>by[p.key]=p);let html='',anyPer=false;
 const groups=part===1?ui.groups:[{label:'',keys:ui.part2_keys}];
 groups.forEach(g=>{const rows=g.keys.filter(k=>by[k]).map(k=>by[k]);if(!rows.length)return;rows.forEach(p=>{if(p.f.kind==='예매처'&&ui.per_show_keys.includes(p.key))anyPer=true});
  const srcs=[...new Set(rows.map(p=>kindWord(p.f.kind)))].join(', ');
  html+=`<div class="grp">${g.label?`<div class="gl">${esc(g.label)}</div>`:''}${rows.map(vRow).join('')}<div class="gs">출처: ${esc(srcs)}</div></div>`});
 if(anyPer)html+=`<p class="gs" style="margin-top:4px">${esc(ui.per_show_note)}</p>`;
 if(part===1){const bad=st.errs['card-summary'];html+=`<div id="q-card-summary" class="${bad?'bad':''}"><button type="button" class="btn ${st.allOk?'primary':'secondary'} okall" data-allok>${st.allOk?'✓ ':''}${esc(ui.confirm_all)}</button>${bad?`<p class="errtext">${bad}</p>`:''}</div>`}
 return html}
function vQ(it){const v=st.ans[it.id],err=st.errs[it.id];const star=it.required?' *':'';const cls=err?'bad':'';const e=err?`<p class="errtext">${err}</p>`:'';
 if(it.kind==='photo'){const slots=(TYPES.find(t=>t.id===curType())||{}).photo_slots||[];const n=it.max_count||10;let cells='';
  for(let i=0;i<n;i++){const ph=st.photos[i];const name=slots[i]||'';if(ph)cells+=`<div class="slot"><img src="${ph}"><button type="button" class="x" data-rm="${i}">×</button>${name?`<span class="nm">${esc(name)}</span>`:''}</div>`;
   else if(i===st.photos.length)cells+=`<label class="slot"><b>＋</b>${esc(name||'사진 더')}<input type="file" accept="image/*" multiple hidden data-photo></label>`;
   else if(i<3)cells+=`<div class="slot" style="opacity:.55"><b>＋</b>${esc(name)}</div>`}
  return `<div id="q-${it.id}"><p class="q">${esc(it.q)}</p><p class="hint">${st.photos.length}/${n}장 · 앞 세 칸은 ${esc(slots.join('·'))} 사진이면 좋아요</p><div class="photos">${cells}</div></div>`}
 if(it.kind==='check')return `<div id="q-${it.id}" class="${cls}"><label class="check"><input type="checkbox" data-id="${it.id}" ${v===true?'checked':''}><span>${esc(it.q)}${star}</span></label>${e}</div>`;
 if(it.kind==='single'||it.kind==='multi'){const multi=it.kind==='multi',arr=Array.isArray(v)?v:[],full=multi&&it.max_pick&&arr.length>=it.max_pick;
  return `<div id="q-${it.id}" class="${cls}"><p class="q">${esc(it.q)}${star}</p>${multi?`<p class="hint">${it.max_pick?it.max_pick+'개까지 골라 주세요':'여러 개 고를 수 있어요'}</p>`:''}
  <div class="opts">${it.options.map(o=>{const on=multi?arr.includes(o):v===o,dis=multi&&!on&&full;return `<label class="opt ${on?'on':''} ${dis?'dis':''}"><input type="${multi?'checkbox':'radio'}" name="${it.id}" data-id="${it.id}" data-opt="${esc(o)}" ${on?'checked':''} ${dis?'disabled':''}><span>${esc(o)}</span></label>`}).join('')}</div>
  ${!multi&&!it.required&&v?`<button type="button" class="clear" data-clear="${it.id}">고른 것 지우기</button>`:''}${e}</div>`}
 const s=v==null?'':String(v),long=it.kind==='text'&&(it.max_len||0)>100;const ph=it.example?'예: '+it.example:it.kind==='url'?'https://':it.kind==='number'?(it.approx?'대략 숫자만':'숫자만'):'';
 const unit=it.unit?` <span style="font-size:15px;color:var(--soft)">${esc(it.unit)}</span>`:'';
 const inp=long?`<textarea class="field" rows="4" data-id="${it.id}" maxlength="${it.max_len}" placeholder="${esc(ph)}">${esc(s)}</textarea>`:`<input class="field ${it.kind==='number'?'num':''}" data-id="${it.id}" value="${esc(s)}" placeholder="${esc(ph)}" ${it.kind==='number'?'inputmode="numeric"':''} ${it.max_len?`maxlength="${it.max_len}"`:''}>`;
 return `<div id="q-${it.id}" class="${cls}"><label class="q">${esc(it.q)}${star}</label><div style="display:flex;align-items:center;gap:8px">${inp}${unit}</div>${it.kind==='text'&&it.max_len?`<p class="count">${s.length}/${it.max_len}</p>`:''}${e}</div>`}
function vForm(part){const sm=sample(),cards=prefillCards(part),cov=coveredIds(part);let html='';
 if(part===1&&cards.length)html+=`<fieldset class="card" style="gap:18px"><legend>${esc(S.confirm_ui.title)}<span>${esc(S.confirm_ui.intro)}</span></legend>${vSummary(cards,1)}</fieldset>`;
 if(part===1&&!sm)html+=`<fieldset class="card"><legend>어느 공간인가요</legend>${['공간 이름 *','주소 *','인스타그램'].map((l,i)=>`<div><label class="q">${l}</label><input class="field" placeholder="${['','예: 부산 수영구 광남로 102','@계정'][i]}"></div>`).join('')}</fieldset>`;
 sections(part).forEach(sec=>{const its=sec.items.filter(it=>shown(it)&&!cov.has(it.id));const inl=part===2?cards.filter(p=>p.items.some(id=>sec.items.some(i=>i.id===id))):[];
  if(!its.length&&!inl.length)return;let title=sec.label,intro=sec.intro||'';
  if(part===1&&sec.id==='common'&&sm){title='피카가 못 찾은 것';intro='* 표시만 꼭 답해 주세요. 나머지는 아는 것만 답하시면 돼요.'}
  html+=`<fieldset class="card"><legend>${esc(title)}${intro?`<span>${esc(intro)}</span>`:''}</legend>${inl.length?vSummary(inl,2):''}${its.map(vQ).join('')}</fieldset>`});
 const ne=Object.keys(st.errs).length;
 return `<div style="padding-top:20px"><button class="back" data-go="landing">← 설문 안내</button><p class="eyebrow">${sm?esc(sm.name)+' · ':''}공간 안내 설문</p>
 <h1 class="display">${part===1?'1부 이용 안내':'2부 공간 이야기·숫자·사진'}</h1><p class="lead">${part===1?'* 표시만 꼭 답해 주세요. 나머지는 아는 것만 답하시면 돼요.':'모두 선택이에요. 아는 것만 답해 주세요.'}</p>
 ${st.notice?`<p class="note">${st.notice}</p>`:''}<form onsubmit="return false">${html}
 ${ne?`<div class="alert">답하지 않은 필수 문항 ${ne}개가 있어요. 표시된 칸을 확인해 주세요.</div>`:''}
 <button type="button" class="btn primary" data-submit="${part}">${part===1?'1부 보내고 2부로':'2부 보내기'}</button>
 ${part===2?'<button type="button" class="btn secondary" data-go="done">2부는 건너뛰고 끝내기</button>':''}</form></div>`}
function vDone(){const sm=sample();const link='https://picka.news/venue-survey/'+(sm?'공간별-링크':'');return `<div style="padding-top:28px">
 <h1 class="display" style="font-size:28px">답해 주셔서 고맙습니다</h1>
 <p class="lead" style="color:var(--ink);font-size:15.5px">피카가 확인한 뒤 공간 페이지에 실어요. 공간 이름이 나오는 글은 싣기 전에 보여 드릴게요. 바뀐 것이 생기면 같은 링크로 언제든 고쳐 주세요.</p>
 <div class="card linkbox"><b>이 설문 링크</b><div class="url">${esc(link)}</div><div class="grid" style="margin-top:12px"><button class="btn secondary" data-copy="${esc(link)}" style="min-height:44px">링크 복사해서 나누기</button></div><p style="margin:6px 0 0;color:var(--soft)">함께 일하는 분이나 이웃 공간에도 보내 주세요.</p></div>
 <div class="card linkbox"><b>피카 파트너십도 맺어 주세요</b><p style="margin:6px 0 0;color:var(--soft)">공연·전시 소식을 피카가 바로 받아 소개하고, 인스타그램 카드로도 알려 드려요.</p><div class="grid" style="margin-top:12px"><a class="btn primary" href="https://picka.news/partners" target="_blank">파트너십 맺기</a></div></div>
 <div class="grid"><a class="btn secondary" href="https://picka.news" target="_blank">피카 둘러보기</a></div></div>`}
function check(part){const e={};const cards=prefillCards(part),cov=coveredIds(part);
 if(part===1&&cards.length&&!st.allOk)e['card-summary']='고칠 줄을 고친 뒤 «위 내용이 맞아요»를 눌러 주세요.';
 sections(part).forEach(s=>s.items.forEach(it=>{if(!it.required||!shown(it))return;
  if(cov.has(it.id)){const p=cards.find(p=>p.items.includes(it.id));if(!st.cards[p.key]||st.cards[p.key].status!=='corrected')return}
  const v=st.ans[it.id];if(v==null||v===''||v===false||(Array.isArray(v)&&!v.length))e[it.id]=it.kind==='check'?'동의해 주셔야 보낼 수 있어요.':'답해 주세요.'}));
 return e}
function go(v){st.view=v;st.errs={};window.scrollTo(0,0);render()}
function bind(){const A=document.body;
 A.querySelectorAll('[data-type]').forEach(b=>b.onclick=()=>{st.type=b.dataset.type;reset();go(st.view==='form2'?'form2':'form1')});
 A.querySelectorAll('[data-pf]').forEach(b=>b.onclick=()=>{st.withPrefill=b.dataset.pf==='1';reset();go(st.view==='form2'?'form2':'form1')});
 A.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{st.notice='';go(b.dataset.view)});
 A.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{st.notice='';go(b.dataset.go)});
 A.querySelectorAll('[data-card]').forEach(b=>b.onclick=()=>{const k=b.dataset.card;if(!b.dataset.st)delete st.cards[k];else st.cards[k]={...(st.cards[k]||{}),status:b.dataset.st};render()});
 A.querySelectorAll('[data-row]').forEach(b=>b.onclick=()=>{const k=b.dataset.row;if(st.cards[k])delete st.cards[k];else st.cards[k]={status:'corrected'};render()});
 A.querySelectorAll('[data-allok]').forEach(b=>b.onclick=()=>{st.allOk=!st.allOk;delete st.errs['card-summary'];render()});
 A.querySelectorAll('[data-fix]').forEach(i=>i.oninput=()=>{st.cards[i.dataset.fix].value=i.value});
 A.querySelectorAll('input[data-opt]').forEach(i=>i.onchange=()=>{const it=ITEMS[i.dataset.id],o=i.dataset.opt;
  if(it.kind==='multi'){const a=Array.isArray(st.ans[it.id])?st.ans[it.id]:[];st.ans[it.id]=a.includes(o)?a.filter(x=>x!==o):[...a,o]}else st.ans[it.id]=o;
  if(it.id==='c_type'){const t=curType();if(t){st.type=t}}delete st.errs[it.id];render()});
 A.querySelectorAll('input[type=checkbox][data-id]:not([data-opt])').forEach(i=>i.onchange=()=>{st.ans[i.dataset.id]=i.checked;delete st.errs[i.dataset.id];render()});
 A.querySelectorAll('input.field[data-id],textarea.field[data-id]').forEach(i=>i.oninput=()=>{const it=ITEMS[i.dataset.id];let v=i.value;if(it.kind==='number'){v=v.replace(/[^0-9]/g,'');i.value=v}st.ans[it.id]=v;
  const c=i.closest('div[id^=q-]').querySelector('.count');if(c)c.textContent=v.length+'/'+it.max_len});
 A.querySelectorAll('[data-clear]').forEach(b=>b.onclick=()=>{st.ans[b.dataset.clear]='';render()});
 A.querySelectorAll('[data-photo]').forEach(f=>f.onchange=()=>{[...f.files].forEach(x=>{if(st.photos.length<10)st.photos.push(URL.createObjectURL(x))});render()});
 A.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{st.photos.splice(+b.dataset.rm,1);render()});
 A.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy)}catch(e){}b.textContent='복사했어요'});
 A.querySelectorAll('[data-submit]').forEach(b=>b.onclick=()=>{const part=+b.dataset.submit;st.errs=check(part);
  if(Object.keys(st.errs).length){render();const k=Object.keys(st.errs)[0];const el=document.getElementById('q-'+k);if(el)el.scrollIntoView({block:'center'});return}
  if(part===1){st.notice='1부를 받았어요. 고맙습니다. 이어서 2부(모두 선택)도 답해 주시면 처음 가는 사람을 위한 콘텐츠에 쓸 수 있어요.';st.view='form2';st.errs={};window.scrollTo(0,0);render()}else{st.notice='';go('done')}});
}
reset();render();
</script></body></html>"""

out = P("docs/partner/venue_survey_v2_mock.html")
open(out, "w", encoding="utf-8").write(HTML.replace("__DATA__", data))
print("ok", out, {k: v["name"] for k, v in samples.items()})
