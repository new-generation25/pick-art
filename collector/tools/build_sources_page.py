"""피카 등록단체 DB(출처 전체) 페이지를 지금 DB 로 다시 만든다 (운영자 2026-11-29 «아티로 하는게 번거로우면 html로 만들어»).

출처(whitelist) 표·지역×분야·날짜별 등록 그래프를 한 HTML 파일로 만든다. 정기 수집(main.py)이 끝날 때마다 다시 만들어
관리자 «출처» 화면과 같은 숫자를 보인다. 날짜는 한국 시간으로 센다.
출력: docs/plan/sources_db.html (자체 완결 HTML, 그림·외부 파일 없음) · docs/plan/sources_by_date.json
사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/build_sources_page.py
처음 버전은 11/27 세션 scratchpad 의 build_integrated.py(그때 결과 docs/plan/smallgroups_2026-11-25.html, 646곳에서 멈춤).
"""
import sys, re, json, html, collections, os
S = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data')
os.chdir('F:/projects/pick-art/collector'); sys.path.insert(0, '.')
from dotenv import load_dotenv; load_dotenv('.env.local')
from database import Database
from source_loader import load_all
s = Database().supabase
w = s.table('whitelist').select('type,value,name,role,field,score_detail,created_at,consent').range(0,1999).execute().data
gu = json.load(open(S + '/busan_gu.json', encoding='utf-8'))
defs = load_all()
REG = {a['handle'].lower(): a.get('region') or '' for a in json.load(open('instagram_accounts.json', encoding='utf-8'))['accounts']}
e = html.escape
norm = {'센텀': '부산', '해운대': '부산', '마산': '창원', '경남': '경남(시군 미상)'}
RL = {'group': '단체', 'artist': '작가', 'official': '기관', 'informant': '제보'}
TY = {'instagram': '인스타', 'webpage': '누리집', 'naver_blog': '블로그'}
EXSUB = ['회화·드로잉', '사진', '조각·설치', '미디어', '공예', '디자인·건축', '서예', '역사·박물관', '여러 갈래(미술관·갤러리)', '기타', '검토 필요']
FIELDS = ['연극', '뮤지컬', '음악', '무용', '전통'] + EXSUB + ['축제', '문학', '영화', '복합']
# 앱 행사 분류(공연·전시·축제·행사·체험, docs/plan/genre_taxonomy_2026-11-26.md)에 맞춘 대분류
BIG = {'연극': '공연', '뮤지컬': '공연', '음악': '공연', '무용': '공연', '전통': '공연', '축제': '축제', '문학': '행사', '영화': '행사', **{k: '전시' for k in EXSUB}}
def GL(f):
    b, l = BIG.get(f, ''), FLABEL.get(f, f)
    return l if b in ('', l) else b + ' · ' + l
FLABEL = {'여러 갈래(미술관·갤러리)': '여러 갈래', '검토 필요': '갈래 검토', '전통': '국악·전통', '문학': '문학(북토크)', '영화': '상영회'}

def def_for(url):
    return next((d for d in defs if any(m in url for m in d['match'])), None)

rows = []
for x in w:
    url = x['value']; d = x.get('score_detail') or ''
    small = x['role'] in ('group', 'artist')
    m = re.search(r'지역:(.+?)(?:\s*·|$)', d); reg = ''; gu_direct = None
    if m:
        rv = m.group(1).strip()
        mb = re.match(r'부산\s*(\S+[구군])', rv); mg = re.match(r'경남\s*(\S+?)(?:시|군)\b', rv + ' ')
        if rv.startswith('부산'):
            reg = '부산'; gu_direct = mb.group(1) if mb else None
        elif mg: reg = mg.group(1)
        elif rv.startswith('경남'):
            ps = rv.split()
            reg = re.sub(r'(시|군)$', '', ps[1]) if len(ps) > 1 and re.fullmatch(r'[가-힣]{2,4}', ps[1]) else '경남(시군 미상)'
        else:
            t = rv.split()[0]; reg = norm.get(t, t)
    new_basis = re.sub(r'^2026-11-2\d Claude 판단(\([^)]*\))?\s*[:]?\s*', '', d)
    new_basis = re.sub(r'분야:\S+\s*지역:.+?(?:\s*·|$)\s*', '', new_basis).strip(' ·')
    if x['type'] == 'webpage':
        df = def_for(url); reg = (df['region'] if df else '') or reg
        role = RL.get(x['role'], '기관'); field = x['field'] or '복합'
        basis = df['name'] if df else (new_basis or '일반 수집')
        if df and df.get('_comment'): basis += ' · ' + df['_comment'][:90]
        disp = re.sub(r'^https?://', '', url)[:46]; link = url
    elif x['type'] == 'naver_blog':
        role = RL.get(x['role'], '기관'); field = x['field'] or '복합'; basis = new_basis or '지자체 블로그'
        disp = re.sub(r'^https?://', '', url); link = url; reg = reg or ('김해' if 'gimhae' in url else '')
    else:
        h = url.rstrip('/').split('/')[-1]; link = f'https://www.instagram.com/{h}/'; disp = '@' + h
        role = RL.get(x['role'], x['role'] or '-'); field = x['field'] or ''
        if not reg: reg = norm.get(REG.get(h.lower(), ''), REG.get(h.lower(), ''))
        if not reg:
            txt = (x['name'] or '') + ' ' + d
            for c in ['부산','창원','마산','진해','김해','장유','진주','양산','거제','통영','사천','밀양','거창','함안','창녕','고성','하동','합천','남해','함양','산청','의령']:
                if c in txt: reg = {'마산':'창원','진해':'창원','장유':'김해'}.get(c, c); break
            if not reg and ('경상남도' in txt or '경남' in txt): reg = '경남(시군 미상)'
        basis = re.sub(r'^2026-11-2\d Claude 판단(\([^)]*\))?\s*[:]?\s*', '', d)
        basis = re.sub(r'분야:\S+\s*지역:\S+\s*·?\s*', '', basis).strip(' ·')
        if not basis and small: basis = '기존 목록 계정(판단 근거 미기록)'
    if reg == '부산':
        g = (gu.get(url) or [None])[0] or gu_direct
        reg = f'부산 {g}' if g else '부산(구 미상)'
    msub = next((k for k in EXSUB if '전시세부:' + k + '(' in d), None)
    if field in ('전시', '공예') and msub: field = msub  # 전시 세부 갈래(11/26 결정)
    basis = re.sub(r'\s*·?\s*전시세부:.*$', '', basis).strip(' ·')
    if field in EXSUB and msub:
        why = d.split('전시세부:' + msub + '(', 1)[1].rstrip()[:-1]
        basis = (f'[전시 세부: {field} — {why}] ' + basis).strip()
    rows.append({'disp': disp, 'link': link, 'n': x['name'] or disp, 'ty': TY.get(x['type'], x['type']), 'role': role,
                 'f': field, 'r': reg or '지역 미상', 'b': basis[:160], 'sc': 'small' if small else 'other'})
