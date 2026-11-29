"""출처(whitelist)의 region(부산 또는 경남 시·군)·district(부산 구·군) 칸을 채운다 (운영자 2026-11-29
«소스 db 데이터를 피카앱에서 통합적으로 확인» — 관리자 «출처» 통계·필터가 이 두 칸을 읽는다).

판정 규칙은 tools/build_sources_page.py(등록단체 DB 페이지)와 같다:
  1) 판단 근거(score_detail)의 «지역:…» (부산 ○○구 / 경남 ○○시·군)
  2) 누리집은 수집 정의(sources/*.json)의 region
  3) 인스타는 instagram_accounts.json 지역, 없으면 이름·근거 속 시·군 이름
  4) 부산 구·군은 collector/data/busan_gu.json(주소로 확인한 구·군, 11/26 조사 + 11/29 서브에이전트 확인) → 없으면 근거의 «부산 ○○구»
값이 바뀌는 줄만 고친다. 사람이 관리자 화면에서 고친 값(region_manual=true 가 생기면)은 건드리지 않도록 나중에 넓힐 수 있게 둔다.

사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/fill_source_region.py [--dry-run]
"""
import json
import os
import re
import sys
from collections import Counter

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")

GN = ['창원', '김해', '진주', '양산', '거제', '통영', '사천', '밀양', '거창', '함안', '창녕', '고성', '하동', '합천', '남해', '함양', '산청', '의령']
NORM = {'센텀': '부산', '해운대': '부산', '마산': '창원', '진해': '창원', '장유': '김해'}
GU16 = {'중구', '서구', '동구', '영도구', '부산진구', '동래구', '남구', '북구', '해운대구', '사하구', '금정구', '강서구', '연제구', '수영구', '사상구', '기장군'}


def region_of(x, gu_map, defs, reg_by_handle):
    """whitelist 한 줄 → (region, district). region 은 '부산'·경남 시·군 이름·'경남'(시군 미상)·None"""
    url, d = x['value'], x.get('score_detail') or ''
    reg, gu_direct = '', None
    m = re.search(r'지역:(.+?)(?:\s*·|$)', d)
    if m:
        rv = m.group(1).strip()
        mb = re.match(r'부산\s*(\S+[구군])', rv)
        mg = re.match(r'경남\s*(\S+?)(?:시|군)\b', rv + ' ')
        if rv.startswith('부산'):
            reg, gu_direct = '부산', (mb.group(1) if mb else None)
        elif mg:
            reg = mg.group(1)
        elif rv.startswith('경남'):
            ps = rv.split()
            reg = re.sub(r'(시|군)$', '', ps[1]) if len(ps) > 1 and re.fullmatch(r'[가-힣]{2,4}', ps[1]) else '경남'
        else:
            t = rv.split()[0]
            reg = NORM.get(t, t)
    if x['type'] == 'webpage':
        df = next((s for s in defs if any(k in url for k in s['match'])), None)
        reg = (df['region'] if df else '') or reg
    elif x['type'] == 'naver_blog':
        reg = reg or ('김해' if 'gimhae' in url else '')
    else:
        h = url.rstrip('/').split('/')[-1].lower()
        if not reg:
            r0 = reg_by_handle.get(h, '')
            reg = NORM.get(r0, r0)
        if not reg:
            txt = (x.get('name') or '') + ' ' + d
            for c in ['부산', '창원', '마산', '진해', '김해', '장유', '진주', '양산', '거제', '통영', '사천', '밀양', '거창', '함안', '창녕', '고성', '하동', '합천', '남해', '함양', '산청', '의령']:
                if c in txt:
                    reg = NORM.get(c, c)
                    break
            if not reg and ('경상남도' in txt or '경남' in txt):
                reg = '경남'
    district = None
    if reg == '부산':
        g = (gu_map.get(url) or [None])[0] or gu_direct
        district = g if g in GU16 else None
    if reg not in (['부산', '경남'] + GN):   # «경남» = 경남인데 시·군을 모름
        reg = None
    return reg, district


def main(argv):
    dry = '--dry-run' in argv
    from database import Database
    from source_loader import load_all
    sb = Database().supabase
    rows = sb.table('whitelist').select('id,type,value,name,score_detail,region,district').range(0, 2999).execute().data or []
    gu_map = json.load(open(os.path.join(HERE, 'data', 'busan_gu.json'), encoding='utf-8'))
    reg_by_handle = {a['handle'].lower(): a.get('region') or '' for a in
                     json.load(open('instagram_accounts.json', encoding='utf-8'))['accounts']}
    defs = load_all()
    changed, dist = 0, Counter()
    for x in rows:
        reg, gu = region_of(x, gu_map, defs, reg_by_handle)
        dist[(reg or '모름') if reg != '부산' else ('부산 ' + (gu or '구 미상'))] += 1
        if (reg, gu) != (x.get('region'), x.get('district')):
            changed += 1
            if not dry:
                sb.table('whitelist').update({'region': reg, 'district': gu}).eq('id', x['id']).execute()
    busan = sum(v for k, v in dist.items() if k.startswith('부산'))
    unk_gu = dist.get('부산 구 미상', 0)
    print(f"{'(미리 보기) ' if dry else ''}✅ 출처 지역 채움: {len(rows)}곳 중 바뀜 {changed} · 부산 {busan}(구 미상 {unk_gu}) · 경남 {sum(v for k, v in dist.items() if k in GN or k == '경남')}(시군 미상 {dist.get('경남', 0)}) · 모름 {dist.get('모름', 0)}")


if __name__ == '__main__':
    main(sys.argv[1:])