rows.append({'disp': 'kopis.or.kr API', 'link': 'https://www.kopis.or.kr/', 'n': 'KOPIS 공연예술통합전산망', 'ty': 'API', 'role': '기관',
             'f': '복합', 'r': '부산·경남 전체', 'b': '부산·경남 공연 전체를 정기 수집', 'sc': 'other'})

small = [r for r in rows if r['sc'] == 'small']
def big(r):
    rr = r['r']
    if rr.startswith('부산'): return '부산'
    for k in ['창원', '김해', '진주']:
        if rr.startswith(k): return k
    if rr in ('지역 미상', '부산·경남 전체'): return '미상'
    return '그 밖 경남'
COLS = ['부산', '창원', '김해', '진주', '그 밖 경남', '미상']
def xtab(keyfn, keys):
    T = collections.defaultdict(collections.Counter)
    for r in rows: T[keyfn(r)][big(r)] += 1
    tot = collections.Counter(big(r) for r in rows)
    out = ''.join('<tr><th>' + k + '</th>' + ''.join(f'<td class="n">{T[k].get(c, 0) or ""}</td>' for c in COLS) + f'<td class="n"><b>{sum(T[k].values())}</b></td></tr>' for k in keys if T.get(k))
    out += '<tr class="sum"><th>합계</th>' + ''.join(f'<td class="n">{tot.get(c, 0)}</td>' for c in COLS) + f'<td class="n">{len(rows)}</td></tr>'
    return out
rrows = xtab(lambda r: r['role'], ['단체', '작가', '기관', '제보'])
# 지역(행, 부산은 구·군까지) × 분야(열) 한 표
FCOLS = [f for f in FIELDS if any((r['f'] or '') == f for r in rows)] + ['분야 미기록']
GN = ['창원','김해','진주','양산','거제','통영','사천','밀양','거창','함안','창녕','고성','하동','합천','남해','함양','산청','의령','경남(시군 미상)']
_spans = []
for f in FCOLS:
    g = BIG.get(f, '')
    if _spans and _spans[-1][0] == g: _spans[-1][1] += 1
    else: _spans.append([g, 1])
ghead = '<tr class="gh"><th></th>' + ''.join(f'<th colspan="{n}" class="gc">{g}</th>' for g, n in _spans) + '<th></th></tr>'
RT = collections.defaultdict(collections.Counter)
for r in rows: RT[r['r']][r['f'] or '분야 미기록'] += 1
def rline(label, c, cls=''):
    return f'<tr{cls}><th>{label}</th>' + ''.join(f'<td class="n">{c.get(f, 0) or ""}</td>' for f in FCOLS) + f'<td class="n"><b>{sum(c.values())}</b></td></tr>'
bus_keys = sorted([k for k in RT if k.startswith('부산 ')], key=lambda k: -sum(RT[k].values())) + [k for k in RT if k == '부산(구 미상)']
bsum = collections.Counter(); [bsum.update(RT[k]) for k in bus_keys]
xrows = rline('부산 소계', bsum, ' class="sub"') + ''.join(rline('　' + k.replace('부산 ', ''), RT[k]) for k in bus_keys)
gsum = collections.Counter(); gkeys = [k for k in GN if k in RT] + sorted(k for k in RT if not k.startswith('부산') and k not in GN and k != '부산·경남 전체')
[gsum.update(RT[k]) for k in gkeys]
xrows += rline('경남 소계', gsum, ' class="sub"') + ''.join(rline('　' + k, RT[k]) for k in gkeys)
if RT.get('부산·경남 전체'): xrows += rline('부산·경남 전체(KOPIS)', RT['부산·경남 전체'])
allc = collections.Counter(); [allc.update(v) for v in RT.values()]
xrows += rline('합계', allc, ' class="sum"')
other_gn = collections.Counter(r['r'] for r in rows if big(r) == '그 밖 경남')
gu_all = collections.Counter(r['r'].replace('부산 ', '') for r in rows if r['r'].startswith('부산'))
gu_small = collections.Counter(r['r'].replace('부산 ', '') for r in small if r['r'].startswith('부산'))
gu_order = sorted(gu_all, key=lambda k: (k == '부산(구 미상)', -gu_all[k], -gu_small.get(k, 0)))
grows = ''.join(f'<tr><th>{k}</th><td class="n"><b>{gu_all[k]}</b></td><td class="n">{gu_small.get(k, 0) or ""}</td></tr>' for k in gu_order)
grows += f'<tr class="sum"><th>합계</th><td class="n">{sum(gu_all.values())}</td><td class="n">{sum(gu_small.values())}</td></tr>'
tc = collections.Counter(r['ty'] for r in rows); rc = collections.Counter(r['role'] for r in rows)

ORDER = [GL(f) for f in FIELDS] + ['미분류']
def gkey(r):
    if r['sc'] == 'small': return GL(r['f']) if r['f'] else '미분류'
    return {'기관': '기관 · ' + r['ty'], '제보': '제보 계정'}.get(r['role'], '기타')
for r in rows: r['g'] = gkey(r)
GORD = ORDER + ['기관 · 인스타', '기관 · 누리집', '기관 · 블로그', '기관 · API', '제보 계정', '기타']
rows.sort(key=lambda r: (GORD.index(r['g']) if r['g'] in GORD else 99, r['r'], r['n']))
cnt = collections.Counter(r['g'] for r in rows)
tr = []; cur = None
for r in rows:
    if r['g'] != cur:
        cur = r['g']; tr.append(f'<tr class="grp" data-grp="{e(cur)}"><th colspan="5">{e(cur)} <span>{cnt[cur]}곳</span></th></tr>')
    tr.append(f'<tr class="it" data-g="{e(r["g"])}" data-sc="{r["sc"]}" data-s="{e((r["n"]+" "+r["disp"]+" "+r["r"]+" "+r["b"]+" "+r["role"]+" "+r["ty"]+" "+r["f"]).lower())}">'
              f'<td><a href="{e(r["link"])}">{e(r["disp"])}</a><div class="nm">{e(r["n"])}</div></td><td>{r["ty"]}</td><td>{e(r["r"])}</td><td>{r["role"]}</td><td>{e(r["b"])}</td></tr>')
ns = len(small)

# ---- 그래프 탭 (2026-11-27 운영자 요청: 날짜별 등록 수 + 현재 DB 그래프) ----
import datetime
def kst_day(ts):
    t = datetime.datetime.fromisoformat(ts.replace('Z', '+00:00')) + datetime.timedelta(hours=9)
    return t.date()
daily = collections.Counter(); daily_role = collections.defaultdict(collections.Counter)
for x in w:
    dd = kst_day(x['created_at']); daily[dd] += 1; daily_role[dd][RL.get(x['role'], '기타')] += 1
d0, d1 = min(daily), max(max(daily), (datetime.datetime.utcnow() + datetime.timedelta(hours=9)).date())
days = [d0 + datetime.timedelta(n) for n in range((d1 - d0).days + 1)]
cum = []; run = 0
for dd in days:
    run += daily.get(dd, 0); cum.append(run)
series = [{'date': dd.isoformat(), 'added': daily.get(dd, 0), 'total': cum[i],
           'by_role': dict(daily_role.get(dd, {}))} for i, dd in enumerate(days)]
DATA_PATH = 'F:/projects/pick-art/docs/plan/sources_by_date.json'
json.dump({'_note': '피카 출처 DB(whitelist) 날짜별 등록 수. 한국 시각 등록일(created_at) 기준, 지금 DB에 남아 있는 출처만 센다(지운 출처는 빠짐). KOPIS API 1곳은 whitelist 밖이라 뺀다. build_integrated.py 가 다시 만들 때마다 덮어쓴다.',
           'generated_at': (datetime.datetime.utcnow() + datetime.timedelta(hours=9)).strftime('%Y-%m-%dT%H:%M+09:00'), 'series': series},
          open(DATA_PATH, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

def nf(v): return f'{v:,}'

def hbar(items, unit='곳', w_=640):
    """가로 막대(한 계열). items=[(label, value)]"""
    lw, bh, gap = (150 if w_ > 500 else 118), 18, 10
    mx = max(v for _, v in items) or 1
    plot = w_ - lw - 60
    h = len(items) * (bh + gap) + 6
    out = [f'<svg viewBox="0 0 {w_} {h}" width="100%" role="img" aria-label="가로 막대 그래프" class="ch">']
    for i, (lab, v) in enumerate(items):
        y = i * (bh + gap) + 3; bw = max(2, plot * v / mx); r = min(4, bw / 2)
        out.append(f'<text x="{lw-8}" y="{y+bh/2}" class="tl" text-anchor="end" dominant-baseline="central">{e(lab)}</text>')
        out.append(f'<path d="M{lw},{y} h{bw-r:.1f} a{r},{r} 0 0 1 {r},{r} v{bh-2*r} a{r},{r} 0 0 1 -{r},{r} h-{bw-r:.1f} z" class="bar"/>')
        out.append(f'<text x="{lw+bw+6:.1f}" y="{y+bh/2}" class="tv" dominant-baseline="central">{nf(v)}</text>')
        out.append(f'<rect x="0" y="{y-gap/2}" width="{w_}" height="{bh+gap}" class="hit" data-tip="{e(lab)}: {nf(v)}{unit}"/>')
    out.append(f'<line x1="{lw}" y1="0" x2="{lw}" y2="{h}" class="ax"/></svg>')
    return ''.join(out)

def ticks(mx):
    for step in (1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000):
        if mx / step <= 5:
            return [i * step for i in range(int(mx // step) + 2)]
    return [0, mx]

def timechart(kind, vals, w_=900, h_=240):
    """kind='col' 하루 추가(세로 막대) / 'line' 누적(선). 가로축=날짜, 세로축 하나."""
    L, R, T, B = 44, 16, 14, 30
    pw, ph = w_ - L - R, h_ - T - B
    mx = max(vals) or 1; tk = ticks(mx); top = max(tk[-1], mx)
    n = len(vals); slot = pw / n
    X = lambda i: L + slot * (i + .5)
    Y = lambda v: T + ph - ph * v / top
    o = [f'<svg viewBox="0 0 {w_} {h_}" width="100%" role="img" aria-label="날짜별 그래프" class="ch">']
    for t in tk:
        o.append(f'<line x1="{L}" x2="{w_-R}" y1="{Y(t):.1f}" y2="{Y(t):.1f}" class="gr"/><text x="{L-6}" y="{Y(t):.1f}" class="tk" text-anchor="end" dominant-baseline="central">{nf(t)}</text>')
    for i, dd in enumerate(days):
        if i == 0 or i == n - 1 or dd.day in (10, 20) or (dd.day == 1 and i > 2):
            o.append(f'<text x="{X(i):.1f}" y="{h_-10}" class="tk" text-anchor="middle">{dd.month}/{dd.day}</text>')
    if kind == 'col':
        bw = min(24, slot - 2)
        for i, v in enumerate(vals):
            if v:
                x = X(i) - bw / 2; y = Y(v); hh = T + ph - y; r = min(4, bw / 2, hh / 2)
                o.append(f'<path d="M{x:.1f},{T+ph} v-{hh-r:.1f} a{r},{r} 0 0 1 {r},-{r} h{bw-2*r:.1f} a{r},{r} 0 0 1 {r},{r} v{hh-r:.1f} z" class="bar"/>')
                if v >= mx * .08:
                    o.append(f'<text x="{X(i):.1f}" y="{y-5:.1f}" class="tv" text-anchor="middle">{nf(v)}</text>')
    else:
        pts = ' '.join(f'{X(i):.1f},{Y(v):.1f}' for i, v in enumerate(vals))
        o.append(f'<polygon points="{X(0):.1f},{T+ph} {pts} {X(n-1):.1f},{T+ph}" class="area"/>')
        o.append(f'<polyline points="{pts}" class="ln"/>')
        o.append(f'<circle cx="{X(n-1):.1f}" cy="{Y(vals[-1]):.1f}" r="4.5" class="dot"/><text x="{X(n-1)-8:.1f}" y="{Y(vals[-1])-10:.1f}" class="tv" text-anchor="end">{nf(vals[-1])}곳</text>')
    o.append(f'<line x1="{L}" x2="{w_-R}" y1="{T+ph}" y2="{T+ph}" class="ax"/>')
    for i, dd in enumerate(days):
        tip = f'{dd.month}/{dd.day}: 이날 추가 {daily.get(dd, 0)}곳 · 누적 {cum[i]}곳'
        rr = daily_role.get(dd)
        if rr:
            tip += ' (' + ' · '.join(f'{k} {v}' for k, v in rr.most_common()) + ')'
        o.append(f'<rect x="{L+slot*i:.1f}" y="{T}" width="{slot:.1f}" height="{ph}" class="hit" data-tip="{e(tip)}"/>')
    o.append('</svg>')
    return ''.join(o)

def dtable(head, items):
    th = ''.join(f'<th class="n">{h}</th>' if i else f'<th>{h}</th>' for i, h in enumerate(head))
    trs = ''.join('<tr>' + ''.join(f'<td class="n">{c}</td>' if i else f'<td>{c}</td>' for i, c in enumerate(r)) + '</tr>' for r in items)
    return f'<details><summary>표로 보기</summary><div class="tbl"><table><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table></div></details>'

# ---- 그래프 탭 (2026-11-29 운영자 «그래프탭 보기쉽게 정리해»): 9개 막대 → 4묶음 ----
# 1) 최근 3주 누적 선(+추가 수) 2) 비율 막대 3줄(구분·종류·동의) 3) 지역 2개(부산 구·군, 경남 시·군, 소규모를 진하게) 4) 분야 한 개(대분류로 묶음)
WIN = 21
wdays = days[-WIN:]
base = cum[len(days) - len(wdays) - 1] if len(days) > len(wdays) else 0


def trend(w_=940, h_=260):
    L, R, T, B = 48, 60, 26, 32
    pw, ph = w_ - L - R, h_ - T - B
    vals = cum[-len(wdays):]
    lo = (min(vals + [base]) // 100) * 100
    hi = max(vals); tk = [t for t in range(int(lo), int(hi) + 101, 100)]
    top = tk[-1]
    n = len(wdays); slot = pw / max(n - 1, 1)
    X = lambda i: L + slot * i
    Y = lambda v: T + ph - ph * (v - lo) / ((top - lo) or 1)
    o = [f'<svg viewBox="0 0 {w_} {h_}" width="100%" role="img" aria-label="최근 {WIN}일 누적 출처 수와 날마다 추가한 수" class="ch">']
    for t in tk:
        o.append(f'<line x1="{L}" x2="{w_-R}" y1="{Y(t):.1f}" y2="{Y(t):.1f}" class="gr"/><text x="{L-8}" y="{Y(t):.1f}" class="tk" text-anchor="end" dominant-baseline="central">{nf(t)}</text>')
    for i, dd in enumerate(wdays):
        if i == 0 or i == n - 1 or dd.weekday() == 0:
            o.append(f'<text x="{X(i):.1f}" y="{h_-8}" class="tk" text-anchor="middle">{dd.month}/{dd.day}</text>')
    pts = ' '.join(f'{X(i):.1f},{Y(v):.1f}' for i, v in enumerate(vals))
    o.append(f'<polygon points="{X(0):.1f},{T+ph} {pts} {X(n-1):.1f},{T+ph}" class="area"/><polyline points="{pts}" class="ln"/>')
    for i, dd in enumerate(wdays):
        a = daily.get(dd, 0)
        if a:
            o.append(f'<circle cx="{X(i):.1f}" cy="{Y(vals[i]):.1f}" r="4" class="dot"/>')
            o.append(f'<text x="{X(i):.1f}" y="{Y(vals[i])-10:.1f}" class="tv" text-anchor="middle">+{nf(a)}</text>')
    o.append(f'<text x="{X(n-1)+8:.1f}" y="{Y(vals[-1]):.1f}" class="tv" dominant-baseline="central" font-weight="700">{nf(vals[-1])}곳</text>')
    for i, dd in enumerate(wdays):
        tip = f'{dd.month}/{dd.day}: 이날 추가 {daily.get(dd, 0)}곳 · 누적 {vals[i]}곳'
        rr = daily_role.get(dd)
        if rr:
            tip += ' (' + ' · '.join(f'{k} {v}' for k, v in rr.most_common()) + ')'
        o.append(f'<rect x="{X(i)-slot/2:.1f}" y="{T}" width="{slot:.1f}" height="{ph}" class="hit" data-tip="{e(tip)}"/>')
    o.append('</svg>')
    return ''.join(o)


def share(title, items):
    """한 줄 비율 막대 + 아래 범례(이름 수 %)"""
    tot = sum(v for _, v in items) or 1
    segs, leg = [], []
    for i, (lab, v) in enumerate(items):
        op = [1, .7, .45, .25, .15][min(i, 4)]
        segs.append(f'<span class="hit" style="flex:{v};background:var(--accent);opacity:{op}" data-tip="{e(lab)}: {nf(v)}곳 ({v*100/tot:.0f}%)"></span>')
        leg.append(f'<li><i style="background:var(--accent);opacity:{op}"></i>{e(lab)} <b>{nf(v)}</b> <small>{v*100/tot:.0f}%</small></li>')
    return f'<div class="share"><h3>{title} <small>{nf(tot)}곳</small></h3><div class="sbar">{"".join(segs)}</div><ul class="leg">{"".join(leg)}</ul></div>'


def regbars(items, w_=460):
    """지역 막대: 전체 길이 = 출처 수, 진한 부분 = 소규모(단체·작가). items=[(label, total, small)]"""
    lw, bh, gap = 92, 16, 8
    mx = max(t for _, t, _ in items) or 1
    plot = w_ - lw - 74
    h = len(items) * (bh + gap) + 4
    o = [f'<svg viewBox="0 0 {w_} {h}" width="100%" role="img" aria-label="지역별 출처 수와 그중 소규모 수" class="ch">']
    for i, (lab, t, s) in enumerate(items):
        y = i * (bh + gap) + 2; bt = max(2, plot * t / mx); bs = plot * s / mx
        o.append(f'<text x="{lw-8}" y="{y+bh/2}" class="tl" text-anchor="end" dominant-baseline="central">{e(lab)}</text>')
        o.append(f'<rect x="{lw}" y="{y}" width="{bt:.1f}" height="{bh}" rx="3" class="bar" opacity=".3"/>')
        if s:
            o.append(f'<rect x="{lw}" y="{y}" width="{bs:.1f}" height="{bh}" rx="3" class="bar"/>')
        o.append(f'<text x="{lw+bt+6:.1f}" y="{y+bh/2}" class="tv" dominant-baseline="central"><tspan font-weight="700">{t}</tspan><tspan class="tk"> ({s})</tspan></text>')
        o.append(f'<rect x="0" y="{y-gap/2}" width="{w_}" height="{bh+gap}" class="hit" data-tip="{e(lab)}: 출처 {t}곳 · 그중 소규모 {s}곳"/>')
    o.append('</svg>')
    return ''.join(o)


def fieldbars(groups, w_=940):
    """분야: 대분류 머리줄 아래 세부 분야 막대"""
    lw, bh, gap, hh = 130, 15, 7, 26
    mx = max((v for _, its in groups for _, v in its), default=1) or 1
    plot = w_ - lw - 50
    h = sum(hh + len(its) * (bh + gap) for _, its in groups) + 4
    o = [f'<svg viewBox="0 0 {w_} {h}" width="100%" role="img" aria-label="분야별 출처 수(대분류로 묶음)" class="ch">']
    y = 0
    for g, its in groups:
        o.append(f'<text x="0" y="{y+17}" class="tl" font-weight="700">{e(g)} <tspan class="tk">{sum(v for _, v in its)}곳</tspan></text>')
        o.append(f'<line x1="0" x2="{w_}" y1="{y+hh-3}" y2="{y+hh-3}" class="gr"/>')
        y += hh
        for lab, v in its:
            bw = max(2, plot * v / mx)
            o.append(f'<text x="{lw-8}" y="{y+bh/2}" class="tl" text-anchor="end" dominant-baseline="central">{e(lab)}</text>')
            o.append(f'<rect x="{lw}" y="{y}" width="{bw:.1f}" height="{bh}" rx="3" class="bar"/>')
            o.append(f'<text x="{lw+bw+6:.1f}" y="{y+bh/2}" class="tv" dominant-baseline="central">{v}</text>')
            o.append(f'<rect x="0" y="{y-gap/2}" width="{w_}" height="{bh+gap}" class="hit" data-tip="{e(g)} · {e(lab)}: {v}곳"/>')
            y += bh + gap
    o.append('</svg>')
    return ''.join(o)


tbl_days = dtable(['날짜', '이날 추가', '누적'], [(f'{dd.month}/{dd.day}', daily.get(dd, 0), cum[i]) for i, dd in enumerate(days) if daily.get(dd)])
role_items = [(k, rc[k]) for k in ['단체', '작가', '기관', '제보'] if rc.get(k)]
type_items = [(k, tc[k]) for k in ['인스타', '누리집', '블로그', 'API'] if tc.get(k)]
cons = collections.Counter(x.get('consent') or 'none' for x in w)
CL = {'standing': '상시 동의(협약)', 'temporary': '임시 동의(한 건)', 'none': '동의 기록 없음'}
cons_items = [(CL[k], cons[k]) for k in ['standing', 'temporary', 'none'] if cons.get(k)]
# 지역: 부산 구·군 / 경남 시·군 — (이름, 전체, 소규모)
bus_t = collections.Counter(r['r'].replace('부산 ', '') for r in rows if r['r'].startswith('부산') and r['r'] != '부산·경남 전체')
bus_s = collections.Counter(r['r'].replace('부산 ', '') for r in small if r['r'].startswith('부산') and r['r'] != '부산·경남 전체')
bus_items = [(k.replace('부산(구 미상)', '구 미상'), bus_t[k], bus_s.get(k, 0)) for k in sorted(bus_t, key=lambda k: (k == '부산(구 미상)', -bus_t[k]))]
gn_t = collections.Counter(r['r'] for r in rows if not r['r'].startswith('부산') and r['r'] not in ('지역 미상',))
gn_s = collections.Counter(r['r'] for r in small if not r['r'].startswith('부산') and r['r'] not in ('지역 미상',))
gn_items = [(k.replace('경남(시군 미상)', '시군 미상'), gn_t[k], gn_s.get(k, 0)) for k in sorted(gn_t, key=lambda k: (k == '경남(시군 미상)', -gn_t[k]))]
n_unk = sum(1 for r in rows if r['r'] == '지역 미상')
# 분야: 대분류로 묶음(복합·미기록은 아래 한 줄)
fg = collections.defaultdict(collections.Counter)
for r in rows:
    f = r['f']
    if f in FIELDS and f != '복합':
        fg[BIG.get(f, '기타')][FLABEL.get(f, f)] += 1
field_groups = [(g, fg[g].most_common()) for g in ['공연', '전시', '축제', '행사'] if fg.get(g)]
n_mix = sum(1 for r in rows if r['f'] == '복합'); n_nof = sum(1 for r in rows if not r['f'])
bus_tot, gn_tot = sum(bus_t.values()), sum(gn_t.values())
last = days[-1]; peak = max(daily, key=daily.get)
wk = sum(daily.get(dd, 0) for dd in days[-7:])
graph_html = f'''
<section><h2>한눈에</h2>
<div class="kpi"><div class="main"><b>{nf(cum[-1])}</b><span>출처 목록 전체({last.month}/{last.day}, KOPIS 빼고)</span></div>
<div><b>{nf(ns)}</b><span>그중 소규모(단체·작가)</span></div>
<div><b>{nf(wk)}</b><span>최근 7일 추가</span></div>
<div><b>{nf(cons.get('standing', 0) + cons.get('temporary', 0))}</b><span>소개 허락 받은 곳</span></div></div>
</section>
<section><h2>늘어난 추이 <small class="lead">최근 {WIN}일</small></h2>
<div class="chart">{trend()}</div>
<p class="note">선은 그날까지 쌓인 출처 수, 점 위 숫자는 그날 새로 넣은 수입니다. {wdays[0].month}/{wdays[0].day} 전까지 {nf(base)}곳이 있었습니다. 하루 최다는 {peak.month}/{peak.day} {nf(daily[peak])}곳(소규모 단체·작가 조사를 한꺼번에 넣은 날).</p>
{tbl_days}
</section>
<section><h2>어떤 출처인가</h2>
{share('구분', role_items)}
{share('종류', type_items)}
{share('소개 허락(동의)', cons_items)}
</section>
<section><h2>어느 지역인가</h2><p class="lead">막대 전체 = 출처 수, 진한 부분 = 그중 소규모(단체·작가). 괄호 안 숫자가 소규모입니다.</p>
<div class="two2">
<div><h3>부산 구·군 <small>{bus_tot}곳</small></h3><div class="chart">{regbars(bus_items)}</div></div>
<div><h3>경남 시·군 <small>{gn_tot}곳</small></h3><div class="chart">{regbars(gn_items)}</div></div>
</div>
<p class="note">KOPIS(부산·경남 전체) 1곳{f", 지역을 모르는 출처 {n_unk}곳" if n_unk else ""}은 빼고 그렸습니다.</p>
</section>
<section><h2>어떤 분야인가</h2>
<div class="chart">{fieldbars(field_groups)}</div>
<p class="note">여러 분야를 다루는 기관·누리집(복합) {n_mix}곳과 분야를 적지 않은 계정 {n_nof}곳은 뺐습니다.</p>
</section>'''

css = """
/* 한 단 통합 자료: 요약 숫자 → 분야×지역 → 부산 구·군 → 출처 전체 표(전체/소규모 전환·검색) → 기준·방법 → 빈틈 */
:root{--bg:#f4f6f3;--surface:#fff;--fg:#1e2421;--muted:#5d6762;--line:#d8ddd7;--accent:#2f6b4f;--accent-soft:#e3efe8;--warn:#9a4a1c;--sans:"IBM Plex Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#151917;--surface:#1d2320;--fg:#e6ebe7;--muted:#a3ada7;--line:#343c38;--accent:#7cc3a0;--accent-soft:#203229;--warn:#e7a07a;color-scheme:dark}}
:root[data-theme="dark"]{--bg:#151917;--surface:#1d2320;--fg:#e6ebe7;--muted:#a3ada7;--line:#343c38;--accent:#7cc3a0;--accent-soft:#203229;--warn:#e7a07a;color-scheme:dark}
body{background:var(--bg);color:var(--fg);font-family:var(--sans);font-size:15px;line-height:1.6;padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));padding-block:28px 56px}
main{max-width:1000px;margin:0 auto;display:grid;gap:30px;min-width:0}
h1{font-size:26px;margin:0;text-wrap:balance}
h2{font-size:18px;margin:0 0 10px;padding-bottom:6px;border-bottom:2px solid var(--fg);text-wrap:balance}
h3{font-size:15px;margin:16px 0 8px}
p,li{max-width:74ch} p{margin:0} p+p{margin-top:6px}
.lead{color:var(--muted);margin-top:6px}
.kpi{display:flex;flex-wrap:wrap;gap:10px}
.kpi div{background:var(--surface);border:1px solid var(--line);padding:10px 14px;min-width:0}
.kpi b{display:block;font-size:24px;font-variant-numeric:tabular-nums}
.kpi span{font-size:13px;color:var(--muted)}
.kpi .main b{color:var(--accent)}
.two{display:grid;grid-template-columns:3fr 2fr;gap:20px}
@media (max-width:760px){.two{grid-template-columns:1fr}}
.two>div{min-width:0}
ul{margin:0;padding-left:18px;display:grid;gap:5px}
.tbl{overflow-x:auto;border:1px solid var(--line);background:var(--surface)}
table{border-collapse:collapse;width:100%;font-size:14px}
#alltbl{min-width:720px}
td,th{padding:7px 10px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
thead th{font-size:12.5px;color:var(--muted)}
th.n,td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
tr.sum th,tr.sum td{font-weight:700;border-top:2px solid var(--line)}
tr.sub th,tr.sub td{background:var(--accent-soft);font-weight:700}
.xt{min-width:640px}
.xt th:first-child{white-space:nowrap}
.xt tr.gh th{border-bottom:0;padding-bottom:0;font-size:12.5px;color:var(--fg)}
.xt th.gc{text-align:center;border-bottom:2px solid var(--line)}
tr.grp th{background:var(--bg);font-size:14px}
tr.grp th span{color:var(--muted);font-weight:400;margin-left:6px}
.nm{color:var(--muted);font-size:13px}
a{color:var(--accent)} a:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.note{font-size:13px;color:var(--muted);margin-top:8px}
.filter{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 10px}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:6px;overflow:hidden}
.seg button{font:inherit;font-size:14px;padding:7px 12px;border:0;background:var(--surface);color:var(--fg);cursor:pointer}
.seg button+button{border-left:1px solid var(--line)}
.seg button[aria-pressed="true"]{background:var(--accent);color:var(--surface);font-weight:600}
.filter input{flex:1 1 240px;min-width:0;padding:7px 10px;border:1px solid var(--line);background:var(--surface);color:var(--fg);font:inherit;border-radius:6px}
#cnt{color:var(--muted);font-size:13px;font-variant-numeric:tabular-nums}
.tabs{display:flex;border-bottom:2px solid var(--fg)}
.tabs button{font:inherit;font-size:15px;font-weight:600;padding:9px 18px;border:1px solid var(--line);border-bottom:0;background:var(--surface);color:var(--muted);cursor:pointer;margin-right:-1px}
.tabs button[aria-selected="true"]{background:var(--fg);color:var(--bg)}
[role=tabpanel]{display:grid;gap:30px;min-width:0}
[role=tabpanel][hidden]{display:none}
.chart{background:var(--surface);border:1px solid var(--line);padding:12px 12px 6px}
.ch{display:block;overflow:visible}
.ch .bar{fill:var(--accent)} .ch .ln{fill:none;stroke:var(--accent);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.ch .area{fill:var(--accent);opacity:.1} .ch .dot{fill:var(--accent);stroke:var(--surface);stroke-width:2}
.ch .gr{stroke:var(--line);stroke-width:1} .ch .ax{stroke:var(--muted);stroke-width:1}
.ch text{font-family:var(--sans);fill:var(--fg)} .ch .tl{font-size:13px} .ch .tv{font-size:12.5px;font-variant-numeric:tabular-nums} .ch .tk{font-size:11.5px;fill:var(--muted);font-variant-numeric:tabular-nums}
.ch .hit{fill:transparent} .ch .hit:hover{fill:var(--fg);fill-opacity:.05}
.two2{display:grid;grid-template-columns:1fr 1fr;gap:4px 20px} .two2>div{min-width:0} @media (max-width:760px){.two2{grid-template-columns:1fr}}
details{margin-top:8px} summary{cursor:pointer;color:var(--accent);font-size:14px}
#tip{position:fixed;pointer-events:none;background:var(--fg);color:var(--bg);font-size:13px;padding:5px 9px;border-radius:4px;max-width:320px;z-index:9;display:none}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.share{margin-top:14px} .share h3{margin:0 0 6px} .share h3 small,h3 small,h2 small{font-weight:400;color:var(--muted);font-size:13px}
.sbar{display:flex;height:22px;border-radius:5px;overflow:hidden;background:var(--line)} .sbar span{display:block;min-width:2px}
.leg{list-style:none;padding:0;margin:8px 0 0;display:flex;flex-wrap:wrap;gap:6px 18px;font-size:14px} .leg i{display:inline-block;width:11px;height:11px;border-radius:2px;margin-right:6px;vertical-align:-1px} .leg small{color:var(--muted)}
"""
STAMP = (datetime.datetime.utcnow() + datetime.timedelta(hours=9)).strftime('%Y-%m-%d %H:%M')
page = f'''<meta charset="utf-8">
<title>피카 등록단체 DB</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;600;700&display=swap">
<style>{css}</style>
<main>
<header><h1>피카 등록단체 DB</h1><p class="lead">피카가 행사를 수집하는 출처 전체입니다. 부산·경남 소규모 단체·작가 인스타 계정, 기관 계정, 기관 누리집, KOPIS를 한 표로 모았습니다. 「소규모만」을 누르면 단체·작가 계정만 보입니다.</p><p class="lead">피카 DB에서 {STAMP}(한국 시간)에 만든 표입니다. 정기 수집(08:20·15:00)이 끝날 때마다 다시 만듭니다.</p></header>
<div class="tabs" role="tablist"><button role="tab" id="t1" aria-selected="true" aria-controls="p1">목록·표</button><button role="tab" id="t2" aria-selected="false" aria-controls="p2">그래프</button></div>
<div role="tabpanel" id="p1" aria-labelledby="t1">
<section><h2>통계</h2>
<div class="kpi">
<div class="main"><b>{len(rows)}</b><span>등록된 출처 전체</span></div>
<div><b>{rc["단체"]} · {rc["작가"]} · {rc["기관"]} · {rc["제보"]}</b><span>단체 · 작가 · 기관 · 제보 (단체+작가 = 소규모 {ns})</span></div>
<div><b>{tc["인스타"]} · {tc["누리집"]} · {tc["블로그"]} · {tc["API"]}</b><span>인스타 · 누리집 · 블로그 · API</span></div>
<div><b>1,635 · 166 · 746</b><span>KOPIS가 다루는 공연 · 공연장 · 제작 단체 (최근 6개월, 따로 등록하지 않아도 수집)</span></div>
</div>
<h3>지역 × 분야 (출처 {len(rows)}곳)</h3>
<div class="tbl"><table class="xt"><thead>{ghead}<tr><th>지역</th>{"".join(f'<th class="n">{FLABEL.get(c, c)}</th>' for c in FCOLS)}<th class="n">계</th></tr></thead><tbody>{xrows}</tbody></table></div>
<p class="note">부산은 구·군, 경남은 시·군으로 나눴습니다. 부산 구·군은 확인된 활동 장소의 주소로 정했습니다(KOPIS 단체는 최근 공연장 주소, 나머지는 판단 근거의 장소·동네). 분야 열은 앱 행사 분류의 대분류(공연·전시·축제·행사) 아래로 묶었습니다(docs/plan/genre_taxonomy_2026-11-26.md). 기관 누리집·블로그·KOPIS는 분야를 「복합」으로 셌고, 「분야 미기록」은 분야를 적지 않은 인스타 계정(주로 기관·제보)입니다.</p>
</section>

<section id="all"><h2>출처 전체</h2>
<div class="filter">
<div class="seg" role="group" aria-label="보기 범위"><button type="button" id="b-all" aria-pressed="true">전체 {len(rows)}</button><button type="button" id="b-small" aria-pressed="false">소규모만 {ns}</button></div>
<label for="q" class="vh">찾기</label><input id="q" type="search" placeholder="이름·계정·지역·분야·근거로 찾기 (예: 해운대구, 김해, 오페라, 누리집)"><span id="cnt">{len(rows)}곳</span></div>
<div class="tbl"><table id="alltbl"><thead><tr><th>출처</th><th>종류</th><th>지역</th><th>구분</th><th>판단 근거·설명</th></tr></thead><tbody>{"".join(tr)}</tbody></table></div>
<script>
(function(){{const q=document.getElementById('q'),cnt=document.getElementById('cnt'),ba=document.getElementById('b-all'),bs=document.getElementById('b-small');let only=false;
function apply(){{const v=q.value.trim().toLowerCase();let n=0;const seen={{}};
document.querySelectorAll('#alltbl tr.it').forEach(tr=>{{const ok=(!only||tr.dataset.sc==='small')&&(!v||tr.dataset.s.includes(v));tr.hidden=!ok;if(ok){{n++;seen[tr.dataset.g]=1}}}});
document.querySelectorAll('#alltbl tr.grp').forEach(g=>{{g.hidden=!seen[g.dataset.grp]}});cnt.textContent=n+'곳';
ba.setAttribute('aria-pressed',String(!only));bs.setAttribute('aria-pressed',String(only));}}
ba.addEventListener('click',()=>{{only=false;apply()}});bs.addEventListener('click',()=>{{only=true;apply()}});q.addEventListener('input',apply);}})();
</script></section>

<section><h2>넣는 기준</h2><ul>
<li><b>소규모 단체·작가</b>: 부산·경남 활동이 분명하고, 최근 6개월 안에 공연·전시 같은 행사가 있으며, 개인·민간 단체·독립 공간일 것. 공공 기관·학원·판매 위주 업체·관람 후기 개인은 넣지 않습니다.</li>
<li><b>공예</b>: 전시를 여는 공방·공예가만 넣습니다. 수업·체험 판매만 올리는 공방은 넣지 않습니다.</li>
<li><b>분야</b>: 연극·뮤지컬·음악·무용·전통·전시·공예·문학·영화·축제·복합 중 하나(그 계정이 가장 많이 알리는 행사 기준). 표에서는 앱 행사 분류의 대분류로 묶습니다: 공연(연극·뮤지컬·음악·무용·국악·전통) · 전시(회화·드로잉·사진·조각·설치·미디어·공예·디자인·건축·서예·역사·박물관. 갤러리·미술관처럼 여러 갈래를 여는 공간은 「여러 갈래」, 소개글·근거에 매체가 없는 작가는 「갈래 검토」) · 축제 · 행사(문학 북토크·상영회). 출처 분야는 출처 하나의 값이라 행사 하나의 분류와 다를 수 있습니다(문화회관 하나가 공연·전시를 다 냄).</li><li><b>영화</b>: 극장 영화(멀티플렉스·일반 개봉 상영)는 넣지 않고, 독립영화·시민 상영회·영상자료관 상영처럼 소규모 상영회만 넣습니다(11/26 결정).</li>
<li><b>공개</b>: 수집기가 이 계정들의 새 글을 매일 읽어 검토 대기로 쌓고, 소규모 행사는 허락이 있을 때만 피카에 공개합니다.</li>
<li><b>운영자 관련 단체</b>: 같은 기준으로 넣습니다. 극단 해연·말그미극단은 별도 계정이 없고 회현동소극장(@hoehyeon.theater)이 함께 알립니다.</li>
</ul></section>

<section><h2>찾는 방법</h2><ul>
<li><b>KOPIS 공연 기록 → 이름 검색</b>: 최근 6개월 부산·경남 연극·뮤지컬·음악·무용·국악 공연의 제작·기획 단체 이름을 인스타 계정 검색창에 넣어 찾습니다. 공연 기록으로 활동과 지역이 확인된 단체라 가장 확실합니다.</li>
<li><b>「비슷한 계정」 추천</b>: 소규모 단체 프로필의 추천 계정을 열어 판단합니다. 시군마다 출발점을 하나 이상 둡니다.</li>
<li><b>해시태그 게시물</b>: 「지역 × 분야 × 관객」(#김해아동극 #진주전시 #부산도예 등) 게시물을 하나씩 열어 작성 계정을 판단합니다.</li>
<li><b>피카 DB 전시 장소·아트페어 참가 갤러리</b>: 전시가 열린 공간과 아트페어 참가 갤러리 이름으로 계정을 찾습니다.</li>
<li><b>읽는 속도</b>: 게시물은 화면에서 하나씩 열고 화면 사이 3초 이상 둡니다. 빈 응답·오류·경고 창이 나오면 그날 멈춥니다(운영 계정 보호).</li>
<li>자세한 규칙: docs/INSTA_ENGAGE.md 「소규모 단체 계정 찾기」「계정 분야 구분」.</li>
</ul></section>

<section><h2>남은 빈틈</h2><ul>
<li>부산에 몰려 있습니다. 양산·거제·통영과 서부 경남 군 지역(의령·하동·합천·산청·함양·거창 등)은 몇 곳뿐입니다.</li>
<li>전시·공예는 KOPIS 같은 공연 기록이 없어 해시태그로 하나씩 찾아야 해 아직 적습니다.</li>
<li>클래식 앙상블·합창단은 인스타 계정이 없는 곳이 많습니다(누리집·블로그 출처가 필요).</li>
<li>기존 계정 10곳은 분야·지역이 기록돼 있지 않습니다.</li>
</ul></section>
</div>
<div role="tabpanel" id="p2" aria-labelledby="t2" hidden>{graph_html}</div>
<div id="tip"></div>
<script>
(function(){{const t1=document.getElementById('t1'),t2=document.getElementById('t2'),p1=document.getElementById('p1'),p2=document.getElementById('p2');
function sel(n){{t1.setAttribute('aria-selected',String(n===1));t2.setAttribute('aria-selected',String(n===2));p1.hidden=n!==1;p2.hidden=n!==2;try{{history.replaceState(null,'',n===2?'#graph':'#list')}}catch(e){{}}}}
t1.onclick=()=>sel(1);t2.onclick=()=>sel(2);if(location.hash==='#graph')sel(2);
const tip=document.getElementById('tip');
document.addEventListener('mousemove',ev=>{{const h=ev.target.closest&&ev.target.closest('.hit');if(!h){{tip.style.display='none';return}}tip.textContent=h.dataset.tip;tip.style.display='block';tip.style.left=Math.min(ev.clientX+12,innerWidth-tip.offsetWidth-8)+'px';tip.style.top=(ev.clientY+14)+'px';}});}})();
</script>
</main>'''
OUT = 'F:/projects/pick-art/docs/plan/sources_db.html'
open(OUT, 'w', encoding='utf-8').write(page)
print(f'✅ 등록단체 DB 페이지: 출처 {len(rows)}곳(KOPIS 포함) → {OUT}')
print(len(rows), ns)
