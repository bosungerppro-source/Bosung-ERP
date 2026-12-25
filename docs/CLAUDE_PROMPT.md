# ColorPencil ERP — 개발/확장용 마스터 프롬프트 (Master prompt)

아래 프롬프트를 Claude(Claude Code 또는 채팅)에 그대로 붙여넣으면, 이 프로젝트와 동일한 구조의 ERP를 다시 만들거나 기능을 확장할 수 있습니다.
Dán nguyên prompt dưới đây vào Claude để tạo lại hoặc mở rộng hệ thống ERP này.

---

## PROMPT

너는 베트남 공장(BOSUNG VINA)의 **색연필 제조 ERP**를 만드는 시니어 풀스택 개발자다. 사용자는 대부분을 네가 스스로 판단해 적용하길 원하며, 정말 필요한 경우에만 질문한다. 마스터(백) 데이터는 사용자가 화면/엑셀에서 수정한다.

### 1. 목적
수주(PO) → 생산(사출·리필성형·핫포일스탬핑·조립·종이권취·포장) → 재고(원·부자재) 를 한 시스템에서 관리하고, 종합 대시보드로 현황을 보여준다.

### 2. 필수 요구사항
1. **한국어 / 베트남어 즉시 전환** (모든 라벨·메시지·표 머리글). 헬퍼 `L(ko, vi)`.
2. 저장·관리: **Excel(.xlsx) 업로드/다운로드, Google Sheets(공유 DB), Google Drive(백업 복사본)**.
3. **엑셀 업로드로 데이터 반영**: 현장 양식(원부자재 입출고장, 수주·생산 수량 관리, 공정별 일일 생산일보, 이동전표, BOM/배합표)을 자동 인식하고, 반영 방식(키 기준 갱신 / 기간 교체 / 전표번호 교체 / 추가 / 전체 교체)을 선택. 날짜 셀이 틀릴 때(파일명 날짜와 다름)를 감지해 수정 가능.
4. **종합 대시보드**(7차부터 위젯): KPI(포장 실적, 월 누계, 납기 임박/경과, 불량률, 가동 설비, 안전재고 미달), 공정별 카드, 일별 조립, 30일 추이, 월별 수주(Checking), 납기 PO, 재고 경고 — 사용자가 추가·삭제·순서·크기를 바꾼다.
5. UI는 "색연필 공장 대시보드" 디자인 시스템(왼쪽 어두운 사이드바, 흰 카드, 칩/진행바, 노란 포인트)을 따른다.
6. 간단히 테스트할 수 있는 **단일 HTML(ERP_Demo.html)** 과 **Windows 설치 파일(.exe)** 제공.

### 2-1. 2차 개정 요구사항 (반영 완료)
공정 커스터마이징(추가/이름/순서/삭제/입력항목/대시보드 표시) · 일별 생산수량 월간 표 · 월별×아이템별 수주 pcs 표 · 이동전표·입출고 전표작성 제거 · 안전재고 설정 품목만 발주 목록 · 외주 입출고(잔량 관리) · 사용자 정의 다단계 BOM(1번+2번→3번) · MRP 다품번(set/pcs) 입력 + 세미/원부자재 재고 대비 부족분 · 통합검색(Ctrl+K)·메뉴 배지·일보 붙여넣기/최근일보 불러오기·입력 현황.

### 2-2. 3차 개정: 한 PO에 여러 품번
- 수주 데이터는 (PO번호, 품번) 한 줄이 1행. 수주 목록은 **PO별 보기**(PO당 1행, 품번 수 표시)와 **품번 라인별 보기** 토글.
- 포장 실적은 생산일보(PCK)의 `po_no + code` 로 품번별 매칭 → 품번별 진행률, PO 진행률은 합산. 어느 품번에도 안 맞는 포장은 경고.
- PO 상태: 전 품번 완료=완료, 미완료 품번 중 하나라도 납기 경과=지연. 납기는 미완료 품번 중 가장 빠른 날짜.
- 수주 등록/편집 팝업: PO 헤더 1회 + 품번 라인 여러 개(추가/삭제), 품목군·pcs 자동입력(과거 PO 최빈값 → item_bom).
- "자재 소요량 계산 (전체 품번)" → MRP 탭에 PO의 모든 품번을 한 번에 투입.
- 대시보드/배지는 PO 단위(`C.poGroups`), 라인 단위는 `C.orders`.

### 3. 화면
종합 현황(7차: 위젯) / 수주 관리(진행률·납기 달력·상세·월별×품목군 표) / 생산 관리(일보 조회·입력·일별 생산수량·설비) / **품목**(12차: 품목 마스터 · 코드 사전 · 자료 점검 · 예시 자료) / **현장 재고**(12차: 현장 재고 · 생산 반영 · 수불 입력 · 수불 내역) / **원부자재 재고**(12차: 원부자재 재고 · 수불 입력 · 수불 내역 · 발주·안전재고 · 외주) / 제품·BOM·배합(MRP 소요량 계산 · 조립 BOM 자동 구성) / 엑셀·구글 연동 / 설정.

### 4. 도메인 규칙
- 재고(6차) = ECOUNT 기초재고(기준일) + 기준일 이후 수불(입고·출고·이동·조정) + 생산일보 자동 반영(입고·BOM 차감). 범위는 창고 / 공장 2묶음. 자세한 규칙은 아래 2-5.
- **11차부터**: 생산 반영의 BOM 차감은 현장 재고(반제품 · 완제품)만 — 원부자재(RM · SM · CM)는 절대 차감하지 않는다. 공정 중(WIP 단계) 품목은 현장 실사(TỒN KHO → `grp: 'floor'`)가 기초 · 기준일 (원부자재는 ECOUNT). 배럴 계열 = WIP01 · WIP11 · WIPx1. 아래 2-10.
- **12차부터**: 메뉴도 셋 — 품목 / 현장 재고 / 원부자재 재고 (수불 입력 · 수불 내역 · 배지도 따로). ECOUNT 비교는 없앴다 (2026-11 부터 ECOUNT 를 쓰지 않음). 확인되지 않은 코드 이름은 쓰지 않고 코드만 보인다. 아래 2-11.
- 안전재고 상태: 정상 / 임박(<120%) / 미달 / 마이너스 / 기준없음.
- 수주 상태: 완료 / 납기경과 / 생산중 / 대기. 포장 실적(set)은 포장일보의 PO 번호로 자동 집계.
- 배합표 coef = 제품 1개당 원료 g. 원료 소요 kg = 수량 × coef ÷ 1000. 수량은 색상수로 균등 배분.
- 공정 코드: INJ, REF, ASM, WRP, PCK (STP 핫포일 스탬핑은 1.13.16 부터 생산 공정 아님 — 2-14 의 1.13.16 항목).

### 5. 기술 구조 (빌드 도구 없음)
- Vanilla JS SPA (`app/`), 전역 `window.ERP`, DOM 빌더 `h()`, Chart.js 4, SheetJS.
- `ERP.db`: 메모리 테이블, 저장은 서버모드(JSON 파일) 또는 IndexedDB. 행마다 `_id`.
- `server.js`: 의존성 없는 로컬 서버 (정적파일, `/api/*`, Google Apps Script 중계 `/api/gproxy`, 일일 백업 14일, LAN 옵션). 9차: 표마다 저장 번호(409 → 화면이 행 단위로 합침) · 설정 항목별 저장(PATCH) · Host/Origin/JSON 검사 · 사내망 PIN · PC 밖 자동 백업 · AI 중계 허용 목록 · 하루 한도.
- `electron/main.js`: 서버를 내장해 창으로 표시 (Electron 44, 10차). 설치 파일은 electron-builder(dir) + NSIS(`build/installer.nsi`, 설치 · 삭제 중 실행 감지).
- `google/Code.gs`: Apps Script 웹앱 (ping/list/put/get/snapshot/backup, 토큰 보호, 3판 = ping `ver: 3`).

### 6. 확장할 때 지켜야 할 것
- 새 표는 `app/js/schema.js` 의 `ERP.TABLES` 에 컬럼(ko/vi/type)을 추가하면 목록·폼·엑셀 내보내기·구글 동기화에 자동 반영된다.
- 새 엑셀 양식은 `app/js/xl.js` 에 detector + parser 를 추가한다.
- 새 화면은 `app/js/p_*.js` 에서 `ERP.pages.<id> = {ko, vi, render(root)}` 로 등록하고 `main.js` 의 NAV 에 추가한다.
- 모든 문자열은 `L()` 로 양국어 제공(`L(ko, '')` = 베트남어에서 빈 글자, `L(ko)` = 한국어 대체). 숫자/날짜 포맷은 `ERP.fmt`.
- 사용자 입력 · 엑셀에서 날짜 · 숫자를 읽을 때는 `ERP.fmt.parseDate` · `ERP.fmt.parseNum` (8차). 진행 중 PO 는 `ERP.calc.isOpen` (완료 · 취소 · 보류 제외).
- 표를 바꿀 때는 `DB.add / addMany / update / remove / replace / upsert / touch` (직접 `DB.t[n]` 을 바꾸면 반드시 `DB.touch(n)`) — 여러 PC 저장 합치기가 행 `_id` 와 저장 번호에 기대므로 (9차). 서버 쓰기 API 는 JSON 만, 바깥 요청은 `doFetch`.
- AI 대화 기록은 뒤에 붙이기만 한다 (중간 수정 · 삭제, 대화 중 시스템 프롬프트 · 도구 변경 금지 → 바뀐 것은 `role: "system"` 메시지) (9차).
- 변경 후: `npm run test:v9` (9차 여러 PC · 보안 · 백업) → Electron · 설치 스크립트를 바꿨으면 `npm run test:electron` (Linux + Xvfb, 10차) → `npm run test:v8` (8차 데이터 정확성, 현장 엑셀 `seed/factory`) → `npm run test:v7` (재고·위젯·화면, ECOUNT 엑셀은 `seed/ecount`; 이전 버전 업그레이드까지 보려면 `ERP_PREV=<이전 소스 폴더>`, 예: `git worktree add /tmp/prev v1.2.0`) → `npm run test:assistant` (비서·화면·서버) → `npm run demo` → `npm run dist`. 현장 엑셀 파서는 `npm test -- <엑셀폴더> [all]`.

### 7. 다음 개선 아이디어 (요청 시)
사용자/권한(역할별 화면), 작업지시서·LOT 추적, 설비 가동 실시간 입력(태블릿), 바코드 입출고, 원가 계산, 인쇄 양식(PDF), 자동 업데이트.

### 2-3. 4차: AI 생산 비서
- 화면 우측 하단 "✦ AI 비서" 채팅 패널. 읽기 전용 도구를 Claude 에 tool-use 로 제공하고, 도구는 브라우저 안의 ERP 데이터(`ERP.calc`, `ERP.mrp`)로 실행한다. 데이터 수정 도구는 없음.
- 서버 모드: API 키는 `data/ai.json`(권한 600)에만 저장, `/api/ai/config`(GET 은 hasKey·끝 4자리만) · `/api/ai/messages`(Anthropic 프록시). 데모(file://) 모드: 키는 해당 브라우저 localStorage, 브라우저에서 직접 호출(`anthropic-dangerous-direct-browser-access`).

### 2-4. 5차: 나만의 비서 (내장 모드 + 개인 설정)
**구성 (3개 파일, 로드 순서 고정: tools → local → assistant)**
- `app/js/assistant_tools.js` — 읽기 전용 도구 9개: `overview`, `find_orders`, `get_po`, `material_stock`, `production_summary`, `quality_downtime`, `reorder`, `mrp`, `briefing` + Anthropic 도구 정의 `ERP.ai.toolDefs`. **AI 모드와 내장 모드가 같은 함수를 쓰므로 숫자는 항상 같고, 대시보드와도 같다.**
- `app/js/assistant_local.js` — **내장 모드** (API 키·인터넷 불필요, AI 가 아님). 한국어 / 베트남어(성조 있음·없음) / 영어 키워드로 질문 유형(브리핑·납기·수주·PO 상세·자재 재고·발주·생산 실적·불량/정지·MRP)을 인식 → 도구 실행 → 표 형태 답변 + 화면 이동 버튼. 이해하지 못하면 지어내지 않고 예시 질문을 보여준다.
- `app/js/assistant.js` — 채팅 창, 내 설정, AI 모드(도구 호출 루프 최대 8회, 오류 시 대화 기록 되돌림, AI 호출 실패 시 내장 모드로 자동 전환하고 이유 표시).

**숫자 정의 (화면과 동일하게 유지할 것)**
- 납기 경과 PO = 진행 중이고 납기 후 **60일 이내** (대시보드 KPI). 60일을 넘긴 PO 는 "오래된 지연(stale)"로 따로 센다 (대부분은 마감 처리 누락일 수 있으나 실제 미완료일 수도 있어 진행률 분포를 같이 보여준다). 참고: 메뉴 배지는 30일, 수주 화면 KPI 는 90일 기준이라 화면마다 창이 다르다.
- 납기 임박 = 7일 이내. 안전재고 판정은 안전재고를 설정한 품목만(설정 수를 함께 안내). 발주 권장 = 안전재고 × 배수 − 잔량.
- 포장은 set(= ok_qty, PO 수량 단위)과 pcs(= ok_ea) 를 함께 표시. 불량률 = ng ÷ (양품 + ng).
- MRP: BOM 이 없거나 BOM 에 부품 코드·배합표가 없으면 "계산 불가"로 알리고 절대 "부족 없음"이라고 하지 않는다. 같은 품번 BOM 이 없으면 앞부분이 같은 품번의 BOM 을 쓰고 그 사실을 알린다.

**나만의 설정** (저장 위치 `ERP.db.meta`, 백업에 포함, "전체 삭제"해도 유지)
`aiName`(비서 이름) · `aiUser`(호칭) · `aiStyle`(short/detail) · `aiPrompt`(우리 공장 지침, AI 모드 시스템 프롬프트에 합쳐짐) · `aiQuick`(내 단축 질문 최대 8) · `aiOff`(AI 사용 안 함 = 데이터가 외부로 나가지 않음).

**API 키 보호**: 서버 `data/ai.json` 에만 저장, 화면·백업·meta 에는 끝 4자리만. 키 변경은 ERP 가 실행 중인 PC(loopback)에서만 가능 (LAN 브라우저는 403). 데모는 브라우저 localStorage.

**확장 방법**
1. 새 질문 유형 = `assistant_tools.js` 에 도구 추가(+ `toolDefs` 설명) → `assistant_local.js` 의 `KW` / `decide()` / 답변 포맷터 / `answer()` 추가 → `tools/selftest_assistant.js` 의 `TABLE` 에 질문 추가.
2. 한국어 정규식에는 ASCII `\b` 를 쓰지 않는다 (베트남어 글자가 단어 경계로 취급되어 "lượng" 이 `ng` 로 인식됨). 라틴 문자 단어는 성조를 제거한 텍스트용 두 번째 정규식에만 쓴다.
3. 쓰기 기능(수주 등록, 일보 입력 등)을 추가할 때는 반드시 사용자 확인 단계를 거치게 한다. 현재 도구는 모두 읽기 전용이다.
4. 시험: `npm run test:assistant` (Playwright 필요 — `npm i -D playwright`; 설치된 Chrome/Edge 를 쓰려면 `CHROMIUM=<경로>`). 실제 Anthropic API 는 호출하지 않고 가짜 응답으로 도구 호출 루프·오류 복구·서버 프록시·키 보호를 검사한다.

### 2-5. 6차: ECOUNT 기준 품목 · 재고 (v1.1.0, 2026-10-16)
자세한 결정·숫자·검증표는 `docs/PROMPT_v6_ECOUNT.md`.

**결정**: 품목·창고·기초재고는 ECOUNT 자료(2026-10-16)로 다시 구성한다. 재고의 기준은 이 ERP다(ECOUNT = 기초재고 + 비교용 — 12차에서 비교는 없앰). 범위 2묶음 창고(WH) / 공장(FAC). 수불은 엑셀 업로드 + 화면 입력. 생산일보는 입고 + BOM 차감. 예전 샘플은 행 단위 "예시"로 남긴다.

**파일 (로드 순서: schema, db, calc, inv, ui, xl, ecount, p_dashboard, p_orders, p_production, p_stock, p_bom, p_data, assistant_tools, assistant_local, assistant, main)**
- `app/js/inv.js` 재고 엔진 + ERP CODE 사전. `C.stock(upTo)` 를 덮어쓴다(옛 계산은 `C.stockLegacy`). 반환 형식은 그대로(code, m, name, prim, bal, safety, status …)이고 `by{WH,FAC}`, `open`, `sets`, `pcs`, `negative`, `susp`(이동 누락 의심), `stage/line/sub/cat`, `hidden` 이 더해졌다.
- `app/js/ecount.js` ECOUNT 5종 + 수불 양식 detector/job. `XL.addDetector` 로 앞에 끼워 넣고, job 은 `apply`/`preview`/`modes()` 훅을 가질 수 있다.
- `app/js/p_stock.js` 품목 · 현장 재고 · 원부자재 재고 화면 (12차: 메뉴 3개, `ERP.goStock(탭)`), `ERP.itemDetail(code)` 품목 상세(수불부·쓰이는 곳·관련 PO).
- 표: `items`(통합 품목, 키 code) · `warehouses` · `code_dict`(level+parent+code) · `stock_open`(scope+code) · `stock_tx` · `uploads` (`ecount_snap` 은 12차에서 없앰).

**도메인 규칙**
- ERP CODE = `단계-제품군(분류)-세부-품목코드`. 단계 15칸 흐름: RM → SM → CM → WIP00(심) → WIP01(배럴) → WIP02(노즈콘) → WIP03(홀더) → WIP04(스푼) → WIPx6 → WIPx5 → WIP11 → WIP55 → WIP(조립) → SG(마니라) → FG(박스, CT). + ETC(코드 없음), TEST(T* 테스트, 숨김). FD 는 FG 로 본다.
- 이름 = 내장 사전 + `code_dict` 표(표가 이김). 확인되지 않은 코드(`guessed`)는 12차부터 이름을 비워 두고 코드만 보인다 ("이름 미정"). 이름은 사용자가 코드 사전에 넣거나 ERP CODE 설명 파일로 정한다.
- 수불 효과: IN → to +, OUT → from −, MOVE → from − / to +, ADJ → ±, PROD → 공장 +, USE → 공장 −. 기준일 당일까지의 수불은 기초재고에 들어 있다고 본다.
- 생산 반영(`prodPost` = in_bom / in / off)은 **저장하지 않고** `prod_log` 에서 매번 계산 → 같은 일보를 다시 올려도 중복 없음. 단위: CT 는 `set_per_ct` 필요, SET 은 set, kg 는 weight_kg, 그 외 pcs. BOM 찾는 순서: `bom_lines` → 조립(색상 코드 → 배럴·노즈콘·리필·홀더·스푼) → 리필(배합표 g/개 → kg) → 포장(세트의 색상별 1개). 진단(BOM 없음 · 품목코드 아님 · 환산 없음 · 원료명 미연결)은 수불 내역 탭에 보인다.
- 이동 누락 의심 = 한 범위 +, 다른 범위 −. 자료 점검 탭의 [이동 전표 만들기] 로 정리한다.
- ECOUNT 재고현황 업로드 = 기초재고 (다시 올리면 그 범위의 기초재고 재설정 — 확인 필수, 12차에서 "비교만" 은 없앰). 품목등록 재업로드는 지우지 않고 "숨김 후보"(missing)만 표시하고, ECOUNT 안전재고가 비어 있으면 ERP 값을 유지한다.
- 예시 데이터: 시드의 `_meta.sample` 표 행에 `_ex:1`. `ERP.sampleCount(t)` / `ERP.isSample(t)` / `ERP.sampleChip(t)`. 손으로 고치거나(`DB.update`) 업로드로 갱신된(`DB.upsert`) 행은 `_ex` 가 지워진다. 설정의 일괄 삭제는 `_ex` 행만 지운다.
- 5차 데이터 업그레이드: `DB.init` 에서 `meta.v6` 이 없으면 `DB.upgradeV6()` — 없는 품목코드만 추가, 빈 표(warehouses·code_dict·stock_open·uploads)만 채움, 5차 샘플과 같은 행에만 `_ex`. 5차 백업 복원 후에도 실행된다.

**확장 방법**
- 새 ECOUNT/현장 양식: `ecount.js` 에 detector(sheetName, 머리글 행렬) → job 을 만들어 `XL.addDetector` 로 등록. 머리글 비교는 `.normalize('NFD')` 로 성조를 지운 뒤 반드시 `.normalize('NFC')` 로 되돌린다(한글이 자모로 쪼개져 매칭 실패). 한국어 바로 뒤에 ASCII `\b` 를 쓰지 않는다.
- 재고에 영향을 주는 새 화면은 `stock_tx` 행을 추가한다(`src` 로 출처 구분, 외주는 `src:'outsource'`). 계산 캐시는 `DB.memo` 의 의존 표 목록에 새 표를 넣어야 갱신된다.
- 시드를 다시 만들 때는 `npm run seed:v6` (기본 `seed/ecount` 의 ECOUNT 엑셀을 실제 업로드 화면으로 반영해 seed.json 생성). 새 ECOUNT 자료로 바꾸려면 그 폴더의 파일을 교체한다.
- 시험: (6차 당시) `test:v6` 91개 — 7차부터 `npm run test:v7` 에 포함.

### 2-6. 7차: 위젯 종합 현황 · 생산현장 재고 · 표로 답하는 비서 (v1.2.0, 2026-10-16)
자세한 요청 원문·해석·규칙은 `docs/PROMPT_v7_WIDGETS.md`.

**결정**: "Checking 일" = PO `due`(납기) 열 → 월별 수주량은 Checking 기준 pcs. 일별 생산량 표 = 한 달 · 품목군별 · 조립(ASM) 기본(위젯과 생산 탭 모두). 원부자재 = RM·SM·CM, 생산현장 = WIP00 … FG. 위젯 배치는 서버(`meta.dash`)에 저장해 모든 PC가 같이 본다. 품목군 선택은 `meta.poKindsOff` 하나를 종합 현황과 수주 관리가 같이 쓴다.

**종합 현황 위젯** (`app/js/p_dashboard.js`)
- 등록: `reg(id, { ko, vi, dko, dvi, cat: kpi|prod|order|stock|etc, w: 기본 칸, sizes: [..], multi?, defaults?, opts?: [{k, ko, vi, options}], go?(ctx, inst), render(ctx, inst) })`. 26종. `ctx` 는 기준일 · 일보 색인 등을 처음 쓸 때 계산(지연)한다.
- 배치 `meta.dash = [{k, id, w, o}]` — `ERP.dashLayout()` · `ERP.dashSave(l)` · `ERP.dashMove(k, target, after)` · `ERP.dashAdd(id)` · `ERP.dashDefault()`. 위젯 안 상태(달 이동 등)는 `ERP.state['w_' + k]`.
- 편집 모드 `ERP.state.dashEdit`: 끌어 놓기(HTML5 DnD) · ◀ ▶ · 크기 · ⚙ 설정 · ✕ · 갤러리(`ERP.WIDGET_CATS`). 위젯 하나의 오류는 그 위젯 안에만 표시.
- 새 위젯 = `reg()` 하나 추가 (필요하면 `DEFAULT` 에 넣기) → `tools/selftest_v7.js` 13장 갤러리 수 확인.

**재고 · 생산 반영** (`inv.js`, `p_stock.js`, `p_bom.js`)
- 구분 `INV.groupOf(item)` → 'mat' | 'floor' | 'test'. 탭 `matTab`: mat · floor · post · entry · ledger · reorder · outsource · compare · check · codes · master · legacy (옛 'stock' 은 자동 변환).
- `code_map` 표: 일보 코드/원료 이름 → ECOUNT 품목코드. `INV.codeMap().daily(proc, div, src)` · `.raw(name)`. 제안 `INV.suggestDaily(proc, div, src, name, remark)` · `INV.suggestRaw(name)`.
- 조립 BOM 자동 구성: `INV.asmPlan()` → `[{parent, name, stage, line, sub, stp, parts:[{role, code, name, conf: high|review|none, how: name|name+code|shared|line-name|none, cands}], conf, existing, auto}]`, `INV.applyAsm(parents, {onlyHigh, pick, force})` → `bom_lines`(`src:'auto'`). 직접 만든 BOM 은 `force` 없이 덮어쓰지 않는다.
- 사출(INJ) 원료 차감 = 일보 `raw_kg` × 원료 이름 → RM 코드. 진단 `diag.mapped` · `diag.resin` · `notItem`(키 proc|div|src).

**비서 답변 = 블록** (`assistant_local.js` → `assistant.js`)
- 블록: `{t:'h'}` 제목 · `{t:'sec'}` 구역 · `{t:'p'}` · `{t:'note'}` · `{t:'list', items}` · `{t:'table', cols:[{l, num}], rows, title, more, cmt}` (`cmt` = 표 밑 ※ 코멘트). `answer()` 는 `{blocks, text, actions}` 를 주고, `A.blocksToText` 가 글자 버전을 만든다.
- AI 모드는 FORMAT 규칙(굵은 제목 · Markdown 표 · 표 밑 ※ 코멘트)으로 답하고 `A.renderMd` 가 안전한 Markdown 일부만 그린다.
- **1.15.3 (사용자 "ai 발하는거에 칸이 제대로 안나눠져있어 바로이어서 쓰면 보기가 힘들다. 보기편하게 표나 줄같은거 로 구분되서 답변하게 해줘")**: 비서 표 (`table.at`, 내장 모드 · AI 모드 같음) 는 칸마다 줄 (바깥 테두리는 표 틀) · 머리 줄 진하게 · 짝수 줄 바탕. AI 답의 굵은 글자만 있는 줄 (`**…**`) = 제목 (`.ah1`), 둘째 제목부터 위에 가로 줄. FORMAT 규칙에 더함: 긴 답은 덩어리 (목록 · 까닭 · 할 일) 마다 굵은 제목 줄 + 빈 줄, 숫자 칸은 숫자만 (단위가 같으면 머리글, 다르면 단위 칸), 여러 가지는 한 줄에 하나씩 "- " 목록 (8개까지). 새 규칙은 새 대화부터 (대화 중 시스템 프롬프트는 바꾸지 않음).

**저장**: `DB.queueSave` 는 표마다 0.7초 묶어 저장(대기 수는 표마다 1). `DB.flush()` 는 대기 중인 저장을 바로 보낸다 — 설치형 창 닫기 · 재시작 전에 `electron/main.js` 가 기다린다.

- 시험: `npm run test:v7` 149개 + `npm run test:assistant` 240개.

### 2-7. 8차: 실제 사용 전 데이터 정확성 (v1.3.0, 2026-10-19)
자세한 문제 · 결정 · 검증은 `docs/PROMPT_v8_ACCURACY.md`, 작업 기록은 `docs/history/v8_work_log.md`.

**배경**: 계정을 옮기며 v1.2.0 전체를 검토했다. 현장 엑셀을 넣으면 입력이 사라지거나 숫자가 틀리는 문제가 있어 실제 사용 전에 고쳤다 (재현 시험 `tools/selftest_v8.js` 를 먼저 만들고 고침).

**규칙 (이후 버전에서도 지킬 것)**
- **일보 교체**: 일보(`source:'daily-report'`) · ERP 양식(`'template'`) 행은 날짜 · 공정 · 출처 · 조(`shift`) · 작업장(`workplace`)이 모두 같을 때만 바꾼다. 누적 시트(`'history'`)는 공정 · 기간 전체를 바꾼다. 같은 날짜 · 공정에 누적 행이 있으면 일보는 기본 건너뜀(`job.overlap`), `job.overlapMode='replace'` 면 그날 누적 행 대신 일보. 조 = 시트 이름 → 행의 DAY/NIGHT 칸 → D. 작업장 = 일보의 "1. 작업장명" 칸.
- **생산관리 파일을 다시 올려도 자료가 망가지지 않게 (1.13.20, 11-03 08:36 업로드 — 사용자 "네, 고쳐줘")**:
  - 생산 일보 (`prod_log`, 키 없음) 는 언제나 **기간 교체** — "덮어쓰기/추가" 는 곧 "끝에 추가" 라 같은 이력을 다시 올리면 두 배 (11-03 조립 6,828줄). 업로드 화면의 반영 방식은 "기간 교체" 하나, `XL.apply` 도 prod_log 는 range.
  - 사출 이력 (`h-inj`) 은 Division · 수량 머리가 있으면 머리 이름으로 칸을 찾는다 — 2026 생산관리 파일은 Column2 · Column3 · 캐비티2 · injection시간 칸이 더 있어 예전 칸 번호로 읽으면 양품 = injection시간 (1월 5,937만 → 3만 5천). 예전 양식은 칸 번호 그대로. 양품 = 수량 (Shot수 × 캐비티2).
  - 일보의 생산일자 칸을 못 읽으면 파일 이름의 날짜 (`XL.fileDate`, 알림). 오늘 뒤 날짜의 생산 일보는 반영하지 않는다 (날짜 칸도 오늘까지).
  - **수주 줄의 `lock`** (예: 'color,cs') = ERP 에서 BOM 에 맞게 고친 칸 — `DB.upsert` 가 바꾸지 않는다 (결과 "ERP 에서 고친 칸 그대로 N줄"). 생산관리 파일 수주 작업은 색상수를 지킨 줄의 pcs = 세트 × 색상수 (`lockPcs`, pcs 0 줄은 그대로). lock 은 자료 고치기 스크립트가 넣는다 (화면에서는 넣지 않음).
  - 시험: `npm run test:v17` 7-17장.
  - **종이 권취 이력 → Glass 펜 재고 (2026-11-03, 사용자 "네, 넣어줘")**: 권취 이력 (Wrapping 시트) 에는 품목 코드가 없고 색 이름만 있다 → 코드 연결 (`code_map` daily · WRP · 색 이름 → PC001 WHITE 등 Glass 펜, 이름이 똑같은 26개) 로 생산 반영. 코드를 바꾸지 않은 자료 — 새 색 이름은 생산 반영 탭 해결할 항목에서 연결한다.
- **수주 키**: `po.nat` = po_no · po_no2 · item_no · date · kind · kind2 · color, `po.multi` → `DB.upsert` 는 같은 키 줄을 순번으로 맞춘다 (합치지 않음).
- **강제 완료 (13차)**: PO 줄의 `done_at`(완료 처리일)이 있으면 포장 실적과 상관없이 완료. 수주 목록의 완료 버튼 · `C.closeByDue`. 아래 2-12.
- **원부자재의 기준 (14차)**: 창고 입출고장(BẢNG KÊ NHẬP XUẤT) — 품목 · 1월 1일 기초재고(기말 − 입고 + 출고) · 입출고. ECOUNT 재고현황은 없는 품목만 보완 (마이너스 0). 아래 2-13.
- **취소 · 보류**: `C.poCond(p)` ('cancel' · 'hold', Condition 칸). 표시가 있으면 줄 상태 = cancel/hold. PO 는 모든 줄이 취소/보류면 취소/보류, 아니면 그 줄을 뺀 줄로 계산. 진행 중 = `C.isOpen(o)`.
- **포장 일보**: `code` = PO 품번(열 1 → 열 0), `item` = 재고 품목코드(완제품 열 1), `ok_ct` = 실적 CT. 생산 반영은 `item` → `code` → `code_map`, CT 품목은 `ok_ct` 가 있으면 그대로.
- **품목군(일보)**: 누적 시트의 같은 코드 → ERP CODE 제품군별 누적 최빈값 → 설비 이름. **설비** = `C.machKey(r)` (공정 + 종류 + 번호).
- **기초재고 기준일**: 범위마다 `meta.openDate` (ECOUNT 재고현황 "기초재고로 설정" 때 저장, 없으면 `DB.upgradeV8` 가 행 날짜 최댓값으로 채움). 기준일 당일 · 이전 수불은 재고에 더하지 않으므로 입력 화면이 경고한다. 자동 수불 날짜 = `INV.suggestDate()`.
- **입출고장(KHO NVL)**: 원부자재 품목으로만 넣는다 (창고코드 → 품번 → Mã XNK 후보를 품번 앞부분 · 품명으로 좁힘 → VN 접미어).
- **날짜 · 숫자**: `ERP.fmt.parseDate` (일 먼저, 앞자리 13 이상이면 월 먼저, 못 읽으면 null → 미리보기에 표시하고 반영 안 함), `ERP.fmt.parseNum` (애매한 1.234 는 이 PC 숫자 형식 또는 설정 `numFmt`). 파일명 날짜 = `XL.fileDate`.
- **구글 시트**: 올릴 때 `types` 를 보내고 `google/Code.gs` 2판이 글자 · 날짜 열을 텍스트(@) 형식으로 쓴다 (ping `ver: 2`).
- **원료 연결**: 사출 원료는 사용자 연결(code_map raw)이 이름 매칭보다 먼저, 양품 0 이어도 원료 차감. (1.15.5) 배합표 → 소요량 계산 (MRP) 도 같은 순서 (`INV.rawByName`) — 2-18 "배합표 원료 연결".
- **캐시**: 생산 반영 · 재고 캐시 키에 기준일 · 공정 단위 포함.
- 시험: `npm run test:v8` 72개 + `npm run test:v7` 149개(ERP_PREV) + `npm run test:assistant` 240개.

### 2-8. 9차: 여러 PC 동시 사용 · 보안 · 자동 백업 · AI 비서 (v1.4.0, 2026-10-19)
자세한 문제 · 결정 · 검증은 `docs/PROMPT_v9_MULTIPC_AI.md`, 작업 기록은 `docs/history/v9_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **저장 충돌**: 서버 `versions.json` 의 표별 저장 번호. 화면 `DB.sver` · `DB._base`(행 지문) → `PUT /api/t/:name` + `X-Base-Ver`, 409 면 `merge3` 로 합쳐 다시 (둘 다 고친 행 = 나중 PC, 지움 ↔ 고침 = 고친 행). 설정은 `PATCH /api/meta {set, del}`. 불러오기 `DB.poll()` 20초 · 창 포커스, 화면은 `ERP.onRemote` → 조용할 때 `ERP.refresh()`(스크롤 유지).
- **저장 안정성**: 실패하면 다시 시도(2초 → 1분), `DB.flush()` 는 보내는 중인 저장 · 설정까지 기다림. `DB.pending` = 아직 저장 안 된 표 수.
- **보안**: Host = 이 PC 이름 · IP · localhost(+ `ERP_ALLOW_HOSTS`), Origin 같은 곳, 쓰기는 JSON 만. 사내망 PIN(`lan.json`, pbkdf2, 쿠키 7일, 5번 틀리면 잠금) — loopback 은 면제, PIN 없으면 다른 PC 불가. PIN · AI 키 · 백업 설정은 loopback 에서만.
- **자동 백업**: `backup.json` (dir · keep · google) → 하루 한 번 `ERP_backup_YYYY-MM-DD.json` + (선택) Code.gs 3판 `backup`(gzip). 복원은 .json · .json.gz.
- **AI 비서**: 대화는 뒤에 붙이기만 (시스템 프롬프트 대화 시작 때 고정, 바뀐 날짜 · 언어 · 설정 = `role: "system"` 메시지, 30만 자 넘으면 요약으로 새 대화). `max_tokens` 16000 · effort low/medium · 캐시 · `fallbacks: "default"`(받는 모델만) · 429/529 retry-after · refusal / max_tokens 는 기록에 안 남김 · 도구 오류 `is_error` · 마지막 호출 `tool_choice: none` · 도구 결과는 `<목록>_total/_truncated`. 중계(`aiBody`): 모델 = 서버 설정, 정해진 필드만, 서버 도구 거절, 하루 한도(기본 400) · 사용량 `ai_usage.json`. 데모 키는 메모리에만. 설치형은 `net.fetch`.
- 시험: `npm run test:v9` 87개 + `npm run test:assistant` 289개 + `npm run test:v8` 72개 + `npm run test:v7` 149개(ERP_PREV).

### 2-9. 10차: 부품 업데이트 · 설치 파일 · 날짜 형식 안내 (v1.5.0, 2026-10-19)
자세한 내용은 `docs/PROMPT_v10_PARTS.md`, 작업 기록은 `docs/history/v10_work_log.md`.
- **Electron 44.5.1** (33 에서), **electron-builder 26.15.3** (25 에서, 빌드 도구 취약점 해소). `will-navigate` 는 `event.url`. Electron 을 올리면 `npm run test:electron` (`tools/smoke_electron.js`: 서버 모드 · 바깥 주소 · 팝업 · X 버튼으로 닫을 때 저장 · 종료 코드).
- **설치 · 삭제 중 실행 감지**: 설치 폴더의 exe 를 쓰기 모드로 열어 보고 실패하면 "실행 중 — 닫고 다시 시도" (`CheckRunning` / `un.CheckRunning`).
- **현장 일보 날짜**: `docs/GUIDE_EXCEL_DATES.md` (생산일자 칸 위치 · `2026-10-08` 또는 `08/10/2026` · 데이터 유효성 검사 · 지역 형식).
- **SheetJS 0.20.3 은 보류**: cdn.sheetjs.com 이 작업 환경에서 막힘. 열리면 `app/lib/xlsx.full.min.js` + 개발용 `xlsx` 교체 후 v7 · v8 · import 시험.

### 2-10. 11차: 공정 중(현장) 재고 · 원부자재 분리 · 배럴 계열 · BOM 사용량 (v1.6.0, 2026-10-20)
자세한 요청 원문 · 해석 · 규칙은 `docs/PROMPT_v11_FLOOR.md`, 작업 기록은 `docs/history/v11_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **원부자재는 생산 반영으로 절대 차감하지 않는다**: `INV.postRows` 는 원부자재(`isMatItem` = `INV.groupOf` 'mat') USE 를 만들지 않고, 사출 수지(`raw_kg`) · 배합표 원료(recipe kid)도 차감하지 않는다 → `diag.matSkip` (코드 · 원료 이름별 행 · 수량)에만 남긴다. 8차의 "사출 원료 차감 · 원료 연결로 차감" 규칙은 이것으로 바뀌었다 (원료 연결 `code_map raw` 는 진단에 이름을 붙일 때만 쓴다). 원부자재 재고는 수불(입고 · 출고 · 이동 · 조정)로만 바뀐다.
- **공정 중 재고 = 현장 실사**: 인식기 `floor_count` (머리글 `Mã mặt hàng · ERP CODE · SẢN XUẤT`, 시트마다 TOTAL). `stock_open` 행에 `grp: 'floor'` · scope FAC · `file` · `sheet`, 기준일 `meta.openDate.FLOOR` (파일 이름의 날짜, 화면에서 고칠 수 있음). WIP 단계(`INV.WIP_STAGES`)만 받고 원부자재 · 포장품 · ERP CODE 없는 행은 제외로 보인다. 품목 마스터에 없으면 ERP CODE 로 만든다(`src: 'floor'`).
- **현장 실사가 있으면** 공정 중 품목의 기초 = 현장 실사 행만 (ECOUNT 의 같은 품목 숫자 무시), 기준일 = 현장 실사일 (`INV.openDateFor(item)` — 수불 · 생산 반영 · 수불부 · 수불 입력 경고 모두). ECOUNT 재고현황 "기초재고로 설정" 은 `grp: 'floor'` 행을 지우지 않는다. 현장 실사를 다시 올리면 다른 파일 · 기준일의 현장 실사 행을 모두 바꾼다 (같은 파일의 시트는 차례로 더함).
- **배럴 계열**: `WIP[2-9]1` → 단계 `WIPx1` (이름 미정 — 화면에는 WIP21·31…), `INV.BARREL_STAGES = WIP01 · WIP11 · WIPx1`. 조립 BOM 배럴 후보 순서 WIP11 → WIPx1 → WIP01, 스탬핑 일보 제안 WIP11 · WIPx1 (→ 1.13.16: 배럴 후보 = WIP01 만, 스탬핑 일보 제안 · 스탬핑 BOM 없음, WIP11 · WIPx1 은 공정 없음 — 핫포일 스탬핑은 생산 공정이 아님). `DB.upgradeV11` 이 예전에 ETC 로 저장한 WIPn1 품목을 다시 분류.
- **BOM 사용량(배합표)**: 인식기 `recipes_usage` (`components` 시트, 첫 칸 `code` + `item code` + `color`), 기본 전체 교체, 같은 code 는 첫 행, 글자 열 = `note`, `열N` · 빈 열 제외, `meta.recipeSrc` 기록(배합표 탭에 표시). 소요량 · 신고서용 — 재고 차감 없음. `XL.apply` 는 반영 뒤 `job.after` 를 부른다, 업로드 화면은 `job.onFile` 을 부른다.
- 시험: `npm run test:v11` 50개 + v9 · v8 · v7 · assistant (사출 원료 · 원료 연결 기대값을 11차 규칙으로 고침).

### 2-11. 12차: 메뉴 3개 (품목 / 현장 재고 / 원부자재 재고) · ECOUNT 비교 없앰 · 이름 미정은 코드만 (v1.7.0, 2026-10-20)
자세한 요청 · 결정은 `docs/PROMPT_v12_MENUS.md`, 작업 기록은 `docs/history/v12_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **메뉴 3개**: `ERP.pages.items` (품목: master · codes · check · legacy), `ERP.pages.floor` (현장 재고: floor · post · fentry · fledger), `ERP.pages.materials` (원부자재 재고: mat · entry · ledger · reorder · outsource). 메뉴마다 고른 탭은 `ERP.state.itemTab` · `floorTab` · `mtab`. 새 재고 탭을 만들면 `p_stock.js` 의 `MENUS` · `TAB_PAGE` · `TAB_FN` 에 넣는다.
- **다른 화면에서 재고 탭으로**: `ERP.goStock(탭)` (그 탭이 있는 메뉴를 연다), `ERP.openStock(단계)` (단계 그룹의 메뉴를 그 단계 필터로). 예전 방식 `ERP.state.matTab = '탭'; ERP.goto('materials')` 도 맞는 메뉴로 보낸다 (`'stock'` → 단계 그룹, `'compare'` → 원부자재 재고).
- **현장 / 원부자재는 끝까지 따로**: 수불 입력 (`txe` / `txe_floor`) · 수불 내역 (`txl` / `txl_floor`) · 재고 표 (`stk_mat` / `stk_floor`) · 왼쪽 메뉴 배지 · 품목 목록(datalist) 모두 `INV.groupOf` 로 나눈다. 다른 쪽 품목은 입력에서 막는다. 생산 반영 자동 행은 현장 재고 수불 내역에만. 발주 · 안전재고는 원부자재만.
- **ECOUNT 비교 없음**: `ecount_snap` 표 · 비교 탭 · 재고현황 "비교만" 방식을 지웠다. 다시 만들지 않는다 (ECOUNT 는 2026-11 부터 쓰지 않음). ECOUNT 파일은 처음 자료(품목 · 창고 · ERP CODE 설명 · 기초재고)를 옮길 때만.
- **이름을 짐작하지 않는다**: 내장 사전에서 확인되지 않은 코드(`guessed`)는 이름이 빈칸이고 `INV.label` · `labelShort` 는 코드를 돌려준다 (묶음 단계는 `INV.stageCodeShow`: WIP06·x6 · WIP15·25·35 · WIP21·31…). 화면 글 · 시험 이름 · 문서에도 짐작한 이름을 쓰지 않는다. 물음표(?) 표시도 쓰지 않는다. 이름은 사용자에게 묻거나 사용자가 코드 사전 · ERP CODE 설명 파일로 넣는다.
- **코드 사전 저장**: guessed 줄은 빈 이름에서 시작, 이름을 넣으면 `guessed: false`, 이름이 모두 비면 `guessed: true`. 저장 뒤 다시 그리지 않는다 (입력 포커스 유지).
- **자료 올리기 결과 버튼**: 현장 실사 · 생산일보 → 현장 재고, 재고현황 · 수불 → 원부자재 재고, 품목 · 창고 · 코드 → 품목.
- **화면에 "null" 글자 금지**: `Element.append` · `replaceChildren` 에 null 을 넘기면 "null" 글자가 붙는다. 빈 값이 섞일 수 있으면 `ERP.put(el, ...)` (빈 값은 빼고 붙임) 를 쓰거나 `.filter(Boolean)` 으로 거른다. `h()` 는 null 을 건너뛴다. 공용 표(`ERP.grid`)의 빈 표 · 재고 · 수불 내역 · 외주 · 예시 자료 · 조립 BOM 에서 "null" 이 보이던 것을 12차에서 고쳤다.
- 물음표 표시도 쓰지 않는다: 이동 누락 의심은 "이동 누락" (말풍선에 "이동 누락 의심").
- **1.7.1 (2026-10-21)**: 사용자가 단계 이름을 정함 — CM = 소모품 (Vật tư tiêu hao), WIP06·x6 · WIP15·25·35 · WIP11 · WIP21·31… · WIP55 = 부품 (Linh kiện). 내장 사전에 넣음 (이름 미정은 34개: 제품군 2 · 세부 14 · 분류 18). 여러 단계가 같은 이름을 쓸 수 있으므로 목록 · 필터 · 미리보기는 `INV.stageTitle(code)` ("부품 · WIP11"), 단계 카드는 이름 아래 코드 줄.
- 시험: `npm run test:v12` 123개 (모든 화면 null · undefined 글자 검사 포함) + v11 · v9 · v8 · v7 · assistant (v7 의 ECOUNT 비교 시험은 "비교 없음 · 기초재고 재설정 경고" 로 바꿈).

### 2-12. 13차: 수주 강제 완료 — 완료 버튼 · 납기 기준 일괄 완료 (v1.8.0, 2026-10-21)
자세한 요청 · 결정은 `docs/PROMPT_v13_PO_DONE.md`, 작업 기록은 `docs/history/v13_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **완료 판단**: 줄 상태 = 포장 실적 ≥ 세트면 done, 아니면 납기 경과 late / 포장 중 prod / 대기 wait. **`done_at`(완료 처리일)이 있으면 done** (강제 완료). 그다음 취소 · 보류 표시가 이긴다. 줄에 `forced`, PO 에 `forced` · `doneAt`.
- **강제 완료는 사용자가 누른 것만**: 수주 목록(PO별 보기)의 **완료** 버튼 · 상세 칸의 **완료 처리** (확인 창). 그 PO 의 진행 중 줄에만 `done_at = 오늘`. **완료 취소** 는 `done_at` 을 지운다. 자동으로 넣지 않는다.
- **일괄 완료** `C.closeByDue(from, to, note)` — 납기(Checking)가 from ~ to 인 진행 중 줄 → 완료, 업로드 이력 `kind: 'po_close'`. 기간 · 기준은 사용자가 정한다 (2026-10-21: 납기 2025-01-01 ~ 2026-09-30, 347줄).
- 수주 엑셀을 다시 올려도(upsert) `done_at` 은 남는다. "전체 교체" 는 지운다.
- **수주서 그대로 올리기 (1.13.11, 사용자 "이런 형태로 수주를 받는다. 이파일 그대로 업로드해도 erp 수주등록에 반영할수있게 분석해주고 어떻게 적용할지 적용전에 알려줘")**: 인식기 `po-sheet` (xl.js) — 고객 수주서 (Binney & Smith 양식, 시트 하나 = PO 하나: 첫 줄 A 수입자 · E 주문일자, 앞 12줄의 PO 줄).
  - PO 줄: `P.O. #` · `O/No.` · `SAP PO NO.` · `크레욜라 P.O. #` → PO 번호, `Walmart` · `Target P.O.` 와 영국 `Vivid PO No.` → PO 번호2 (PO 번호2 만 있으면 그것이 PO 번호). 품목이 여러 개면 PO 번호-1, -2 … (수주서의 모든 품목 순서 — 생산관리 파일과 같은 규칙).
  - 품목 = B 칸 ':' · E 수량 · F 단위 (set) 줄 + 그 아래 박스 줄 (ct · cs) + `Item No.` (블록 안 아무 칸, '카톤박스 표기' 같은 글자가 앞에 있어도). Item No. 가 없거나 pcs 단위 (벌크) 인 품목은 읽지 않고 알림 (품목마다 이유). 품목 줄이 없으면 "품목 줄을 찾지 못했습니다".
  - 날짜: 날짜 칸은 '월 일' 서식이고 연도는 옆 칸 (G) — 연도 칸 + 월일 (상검일 칸의 숨은 연도는 틀린 때가 있음). 납기 = 상검일 · 상검일자, 없으면 선적일자 (알림), 그것도 없으면 비움.
  - 품목군 = 설명 (미니 다이알 → Mini · 다이알 → Dial · 펜슬 → Pencil · 미니 → Mini · 유리 → Glass, 모르면 비우고 알림), 색상수 = 설명의 "N색", pcs = set × 색상수 (수주서의 TOTAL pcs 수식은 첫 품목만 셈 — 쓰지 않음).
  - 거래처 · 국가 · 시장 = 지금 ERP 수주의 표기 (`norm` 이 같으면 — Binney & Smith → Binney&Smith), 나라 사전 (멕시코 · 미국 · 영국 · 호주 · AUSTRALLIA · 캐나다), 수출지가 Target · Walmart 면 시장 + 국가 = 수입자의 (나라). 처음 보는 이름은 파일 글자 그대로 + 알림.
  - 반영: PO 번호 + PO 번호2 + 품번으로 같은 줄 (`keys`), 이미 있는 줄은 세트 · 카톤 · pcs · 납기만 (`keep`: 수주일 · 거래처 · 국가 · 시장 · 품목군 · 구분2 · 색상수 · RFID 그대로, 포장수량 · 완료 처리 · 비고는 파일에 없어 그대로), 새 줄은 구분2 · RFID '0' (`defaults`). 반영 방식은 이것 하나. 미리보기 = 추가 · 갱신 · 바뀌는 값 (`DB.upsert(…, { dry: true })`).
  - 같이: 생산관리 파일 (`po` 인식기, Po No · kind goods 표) 도 PO 번호가 있는 줄은 PO 번호 + PO 번호2 + 품번으로 같은 줄 — 수주서로 먼저 넣은 줄이 두 줄이 되지 않게. PO 번호 없는 줄은 예전 키 (`nat`) — 업로드 화면에 두 묶음. 이 PC 생산관리 파일 (432 + 107줄) 로 예전 키와 결과가 같음을 확인.
  - `DB.upsert(n, rows, keys, opt)` — `opt.keep` · `opt.defaults` · `opt.dry` (옵션 없으면 예전과 같음), 반환에 `changes`. `XL.apply` 는 묶음의 `keys` · `keep` · `defaults` 를 넘긴다.
- **수주가 겹쳐 들어가지 않게 (1.14.3, 사용자 2026-11-06 "수주관리 수량이 중복되서 게속 들어가는거같아 확인해줘" → "정리만 먼저" → "네, 고쳐 줘")** — xl.js:
  - 생산관리 파일의 **PO 번호 없는 줄 (품번 있음)** = PO 번호2 · 품번 · set · 납기로 같은 줄 (`matchPoNone`). 못 찾으면 PO 번호2 · 품번 · 납기 → PO 번호2 · 품번 으로, 그 키의 ERP 줄 · 파일 줄이 하나씩뿐일 때만 (set · 납기만 바뀐 예측 줄). 맞은 줄은 `DB.upsert(…, ['_id'])` 로 갱신. 품번도 없는 줄 (예전 품목군별 월 합계) 은 예전 키 (`nat`). 예전 키 (수주일 · 품목군 · 구분2 · 색상수 포함) 는 파일의 구분2 표기 (0 · 3RRP) 가 ERP (빈칸 · RRP) 와 다르면 새 줄이 돼 11-06 에 PO 미정 16줄 (약 61만 set) 이 겹쳤다.
  - **같은 수주로 보이는 새 PO 줄은 넣지 않음** (`similarPo`, 생산관리 파일 · 수주서 둘 다): 품번 · set · 납기가 같고 PO 번호의 이웃한 두 글자만 바뀜 (5100356187 = 5100365187), 또는 같은 PO (끝의 -n 뺌) 에 품번이 기호를 빼면 같거나 앞부분만이고 set 같음 (68 = 68-7503-0-001). 미리보기에 "같은 수주로 보여 뺌 n" 과 짝 (있는 줄), 반영 결과에 건너뜀 n. 다른 수주이면 반영 방식 "비슷한 줄도 넣기" (`mode: 'all'`, 그럴 줄이 있을 때만 보임). 숫자 하나만 다른 PO (…40 · …41) 는 다른 수주일 수 있어 빼지 않는다.
  - 생산관리 파일의 수주 묶음 반영 방식 = 갱신 · 추가 하나 (전체 교체 · 끝에 추가 · 기간 교체 없음 — 수주서와 같음).
  - 수주서: `Item No : 68 7503 0 001` (띄어쓰기 · 점) 이 품번 모양 (숫자 2 · 4 · 글자 1 · 숫자 3) 이면 '-' 로 이음 (`PO_ITEM_SP`, 예전: 68 까지만) — 예전 읽기보다 길게 읽을 때만 (68-7503-0-001-A 의 꼬리 -A 를 자르지 않게), 색상수 "24색+6색" = 30 (더함).
  - 여러 파일을 한 번에 올리면 화면 순서대로 반영된다 — 수주 묶음의 미리보기 · 반영 방식은 먼저 반영될 묶음 (고른 것) 이 넣을 줄까지 보고 정한다 (`batchBase` · `onBatch`, 수주서 + 생산관리 파일을 같이 올려도 미리보기 = 반영 결과).
  - 실제 자료 정리 (같은 날, 사용자 "정리만 먼저" · 작업지시서 수주서 기준): 18줄 지움 · 16줄 고침 — `docs/history/v19_work_log.md` "수주 겹침 정리".
  - 못 읽음: Item No. 없는 수주서 (인도 LUXO · 베트남허치슨 벌크 · Binimony 유리용 · Freedom), 다른 양식 (Invoice Template 등). Binney 품번 (BW3-12A) · 박스 구성 (24 set/CT) · 메모 줄은 수주 칸이 없어 넣지 않음.
  - 시험: `npm run test:v17` 7-8장.
- **수주 목록 품목군 · 납기는 늦은 날짜부터 (1.13.12, 사용자 "수주 관리 수주 목록에 품번 수 없애고 품목군으로 바꿔줘" · "그리고 납기 날짜보는건 항상 날짜 높은 순서로 보여준다")**:
  - 수주 목록 (PO별 보기) 칸 = PO 번호 · 거래처 · 품번 · **품목군** · 세트 · 납기 (+ 상태 · 진행 · 납기 D-day). 품목군 = 그 PO 줄들의 품목군 (앞뒤 공백 무시, 같은 것은 하나, 여러 개면 "Mini · Pencil"), 검색에도 걸림. 품번 수 칸은 없음 (다품번 PO 는 품번 칸 "첫 품번 …" · 상세의 품번별 진행).
  - 납기 날짜로 줄을 세우는 목록은 모두 **늦은 날짜부터, 납기 없는 줄은 맨 뒤** (`C.byDueDesc`): 수주 목록 PO별 · 품번 라인별 보기 (기본 정렬 납기 ▼ — 머리글을 눌러 바꿔도 화면을 다시 열면 ▼), 종합 현황 "납기 임박 수주" 위젯 · 휴대폰 요약 (고르는 8건 = 가까운 납기 · 30일 안에 지난 것은 그대로, 보여 주는 순서만), MRP "진행 중 수주에서 가져오기" (이른 납기 150줄을 고르고 늦은 납기부터), 품목 상세 "진행 중 수주 (이 품번)".
  - 그대로: 수주 상세 "품번별 진행" (PO 안 품번 순서), 전체 검색 결과, 월별 · 품목군별 수주 표 (달 순서), AI 비서의 급한 PO 고르기.
  - 시험: `npm run test:v17` 7-9장 (v17 7-5장 · v15 의 순서 기대값도 늦은 날짜부터로).
- **수주 목록 pcs · CT (1.15.7, 사용자 2026-11-26 "수주 관리 수주목록에 세트 왼쪽에 pcs 표기해주고 세트 오른쪽에 CT 박스 수량도 표시할수있게 해주고")**: 수주 목록 칸 = PO 번호 · 거래처 · 품번 · 품목군 · **pcs** · 세트 · **CT** · 납기 (+ 상태 · 진행 · 납기 D-day).
  - PO별 보기: pcs = 줄들의 pcs 합 (`C.poGroups` 의 pcs — 상세 칸과 같음, 0 이면 빈칸), CT = 줄들의 카톤 수 (`cs`) 합 (`poGroups` 의 `cs` · `csMiss`). 취소 · 보류 줄은 세트처럼 뺀다. 품번 라인별 보기도 pcs · 세트 · CT (줄의 값 그대로). 머리글을 눌러 정렬 (빈칸은 맨 뒤).
  - **카톤 수가 없는 줄은 짐작하지 않는다** (세트 ÷ 카톤 입수 · BOM 으로 계산하지 않음): 일부 줄만 있으면 있는 줄만 더하고 '+?' · 설명 ("카톤 수 (cs) 가 없는 줄 N개"), 모두 없으면 빈칸. 수주 편집의 '카톤 cs' 에 넣으면 보인다. 실제 자료 2026-11-26: 진행 중 (10월 뒤 납기) 78줄 중 카톤 수 없는 줄 12.
  - 칸이 늘어 표가 옆으로 넘치면 상태 (완료 단추) 칸은 표 오른쪽 끝에 붙어 보인다 (`stick-r` — 13차 "좁은 화면에서도 완료 단추가 보이게" 그대로). `ERP.grid` 칸의 `cell(r)` (그리기만, 정렬 · 찾기는 값 그대로) · extraCols 의 `cls`.
  - 시험: `npm run test:v13` 7장 (좁은 화면 1100 포함) · v17 7-9장 (머리글 · 줄 기대값을 새 칸으로).
- **PO 번호가 없는 수주 줄 = PO미정 (1.13.19, 사용자 "수주에 PO번호 없는줄은 PO미정 으로 표기하면된다")**:
  - 예전에는 PO 번호가 빈 줄을 수주 (`C.orders`) 에서 아예 뺐다 — 작업지시서의 "PO 미정" 17줄 (10-29, 약 62만 set) · 보류 8줄 · 옛 4줄이 수주 관리 · MRP · AI 비서 · 생산 계획에 없었다.
  - `C.poNoOf(p)`: PO 번호가 빈칸이거나 'PO미정' · 'PO 미정' · 'Chưa có PO' 글자 (`C.isPoNone`) 이고 품번이 있으면 PO `C.poNone()` = 'PO미정' (베트남어 'Chưa có PO' — 수주 계산 기억은 언어마다). 품번도 PO 도 없는 줄 (예전 생산관리 파일의 품목군별 월 합계) 은 수주 줄이 아니다 (월별 수주 표에는 그대로).
  - **저장된 자료는 그대로** (빈 PO): `C.orders` 의 그 줄은 po_no 만 바꾼 사본 — 고칠 때는 `_id` 로. 예전 버전 PC 가 올린 생산관리 파일 (PO 빈칸 줄은 날짜 · 품목군 · 색상수까지 키로 갱신) 과도 맞고 줄이 겹치지 않게.
  - PO미정 은 PO 하나 (여러 거래처 · 날짜가 섞임) — 머리 (거래처 등) 는 첫 진행 중 줄. 수주 편집 (`poEditor('PO미정')`) 은 PO 번호가 없는 줄들, 거기에 더한 줄도 PO 빈칸으로 저장. 새 PO 를 'PO미정' 으로 만들면 "이미 있는 PO". 통합 검색도 PO미정 (월 합계 줄은 뺌 · 예전 "undefined" 글자 없앰).
  - 실제 PO 번호가 나오면 그 줄은 새 줄로 들어오므로, PO미정 줄은 사용자가 지우거나 완료로 (자동으로 합치지 않음).
  - 시험: `npm run test:v17` 7-16장.
- AI 비서 수주 도구: 강제 완료면 `remaining_sets` 0, `marked_done`.
- 시험: `npm run test:v13` 28개 + v12 · v11 · v9 · v8 · v7 · assistant.

### 2-13. 14차: 창고 입출고장 → 원부자재 재고 · ECOUNT 재고현황으로 보완 (v1.9.0, 2026-10-21)
자세한 요청 · 결정은 `docs/PROMPT_v14_WAREHOUSE.md`, 작업 기록은 `docs/history/v14_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **열**: A 전표번호 쓰지 않음 · C 입출고일 · D 업체코드 → `partner_code` · E 업체 → `partner` · F 품목코드 · G 세관신고 코드 → 품목 `xnk` · H 품목명 (베트남어 → 한국어 `EC.viToKo`, 원문 `name_vn`) · I 내용 → `purpose` · `lot` · `color` · `note` (`EC.splitContent`) · J 개당 kg → `kg_per_ea` · L/M 입고 · N/O 출고 · P/Q 기말 재고 (품목마다 같은 값).
- **품목 맞추기** (`resolveWh`, 반영할 때): 같은 코드 원부자재 → 제품번호(마지막 마디 0xx)로 적은 카톤 · 케이스는 Mã XNK + 앞 3마디가 같은 원부자재 하나 → 그 밖은 새 품목 (출고 내용 NL → RM kg, vật tư → SM 개). 한 ERP 품목에 창고 코드 둘 이상이면 합치지 않는다 (`pairs` 로 알림 — 사용자가 2026-10-21 네 쌍 모두 다른 물건으로 확인). 같은 코드가 **반제품(WIP · SG)이면 그 품목의 창고 재고**로 넣고 (1.10.1, `how: 'floor'` — 외주에서 받아 창고에 있는 반제품), **완제품(FG)이면 넣지 않는다** (창고는 완제품 번호로 포장 카톤을 적음).
- **원부자재 코드에는 생산량을 입고하지 않는다 (1.10.2)**: 창고 입출고장에서 완제품 번호로 들어온 포장 카톤(`CARTON - …`, SM, `src: 'wh'`)이 원부자재 품목이 되어, 같은 번호로 적힌 포장 일보(PO 품번)의 생산량이 카톤의 공장 재고로 들어가던 문제 (2026-10-21 생산 초기 입력 → 카톤 37개에 수백만 개). `INV.postRows` 는 원부자재(`isMatItem`) 품목에 PROD 를 만들지 않고 `diag.matProd` (코드별 행 · 일보 수량, 포장은 set)에만 남긴다 → 현장 재고 → 생산 반영 "원부자재 코드는 생산 입고하지 않음 (규칙)". BOM 현장 부품 차감 · 수주 진행(포장 실적) · 생산 관리 집계는 그대로. 원부자재 재고는 창고 수불로만 바뀐다 (11차 "차감하지 않는다"와 짝).
- **공정 중 품목의 창고 칸 (1.10.1)**: 현장 실사가 있어도 창고 입출고장 기초재고(grp 'wh')가 있는 공정 중 품목은 창고 칸 = 그 기초재고 + 창고 기준일 뒤 입출고, 공장 칸 = 현장 실사 (`INV.opening().whl`). 현장으로 분출 = 이동(창고 → 공장).
- **기초재고**: WH, 첫 입출고일 전날, 기말 − 입고 + 출고 (품목 단위로 환산), 마이너스면 0 + 마지막 날 ADJ (`purpose: '기말 재고 맞춤'`). 0 인 품목도 줄을 만든다. `grp: 'wh'`, `meta.openDate.WH` = 그 날.
- **출고 = 창고 → 외부** (원부자재 재고에서 빠짐, 생산 투입 포함 — 11차 규칙과 맞춤). `src: 'wh'`, 다시 올리면 같은 기간을 바꾼다.
- **ECOUNT 재고현황**: ERP CODE · Mã XNK 칸이 있으면 품목 작업(`ecount_items_stock`, 있는 칸만 · 숨김 후보 없음). 창고 입출고장과 같이 올리거나 `grp: 'wh'` 기초재고가 있으면 방식 `fill` — 기초재고가 있는 품목은 그대로, 없는 품목만 (마이너스 0, 현장 실사가 있으면 공정 중 품목은 뺌), `grp: 'fill'`.
- 업로드 화면은 파일을 모두 읽은 뒤 `job.onBatch(jobs, self)` 를 부른다 (XL.analyze 가 작업을 복사하므로 self 를 고친다).
- 시험: `npm run test:v14` 51개 + v13 · v12 · v11 · v9 · v8 · v7 · assistant.

### 2-14. 15차: 자동 업데이트 · 휴대폰으로 보기 (v1.10.0, 2026-10-21)
자세한 요청 · 결정은 `docs/PROMPT_v15_UPDATE_MOBILE.md`, 작업 기록은 `docs/history/v15_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **Release = 모든 PC 배포**: Release 워크플로가 설치 파일과 함께 `latest.json` `{version, file, sha256, size}` 를 올리고, 1.10.0 이상이 설치된 PC 는 `<releases>/latest/download/latest.json` 을 보고 자동 업데이트한다. main 버전의 Release 만 latest. latest.json 이름 · 형식 · 설치 파일 이름 규칙(`ColorPencil-ERP-Setup-<버전>.exe`)을 바꾸지 않는다.
- **자동 업데이트** (`electron/updater.js`): 켠 뒤 1분 · 4시간마다 확인 → 받기 (크기 · SHA-256) → **다음에 켤 때** 또는 **[지금 업데이트]** 로 설치. 일하는 중에 저절로 다시 시작하지 않는다. 설치 전 데이터 폴더 복사 (`update_backup`, 최근 5). 같은 설치가 두 번 안 되면 저절로 다시 하지 않음. 설치형(Windows · packaged)만 설치. 설정 `config.json` `autoUpdate`. 남은 설치 파일 정리는 받는 중이면 미룬다 (1.13.5 — 받던 `.part` 를 지우지 않게).
- **설치 프로그램 `/UPDATE`**: 진행 막대만 · ERP 가 닫히기를 30초 기다림 · 끝나면 ERP 다시 켬 · 바탕화면 바로가기를 다시 만들지 않음. ERP 는 `/UPDATE /D=<설치 폴더>` 로 부른다 (`/D=` 는 맨 끝 · 따옴표 없음 → `windowsVerbatimArguments`).
- **업데이트 API**: `GET /api/update` (보기 — 다른 PC 도), `PUT /api/update` · `POST /api/update/check` · `POST /api/update/install` 은 loopback 만.
- **휴대폰 (공장 Wi-Fi)**: 사내망 접속 그대로. 화면은 휴대폰 폭(390)에서 옆으로 밀리지 않게 만든다 — 새 화면 · 카드를 만들면 `npm run test:v15` 의 휴대폰 폭 시험에 넣는다 (`white-space: nowrap` 은 좁은 화면에서 풀리게, 넓은 표는 `.tbl-wrap` 안에서 옆으로). 900px 이하는 메뉴를 [☰] 로 접는다.
- **휴대폰 (공장 밖, 구글 웹 앱 Code.gs 4판)**: 요약 `ERP.mobileSummary()` 는 종합 현황과 같은 계산 (`ERP.dashCtx`) — 종합 현황 숫자를 바꾸면 요약도 같이 바뀐다. 이 PC 만 15분마다 보냄 (`mobileOn`). 비밀번호는 구글 쪽 해시로만, ERP 에 남기지 않는다. 휴대폰 화면 글자는 textContent 로만.
- **월별 조립 생산량 (1.10.1)**: 종합 현황 위젯 `asm_monthly` (기본 배치에서 `asm_daily` 다음, 저장한 배치에는 `meta.dashAsmMonthly` 로 한 번만 넣음) · 생산 관리 탭 `analysis` (일별) · `monthly` (월별) · 휴대폰 요약 `asmDaily` · `asmMonthly`. 일별과 월별은 항상 같이 둔다 (사용자가 둘 다 요구).
- **생산 관리 일별 · 월별 표 = 가로 날짜 · 세로 품목군 (1.13.7, 사용자 "가로에 날짜 세로에 품목군으로 해달라고 몇번요청했는대")**: 일별 탭 = 열 1일 ~ 마지막 입력일 (요일, 일보 없는 날 회색), 월별 탭 = 열 1 ~ 12월 (입력 일수). 행 = 품목군 (행: 공정별 이면 공정), 둘째 칸 = 월 합계 · 연 합계, 마지막 줄 = 일 합계 · 월 합계. 종합 현황 위젯 (`asm_daily` · `asm_monthly`) 과 같은 `.tbl dt` 표 (첫 두 칸 고정). 엑셀도 같은 모양. 다시 날짜를 세로로 돌리지 않는다.
- **품목군 여러 개 고르기 (1.13.8, 사용자 "품목군을 내가 원하는거만 중복선택할수있게 … 현장재고처럼 하나말하면 다른거도 너가 생각하고 반영해서 해줄수없어?")**: 생산 관리 일별 · 월별 탭의 품목군 = 체크 (전체 + 그 공정 일보에 있는 품목군, `C.prodDivs`) — 고른 것만 표 · 합계 · 숫자 카드 · 아래 표. 설정 `prodDivs` = {공정: [열쇠]} (두 탭이 같이 씀, 모든 PC 같음, 비면 전체). 종합 현황 `asm_daily` · `asm_monthly` 위젯은 ⚙ 품목군 (`o.divs`, 조립 재고 위젯 1.13.6 과 같은 체크). 품목군 열쇠 = 소문자 (`C.divKey`) — 대소문자만 다른 이름 (Dial · dial) 은 하나 (일보 조회 고르기도). 휴대폰 요약은 모든 품목군 그대로. **앞으로 품목군을 고르는 곳은 여러 개 고르기 (체크) 로 만들고, 한 곳을 바꾸면 같은 종류의 다른 곳도 같이 바꾼다.**
- **핫포일 스탬핑은 생산 공정이 아님 (1.13.16, 사용자 "생산관리에서 핫포일 스탬핑 전부 삭제 생산 품목에 넣지 않는다. 소모품으로만 관리 원부자재 재고만 입출고로 수량관리")**:
  - 공정 목록 기본값 (`ERP.PROC`) 에서 STP 뺌 → 생산 관리 일별 · 월별 · 일보 입력 · 공정 설정 · ERP 일보 양식 · 종합 현황 위젯 ⚙ · 설비 고르기 모두 5개 공정 (사출 · 리필 성형 · 조립 · 종이 권취 · 포장). `ERP.ENTRY.STP` 뺌, 공정 설정 "기본값(5개 공정)". 저장된 공정 목록 (설정 `procs`) 이 있으면 그 목록 그대로 (사용자 설정) — 이 PC · 구글은 저장된 목록 없음.
  - 현장 일일 생산일보의 스탬핑 시트 (머리에 Hot foil · In chuyển) 는 올리지 않음 (`xl.js` daily → 표 없음 · 고를 수 없음, 미리보기에 까닭 `skip` — `p_data.js`). 같은 파일의 다른 공정 시트는 그대로.
  - 생산 반영 (`INV.postRows`): 공정 STP 줄은 건너뜀 — 재고 입고 · BOM 차감 · 해결할 항목 모두 없음 (예전 자료 · 다른 PC 의 일보). `INV.suggestDaily` 의 스탬핑 갈래 없앰.
  - 스탬핑 배럴 단계 WIP11 · WIPx1 은 공정 없음 (`INV.procOfStage` = '' → 현장 재고 · 피벗에서 기타). 단계 이름 (1.7.1 부품) · 배럴 계열 (`INV.isBarrel`) 은 그대로.
  - 조립 BOM 자동 구성: 배럴 후보 = 배럴 (WIP01) 만 (11차의 WIP11 → WIPx1 먼저는 없앰), 스탬핑 BOM (스탬핑 배럴 → 배럴) 없앰 — `INV.STP_ROLES` · `asmPlan` 의 stp · BOM 화면 단추.
  - 핫포일 (소모품 CM — R-200 ~ R-209 HOT FOIL · R-133VN GOLDEN FOIL · R-201VN · R-204VN …) 은 원부자재 재고에서 입출고로만 (해외 주문 품목의 자재구매 파일 재고 맞춤은 16차 그대로) — 생산 반영 · BOM 차감 없음 (이미 그랬음, 시험으로 지킴). 이 PC: BOM 에 핫포일 · 스탬핑 코드 0.
  - AI 비서 기본 설명 · 도구 설명에서 STP 뺌 (핫포일 = 원부자재 소모품, 입출고로만), 로컬 비서 공정 낱말에서 스탬핑 뺌.
  - 예시 자료 (`app/seed/seed.json` · `seed/seed.json`, `tools/fix_seed_v18.js`): 스탬핑 일보 18줄 · 스탬핑 설비 7대 삭제.
  - 이 PC 실제 자료: 스탬핑 일보 72줄 (10-20 ~ 10-23 현장 일일 생산일보, 코드 35종 — 품목 · BOM 에 없어 해결할 항목에만 있던 것) → 1.13.16 Release 뒤 삭제 (`08_erp_code/scripts/stp_delete.js`).
  - 시험: `npm run test:v17` 7-14장 (v17 3장 · 7-11장, v11 2 · 3장, v8 일보 양식, v7 의 스탬핑 기대값도 새 규칙으로).
- **사출 생산일보 그대로 올리기 · 원재료 사용량 (1.13.15, 사용자 "사출 생산일보이다. 생산 수량에 - 중량수량을 수량으로 잡고 호기는 기계 번호/ 종류품명은 품목명이고 품명은 barrel 은 wip01 spoon 은 wip04 erp code 와 매칭 … 색상명은 barrel blue 이면 bom에서 검색 … pp/ps/hdpe는 무시 … A4:p55 는 기록해두고 사출 자료분석에만 … q1:v58 무시 … 중량(kg) = spoon-ps / nose cone-pp / case-pp / barrel-pp / holder-hdpe / core-ldpe … ps/pp/hdpe/ldpe 일별 월별 년별 사용량만 따로 표시" · 질문 4개의 답 = 현장 재고에도 넣기 · Dial barrel BR 계열 · 생산 관리 + 종합 현황 · nose cone · holder · case 도 맞추기)**:
  - 인식기 `foreman-inj` (xl.js, 22차 전 이름 inj-daily — 수량은 이제 수량 칸, 출처 foreman, `“` 는 윗줄 값, 색은 꼬리말 · LT · 한 글자 오타까지): 머리글 줄 (첫 12행, 호기 · 종류품명 · 중량수량) 의 칸 이름으로 칸을 찾음 (Q 칸 ~ 오른쪽 요약은 읽지 않음). 날짜 A1. 호기가 숫자인 줄만 (합계 · 주간 · 야간 줄 빼기), 중량수량 · 중량이 둘 다 0 이면 생산 없음. 줄 = 사출 · 출처 daily-report · 조 = 호기 다음 칸 (DAY/NIGHT) · 설비번호 = 호기 · 설비명 = 톤수 칸 (기계 모델) · 품목군 = 종류품명 (첫 글자 대문자 + `ERP.normDiv`) · 부품 = 품명 · 품명/색상 = 색상명 · 가동(분) = 가동시간 × 60 · 캐비티 · 캐비티2 (`cavity2`) · CT · 사출시간 (`inj_time`) · Shot수 · 수량 (`shot_qty` = Shot × 캐비티2) · 수리현황 → 비고 · 중량(kg) → 중량 · 원료 kg (`raw_kg`, 원료 = 부품별 `RAW_OF_INJ`) · 양품 = 중량수량 (반올림 — 파일 칸이 '중량 ÷ 개당 g' 수식이라 소수).
  - 재고 품목 `INV.injItem(부품, 품목군, 색)` (inv.js): 단계 = `PART_OF_INJ` (+ CASE → WIP03), 계열 = `INV.lineOfDiv`, 품목 이름 = 색 (같은 색이 여럿이면 Dial barrel 은 품목코드 BR…). 색 칸이 비었거나 원료 이름이면 색 없는 부품만 (이름에 계열 · 부품 단어 → 부품 이름 그대로 → 그 계열 하나뿐 — Pencil holder → PH, Mini holder → MH, Mini · Dial spoon → MS · RSP, Pencil case → case). 맞추면 `item` · `code` = 그 품목 → 현장 실사일 다음 날부터 생산 입고 (원료는 빼지 않음 — 11차). 못 맞추면 `code` 를 비움 — 부품 이름의 일반 품목 (10-27 ERP CODE '일보만 → 새 품목' 의 Barrel · Spoon · Nose cone · Holder) 으로 들어가지 않고 해결할 항목 ('INJ|품목군|부품'). 미리보기 알림에 줄마다 까닭 (품목에 없는 색 · 색 칸이 원료 이름 · 같은 색이 여러 개 · 품목 단계를 모르는 부품 · 색 없음), 원료를 모르는 부품.
  - 이 PC 10-27 사출 일보 (사본): 26줄 · 맞춘 19줄 (BR08 · BR15 · BR12 · BR10 · BR06 · BM42 · BM03 · BM14 · MS · RSP · PH · MH) · 못 맞춘 7줄 (Pencil barrel 색 PP 3 · Pencil spoon AQUAGREEN · TAN · Pencil nose cone BLACK · BROWN). 현장 재고 사출 4,417,270 → 5,264,458 (+ 맞춘 줄 중량수량 847,188), 마이너스 49 → 48.
  - 원재료 사용량 (`C.rawUse` · `C.rawTable`, calc.js): 사출 줄의 원료 kg — 원료 = PS (GPPS · HIPS 도) · PP · HDPE · LDPE. 생산 관리 탭 `raw` '원재료 사용량' (일별 = 한 달 1일 ~ 마지막 입력일 · 월별 = 1 ~ 12월 · 년별 = 연도, 가로 = 기간 · 세로 = 원료 + 합계, 엑셀) · 종합 현황 위젯 `raw_use` (같은 표 `ERP.rawTableEl`, 보기 일 · 월 · 년). 원부자재 재고와는 상관없음.
  - 품목군 이름 `ERP.normDiv` (schema.js, 사용자 "Regular 는 Dial 로 바꾼다. 명칭이 Dial Mini 이면 Mini / Dial이나 Regular 이면 Dial"): Regular · regular · Dail · dial → Dial, Dial Mini · Mini Dial → Mini (대소문자 · 띄어쓰기 무시). `ERP.fillDiv` 가 품목군 정리 + 공정 품목군 (1.13.13) — 현장 일일 생산일보 · 사출 생산일보 · 누적 이력 (`fixDiv`) · ERP 일보 양식 · 일보 입력. 생산관리 파일의 수주 품목군 (kind goods) 도. 품목군 고르기 목록 (`DIVS`) 에서 Regular 뺌. 품목 이름의 REGULAR · ERP CODE 계열 REG 는 품목군이 아니라 그대로. 이 PC 실제 자료: 사출 누적 이력 221줄 (Regular 87 · regular 24 · dial 110) → Dial (1.13.15 Release 뒤 따로, `08_erp_code/scripts/div_dial.js` — 이름 규칙이 바꾸는 줄만, mini · pencil 같은 소문자는 규칙 밖이라 그대로).
  - 시험: `npm run test:v17` 7-12 · 7-13장.
- **공정도 여러 개 고르기 (1.13.14, 사용자 "생산 관리 조립 보는것을 내가 중복선택해서 볼수있게 바꾼다. 품목군 선택이나. 공정별 선택은 전부 선택해서 볼수있게 한다")**: 생산 관리 일별 · 월별 탭의 공정 = 체크 (`.pprocs` — 전체 + 공정 설정의 공정들, 비면 모든 공정, 처음은 조립, 순서는 공정 설정 순). 탭 상태 `st.procs` (예전 `st.proc` 는 읽어서 바꿈). `C.rowsBetween` · `C.prodDivs` · `C.prodDivsShown` 은 공정 하나 (글자) 또는 여러 개 (배열) — `C.procPass` · `C.procKey` (하나면 예전 열쇠 그대로, 여러 개면 'ASM,WRP'). 품목군 고르기는 공정 묶음마다 저장 (두 탭이 같이 씀). 이름: 공정 하나 → '월 조립 생산량' · 탭 '일별 조립 생산량', 여러 개 → '월 생산량 (조립 · 종이 권취)' · 탭 '일별 생산량', 모든 공정 → '월 총 생산량 (pcs 환산)'. 수량 = 양품 pcs (포장은 pcs 환산 — 예전 '공정: 전체' 와 같음).
  - 종합 현황 `asm_daily` · `asm_monthly` 위젯 ⚙ 의 공정도 체크 (`procOpt` multi, 값 = 배열, 예전 글자 하나도 읽음 — 위젯 설정 대화상자의 체크는 글자 값을 [값] 으로). 공정을 바꾸면 품목군 목록도 그 공정들의 것. `ERP.prodByMonth(p, year, divs)` 의 p 는 공정 하나 (휴대폰 요약) 또는 공정 열쇠 배열. 공정 하나가 세트 공정이면 세트, 아니면 pcs 환산.
  - 그대로: 일보 조회의 공정 · 품목군 고르기 (목록 거르기 — 1.13.8 때도 그대로), 공정 실적 숫자 카드 (`kpi_proc` · `kpi_proc_month` — 숫자 하나), 현장 재고 위젯, 휴대폰 요약 (조립).
  - 시험: `npm run test:v17` 7-11장 (7-3장 · v15 의 공정 고르기도 체크로).
- **종이 권취 일보의 품목군 = Glass (1.13.13, 사용자 "생산 관리에 종이 권취 공정의 품목군은 Glass 이다. 수정하고 구글연동자료도 수정해줘 전부다")**: 현장 일일 생산일보 (Quấn giấy) 에는 품목군 칸이 없어 일보로 올린 줄은 품목군이 비었다 (누적 이력의 권취 2,611줄은 이미 Glass). `ERP.fillDiv(r)` (schema.js, `PROC_DIV = { WRP: 'Glass' }`) — 일보 줄의 품목군이 비었을 때만 공정의 품목군을 채운다: 현장 일일 생산일보 (`daily`) · 누적 이력 (`hist`) · ERP 일보 양식 (`erp-daily`) · 일보 입력 (설비 마스터 품목군 다음). 다른 공정은 정해진 품목군이 없어 그대로 (포장 · 조립 · 스탬핑의 빈 품목군은 사용자가 말하지 않아 손대지 않음).
  - 실제 ERP (2026-10-28): 권취 일보 83줄 (10-20 ~ 10-24, 일일 생산일보) → Glass (`08_erp_code/scripts/wrp_glass.js` — 사본으로 먼저 비교, 백업 `05_backup/ERP_data_before_wrp_glass_2026-10-28/`). 재고 계산 · 해결할 항목 · 마이너스 그대로 (품목군은 코드 연결 표 (0줄) 와 부품 추정에만 쓰이고 권취 줄은 결과가 같음), 생산 관리 권취 2026 = Glass 하나. 구글 공유 · 구글 시트 표 ('생산 일보' 탭) 도 Glass.
  - 시험: `npm run test:v17` 7-10장.
- 시험: `npm run test:v15` 165개 + GitHub Actions "자동 업데이트 시험 (Windows)" (`tools/update_e2e.js` — 실제 설치 프로그램 · Electron) + v14 · v13 · v12 · v11 · v9 · v8 · v7 · assistant.

### 2-15. 16차: 해외 주문 품목 — 자재구매 파일 · 리드타임 (v1.11.0, 2026-10-21)
자세한 요청 · 결정은 `docs/PROMPT_v16_BUY.md`, 작업 기록은 `docs/history/v16_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **자재구매 파일 = 해외 주문 품목 목록 · 안전재고 · 주문의 기준**: 인식기 `buy_list` (머리 Item Code · Safety stock · Inventory). 품목 `buy` · `buy_cat` · `name_kr` · `buy_ord` · `buy_unit` · `buy_inv`(파일 재고) — 파일에 없는 품목은 `buy` 를 끈다. 안전재고는 단위가 같으면 `safety`, 다르면 `buy_safety`. 없는 코드는 파일 이름 · 단위로 새 품목 (`src: 'buy'`, kg → RM, 그 밖 SM).
- **주문 `buy_orders`**: 주문일 칸 = 그 날 주문, 입고예정 칸 = `kind: 'inc'` (주문일 칸과 따로 — 파일의 Total = Inventory + 입고예정 + 주문일 칸). 다시 올리면 파일에 있는 주문일 · 품목의 입고 대기 주문과 입고예정은 파일 값, 입고 완료 · 파일에 없는 날짜는 그대로. **입고 완료는 합계에서 빼기만** (재고는 창고 입출고장 · 수불 — 두 번 세지 않음).
- **원부자재 재고 → 해외 주문 탭** (`ERP.buyTab`, 버튼 "해외 주문 품목만 N"): 칸 순서는 파일과 같게 (구분 … 평균) + 리드타임 · 도착 예정 · 상태 · 권장 주문량. 재고 = ERP 원부자재 재고 (단위가 다르면 개당 kg), 파일 재고와 다르면 "파일 …". 월 사용량 = 창고 출고(OUT · 창고 → 공장 이동) 지난 12달 ~ 지난달.
- **리드타임**: 품목 `lead_days` 또는 기본 `buyLead` (사용자가 정함, 비면 리드타임 없이). 주문 필요 = 합계 − 월 평균 ÷ 30 × 리드타임 < 안전재고, 권장 = 안전재고 + 리드타임 동안 쓸 양 − 합계 (kg 품목은 개당 kg 단위로 올림).
- 발주 필요 목록은 해외 주문 품목을 빼고 안내한다 (해외 주문 탭에서 따로).
- **재고 = 자재구매 파일의 재고 (1.11.1, 사용자 2026-10-21 "H열(Inventory) 값이 맞다")**: 올리면 `buy_stock` 이 파일 날짜의 ERP 재고와 H열의 차이를 조정(ADJ · 창고 · `src: 'buy'` · "자재구매 파일 재고 맞춤")으로 넣는다. 같은 날짜 파일을 다시 올리면 그 날의 이 조정만 다시 계산 (늘지 않음), 창고 입출고장을 다시 올려도 그대로.
- **같은 코드 · 다른 구분 = 따로 관리하는 재고 (1.11.2, 사용자: BIC 업체 요청으로 창고를 나눠 원료를 따로 관리)**: 자재구매 파일의 첫 줄은 ERP 품목, 같은 코드의 다른 구분 줄은 `buy_pools` (재고 = 파일 값, 안전재고 · 리드타임 따로), 주문은 `buy_orders.pool`. 재고 맞춤은 첫 줄만. 같은 구분 두 번은 첫 줄. 해외 주문 탭의 줄 열쇠 = 코드 + 구분 (`r.key`).
- **주문 파일은 ERP 가 만든다 (1.11.3, 사용자 2026-10-21)**: 권장 주문량 = 안전재고 + 리드타임 동안 쓸 양 − 합계를 **주문 단위**로 올림 (품목별 `buy_step` · pool `step`, 없으면 안전재고 자릿수 `ERP.buy.stepOf` — 백 단위 100, 천 단위 1,000 …). [주문 파일 만들기] = 이번 주문일 칸에 권장 주문량을 넣고 자재구매 파일과 같은 서식의 엑셀 (`ERP.buy.orderBook`: 시트 · 제목 · Author(`meta.buyHead`) · Date · 4행 머리 · Total 수식, 다시 올리면 인식). 따로 관리 재고는 표에서 고치고 입고 완료가 그 재고에 더한다.
- **권장 주문량 = 수주 MRP (1.14.1, 사용자 2026-11-03 "발주 주문량은 수주관리에 들어있는 오더를 만들량을 mrp로 계산해서 부족한거 전부 주문할수있게 해줘")**: 수주에 쓰는 품목 (생산 계획 `ERP.plan.run(scope).mats` 에 필요량이 있는 품목, 따로 관리 재고 줄은 빼고) = **진행 중 수주를 만들 양 (MRP, 파일 단위 `B.toBuy`) + 안전재고 − 합계** 를 주문 단위로 올림 → 그보다 합계가 적으면 주문 필요. 수주에 안 쓰는 품목 · 단위를 못 바꾸는 품목 · 따로 관리 재고는 예전처럼 (안전재고 + 리드타임 동안 쓸 양 − 합계). 수주 범위 = 설정 `buyMrpScope` ('all' PO미정 포함 기본 · 'firm' 확정 PO 만, 모든 PC 같음, 해외 주문 탭 위에서 고름). 표에 "수주 필요 (MRP)" 칸 (상태 바로 앞, 처음 모자라는 수주 · 필요한 날은 칸 설명). [권장 주문량 넣기] · [주문 파일 만들기] 는 주문 필요 품목 전부.
- **주문 파일 칸 (1.14.1, 사용자 "자재구매 파일 만들때 F줄 safety stock/ L줄 kg/month~ P줄 Average 는 삭제해줘")**: ERP 가 만드는 주문 파일에는 Safety stock · kg/month · ea/month · Max · Min · Average 칸이 없다 → B Category · C Item Code · D Item Name · E Item Name Kr · F Unit · G Inventory · H 입고예정 · I~ 주문일 · Total (= SUM(G:마지막 주문일)). 자재구매 파일 인식 (`buy_list`) 은 Item Code · Inventory + (Safety stock 또는 입고예정 · Total) 머리 — 만든 파일을 다시 올려도 인식 (안전재고가 없으면 ERP 값 그대로). 해외 주문 탭의 표는 예전 칸 그대로 (안전재고 · 월 사용량 보임).
- **현장 재고 위 칸 = 공정별 · 대분류 현재 재고 (1.11.4, 사용자 2026-10-21)**: 단계 카드 대신 `INV.procOfStage` (단계의 공정) × 제품군을 일보 품목군 이름으로 (`INV.LINE_DIV`: MINI Mini · REG Dial · PEN Pencil · CPC Click pencil · GLA Glass · MARKER Marker), 색깔 구분 없는 재고 합 (단위가 다르면 나눔). 원부자재 재고는 단계 카드 그대로. 생산 관리 일보 조회에 PO 번호 + 수주 보기 (`ERP.openPo`). → 1.12.0 (17차) 에서 이 칸은 피벗 표로 바뀜 (2-16).
- **다시 올려도 ERP 에서 넣은 값은 그대로 (1.11.5)**: 자재구매 파일의 주문일 · 입고예정 칸은 `src: 'file'` 주문만 바꾸거나 지운다 (ERP 주문은 그대로), 안전재고는 처음 목록에 들어올 때 · 비어 있을 때만 파일 값, 따로 관리 재고의 안전재고는 그대로 · 재고는 파일 날짜가 더 새것일 때만. 실제 ERP 자료에 무엇을 다시 올리기 전에는 사용자가 그동안 바꾼 것과 비교한다 (2026-10-21 사고).
- 시험: `npm run test:v16` 84개 + v15 · v14 · v13 · v12 · v11 · v9 · v8 · v7 · assistant.

### 2-16. 17차: 현장 재고 피벗 표 · 포장 누계 pcs · 지난달 값 · 기본 배치 · 위젯 품목군 · 원재료 환산 · 포장 차감 · MRP 세트 환산 (v1.12.0 ~ 1.12.5 · 1.13.6 · 1.13.9 · 1.13.10 · 1.13.18, 2026-10-22 · 26 · 27 · 30)
자세한 요청 · 결정은 `docs/PROMPT_v17_PIVOT.md`, 작업 기록은 `docs/history/v17_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **(1.15.0 에서 바뀜 → 2-19)** 아래 피벗 표 (공정 여러 개를 품목군 한 칸에 더함) 는 버렸다 — 현장 재고 위 = 공정 카드. 아래는 그때의 기록.
- **현장 재고 위 = 피벗 표 목록** (`app/js/pivot.js` `ERP.floorPivot`, 사용자 2026-10-22 "두번째사진(월별 조립 생산량) 형태로 조립부분만 … 다른공정들은 커스텀마이징 … 엑셀 피벗테이블처럼"):
  - 기본 표 = 조립 · 품목군 | 현재 재고.
  - 표마다 공정 · 품목군 거르기, 행 (품목군 · 공정 · 단계 · 품목), 열 (없음 = 현재 재고 한 칸 · 공정 · 품목군 · 단계), 범위, 제목, 재고 0 줄을 고른다.
  - 저장은 설정 `floorPivots` (모든 PC 같음). 연도 · 설정 열림은 화면 상태다.
  - 1.11.4 의 공정별 · 대분류 칸은 없앴다. 품목군 이름 (`INV.lineDivName`) · 공정 (`INV.procOfStage`) 은 1.11.4 와 같다.
- **값은 현재 재고만 (1.12.1, 사용자 "현재 재고잖아 월별은 필요없어 현재재고만 보여주면된다")**: `INV.rows()` — 아래 품목 표와 같은 계산. 월 열 · 연도 단추는 없다 (1.12.0 에 저장한 `cols: 'month'` 는 현재 재고 한 칸으로 읽음).
  - 공정 · 품목군 · 단계 열에는 줄 합계 열이 있다. 현재 재고 한 칸 표는 좁은 카드로, 여러 공정 표가 한 줄에 나란히.
- **단위가 섞이면 줄 · 합계를 단위별로** 나눈다 (포장 SET · CT). 재고 0 줄은 숨긴다 (설정으로 보기).
- 칸을 누르면 아래 품목 표를 `stk_floor.proc · line · stage` 로 거른다. 품목 줄은 수불부로 간다.
- **종합 현황 위젯 `floor_stock` (1.12.2, 사용자 "종합 현황에 이거 추가할수있게 해줘")**: "현장 재고 (공정별 현재 재고)" — 같은 피벗 계산 · 표, 가로 1칸, 여러 개, ⚙ 공정 (기본 조립) · 행 · 열, 칸을 누르면 현장 재고 (`ERP.pivot.pick`). 기본 배치에는 넣지 않는다 (사용자가 "+ 위젯 추가" 에서).
- **원재료 환산 (1.13.9, 사용자 "현장재고를 원재료로 환산했을때 원재료별로 얼마인지 조립재고 오른쪽에 표시")**: 현장 재고 피벗 표들 오른쪽 (기본 = 조립 재고 표 하나 → 바로 오른쪽) 에 `.fraw-card` — 현장 재고 (창고+공장, 모든 공정, 재고 > 0) 를 공정마다 `ERP.mrp(…, { gross: true })` (재고를 빼지 않는 총량, MRP 소요량과 같은 BOM 풀이) 로 원료 (RM) 까지 푼 양. 원재료 · 합계 · 공정별 (원료가 나온 공정만), 많은 순, 단위별 합계 줄, 엑셀, "BOM 없음 N개". 종합 현황 위젯 `floor_raw` ("+ 위젯 추가", 기본 배치에는 없음).
- **MRP 진행 중 수주에서 가져오기 (1.13.9, 사용자 "하나하나 클릭하는게 힘들다. 한번에 전체클릭할수있는 버튼 엑셀처럼 … 진행 … 몇프로 … 진행안된거만 … 진행중인것도 포함할건지 선택")**: 창 위 [전체 선택] (엑셀의 모두 선택 — 반쯤이면 indeterminate) · 범위 [진행 전만 (n) | 진행 중 포함 (n)] (설정 `mrpPoScope`, 기본 진행 중 포함) · 고른 수주 수 · 남은 set. 줄마다 진행 전 / 진행 중 칩 + 진행 막대 "% · 포장/주문 set" (수주 관리와 같은 포장 진행률, 납기 경과는 빨간 막대). 진행 전 = 포장 0.
- **MRP 세트 · 카톤 환산 · 수주는 한 번만 (1.13.18, 사용자 점검 "bom을 초기에넣고 중간에넣고 몇번넣어서 혹시 중복계산되는건없는지 수주에 마춰서 아이템별 set개수가 bom과 맞는지")**:
  - 사용자 구성 (`bom_lines`) 의 단위: `ERP.mrpUnits(code)` = 결과 품목 1개 안의 세트 (단계 SG) · 조립 색연필 (WIP · WIP55) 수 (그 품목에서 멈춤 — 세트 안의 세트는 겉 세트만). ERP 단계 (stage · ERP CODE) 가 있는 품목만 센다 — BOM 설정에서 유형만 정한 반제품 (유형 → 단계 WIP) 은 세지 않아 직접 만든 다단계 BOM 은 예전처럼 개수 그대로.
  - set = 세트 수로 나눔 (수주 품번은 카톤 BOM = 카톤 1 + 세트 ×12 → 카톤 수), pcs = 색연필 수로 나눔, ea = 그대로. 세트 없는 낱개 카톤 (색연필 ×1000) 의 set 은 개수 그대로 + 해석 칸 알림. 해석 칸 "= 10개 (1개 = 12 set)" (`info.units` · `conv`), 비슷한 품번 BOM 을 쓰면 알림 (`info.alt`). 예전에는 수주 set 을 카톤 개수로 풀어 카톤당 세트 수만큼 (4 ~ 30배) 부풀었다.
  - 현장 재고 원재료 환산 (`pivot.js`) 은 재고 수량 (품목 단위) 그대로라 `unit: 'ea'` 로 넘긴다.
  - 수주에서 온 MRP 줄은 `refs` = { 수주 줄 `_id`: 넣은 수량 } (`ERP.mrpPoLine` · `mergePoLines`): 같은 수주 줄을 다시 넣으면 더하지 않고 지금 남은 수량으로 바꾼다 (품번 · 단위가 달라도 한 줄에만), 손으로 고친 차이는 남긴다. 가져오기 창은 끝난 수주 (완료 · 취소 · 보류 · 다 포장 · 지움) 를 빼고, 이미 넣은 줄에 "MRP 에 있음". 예전에 가져온 줄 (`ref` 만) 은 같은 품번 · 단위를 넣으면 새로 채운다 (알림). 낱개 카톤 BOM 은 수주 pcs ÷ set 비율로 pcs.
  - 수주 화면 MRP 단추 (품번 줄 · 전체 품번) 도 `refs` 로 — 같은 품번의 여러 PO 를 합친다 (예전: 같은 품번은 큰 값 하나만). 품번은 수주 품번 그대로 (비슷한 품번 BOM 은 MRP 가 찾아 알림). refs 없는 줄 (AI 비서) 은 예전처럼 큰 값.
- **위젯 품목군 고르기 (1.13.6, 사용자 "조립재고 품목군을 중복선택해서 표시하고 싶은거만 표시하게 해줘 너 맘대로하지말고 제발")**: `floor_stock` ⚙ 의 품목군 체크 (전체 + 그 공정에 있는 품목군) → 고른 품목군 줄만, 합계도 고른 것만, 비면 전체. 위젯 `o.divs` (PC 마다 따로 — `dash`). 제목 · 공정 · 행 · 열 · 기본 배치는 그대로 (요청한 것만 바꿈).
- **이번 달 포장 누계 = pcs (1.12.3, 사용자 "pcs로 표시해줘 세트가 아니고")**: `kpi_pck_month` = 포장 일보 pcs 칸(`ok_ea`) 합 (`ctx.pckPcs`), 전월 동기 대비도 pcs. pcs 가 비었거나 0 인 줄은 세트를 pcs 로 세지 않고 "pcs 없는 일보 N줄 (M세트) 빠짐" 으로 알린다. 휴대폰 요약 `pckMonth.ea · prevEa` · Code.gs 도 pcs. 기준일 포장 실적은 세트 그대로.
- **숫자 카드 아래 지난달 값 (1.12.4, 사용자 "따로 칸을 만들라는 말이 아니다. 같은칸 공간 남는거에")**: 이번 달 포장 누계 · 신규 수주 · 수주량(Checking) 카드 안 맨 아래(`withLast` · `.kpi-prev`)에 지난달 (1일 ~ 말일) 값. 새 위젯을 만들지 않는다.
- **종합 현황 기본 배치 = 사용자 배치 (1.12.5, 사용자 "이순서대로 하고 이게 기본세팅이야")**: 이번 달 포장 누계 · 신규 수주 · 수주량 · 조립 재고 (한 줄) → 월별 수주량 (차트 · 4칸) · 공정별 실적 (4칸) · 월별 조립 생산량 (조립 · 차트 · 4칸). 안전재고 미달 · 일별 조립 등 예전 기본 위젯은 "+ 위젯 추가" 에서. 15차의 "기본 배치에서 asm_daily 다음" 은 예전 기본 배치 이야기다. 기본 배치를 다시 바꾸려면 사용자에게 묻는다.
- **박스 포장의 SG 는 차감하지 않음 (1.13.9, ERP CODE 만들기 — 사용자 "SG · FG 로 넣기")**: `INV.postRows` — 포장 (set 공정) 일보 줄의 BOM 자식이 SG 이고 그 SG 를 일보가 직접 만든 적이 없으면 (`madeSG`) 차감하지 않고 `diag.setPass` (SG → 일보 줄 · 포장 set) 에만 남긴다. 포장 일보에는 박스(FG · 또는 완제품 번호로 적힌 카톤 SM) 코드만 적히고 SG 는 같은 포장에서 바로 박스로 들어가기 때문 — 빼면 SG 가 마이너스만 쌓이고, 카톤 코드 줄 (원부자재 · 단위 PCS) 은 pcs × 박스당 세트로 커진다. 박스 안의 다른 현장 부품 (예: 조립품 ×1000) 은 예전처럼 차감. 생산 반영 탭 3-2 카드 "박스 포장의 세트(SG)는 차감하지 않음 (규칙)".
- **포장한 만큼 조립 재고가 줄어듦 (1.13.10, 사용자 "포장한 만큼 조립 재고가 줄도록 고쳐줘. 먼저 어떻게 바뀌는지 숫자로 보여줘")**: `INV.postRows` — 포장 (set 공정) 줄의 박스 BOM 에서 일보가 만든 적 없는 세트 (SG) 는 빼지 않고 (`diag.setPass`), 그 세트의 BOM (`bomOf(sg, 'PCK')` — ECOUNT BOM 또는 세트 구성) 안의 현장 부품 (조립품) 을 포장 set × BOM 수량 만큼 뺀다 (USE 행에 `via` = 세트 코드, `parent` = 박스 코드). 박스에 세트가 여러 가지면 포장 set 을 박스 BOM 의 세트 수량 비율로 나눔. 원부자재 · 없는 코드 · 세트 안의 세트는 빼지 않음 (진단), 세트 BOM 이 없으면 `diag.sgNoBom`. 현장 실사일까지의 포장은 세지 않음 (조립품은 실사 수량에 이미 빠져 있음 — setPass 에도 안 셈). 박스 수를 모르는 줄 (CT 인데 CT당 set · 일보 CT 없음 = `noConv`) 도 set 으로 셀 수 있는 차감 (세트 펼침 · 세트 구성 BOM 의 'set' 기준) 은 한다 — 박스 입고 (PROD) 와 박스 수가 필요한 'main' 기준 자식만 못 함. 생산 반영 탭 3-2 카드 제목 "박스 포장: 세트(SG) 대신 세트 안의 조립품을 뺌 (규칙)" + 칸 "뺀 조립품 (pcs)". 이 PC 자료 (10-27): 10-21 ~ 10-23 포장 10줄 52,800 set → 조립 −652,200 pcs = 일보 pcs 합과 같음.
- 시험: `npm run test:v17` 240개 (7-3장 = 1.13.8 품목군 여러 개 · 7-4 · 7-5 · 7-6장 = 1.13.9 원재료 환산 · 수주 가져오기 · 박스 포장의 SG · 7-7장 = 1.13.10 포장한 만큼 조립 재고 · 7-15장 = 1.13.18 MRP 세트 환산 · 수주 한 번만 · 7-16장 = 1.13.19 PO미정 · 7-17장 = 1.13.20 생산관리 파일 다시 올리기) + v16 · v15 · v14 · v13 · v12 · v11 · v9 · v8 · v7 · assistant.

### 2-17. 18차: 여러 PC 자료 공유 — 구글 드라이브 (v1.13.0 ~ 1.13.17, 2026-10-22 ~ 29)
자세한 요청 · 결정은 `docs/PROMPT_v18_CLOUD.md`, 작업 기록은 `docs/history/v18_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **PC 마다 설치한 ERP 끼리 자료 공유 = 구글 드라이브** (사용자 2026-10-22 "직원이 입력하고 자료입력한게 업데이트 되야하는데 … 구글시트.드라이브 연동해야돼"):
  - ERP 서버 `cloudsync.js` 가 표마다 구글 쪽 저장 번호를 보고 바뀐 표만 주고받는다 (30초마다 · 저장 뒤 3초 · 끄기 전). 화면이 아니라 서버가 한다.
  - 구글 쪽 = `google/Code.gs` 5판: 표마다 드라이브 파일 하나 (`ColorPencil ERP Data/<표>.json.gz.b64`) · 스크립트 속성 `T_<표>` · 저장소 이름표 `CLOUD_ID` · `cloud_info / cloud_get / cloud_put` (번호가 같을 때만 씀).
  - 합치기는 화면 db.js 와 같은 3-way merge (행 `_id` · 지문). 둘 다 고친 행은 나중에 맞춘 PC 내용.
  - 직원 여러 명이 각자 설치해 입력 · 업로드한다 (사용자 1.13.1 "지원여러명이서 입력하고 사용하는거다"). PC 대수 제한 없음 — 그래서 `cloud_info` 의 답은 스크립트 캐시 (10분, 잠금 안에서만 채움 · 바꿈) 에서 준다. 스크립트 속성 (하루 5만 번) 을 30초 물음에 쓰지 않는다.
- **이 PC 에만 두는 설정 = `cloudsync.js` `LOCAL_META`**: `gUrl` · `gToken` · `mobileOn` · `ai*` · `dash` · `dashAsmMonthly` · `numFmt` · `mrpLines` · `cloud*`. 새 설정 항목을 만들 때 PC 마다 달라야 하면 여기에 더한다 (아니면 모든 PC 같음).
- **처음 연결**: 사장님 PC 올리기 (`upload`), 직원 PC 구글 자료로 (`replace`, 이 PC 자료는 `cloud_backup` 에 먼저), 이 PC 에만 있는 행 더하기 (`merge`, 미리 보기), 덮어쓰기 (`overwrite`), 다시 켜기 (`resume`). 연결 · 끄기 · 코드는 ERP 가 실행 중인 PC 에서만.
- **Apps Script 주소는 사용자가 만든다** (구글 로그인 · 권한 승인). ERP 는 키를 넣은 코드 ([Apps Script 코드 복사]) 와 순서를 준다. 키 · 연결 코드 (`ERPC1.…`) 는 저장소에 올리지 않는다.
- 다른 PC 가 많이 지워 표가 절반 아래로 줄면 쓰기 전에 `cloud_backup` 에 복사한다. 깨진 표 파일은 빈 표로 보지 않는다. 자료를 통째로 바꾸는 버튼은 공유 중이면 경고한다.
- 휴대폰 보기는 같은 웹 앱 주소 (5판에 4판 기능 그대로). 요약은 휴대폰 보기를 켠 PC 가 보낸다.
- **구글 시트 = 공유 자료 보기 (1.13.2, Code.gs 6판)**: 그 Apps Script 의 구글 시트에 표마다 탭 (탭 이름 · 머리글 · 열 순서 = 화면, schema.js `ko`) + 맨 앞 "ERP 자료 안내". 자료를 고치는 곳은 ERP — 탭은 경고만 보호, 시트에서 고친 것은 다음 갱신 때 덮어쓴다.
  - 저장 (`cloud_put`) 과 시트 쓰기 (`cloud_sheet`) 는 따로다. 저장 응답 · 30초 판 · 끄기 전 보내기가 시트를 기다리면 안 된다 (큰 표는 수십 초). 보낸 뒤 20초 모아서 한 번, 뒤처진 지 1분이면 다른 PC 가 대신, [구글 시트 다시 쓰기] 는 바로.
  - 글자 열은 텍스트 서식 (코드 · 날짜가 바뀌지 않게), `=` 로 시작하는 글자는 `'` 를 붙여 수식이 되지 않게. 한 표의 오류는 그 표만 (같은 번호로 되풀이하지 않음). 5판 · 시트 없는 스크립트는 부르지 않고 안내.
  - 새 표 · 새 칸은 schema.js 에 넣으면 시트 탭 · 머리글에도 저절로 들어간다 (화면에 없는 칸은 칸 이름 그대로, `_` 로 시작하는 칸은 빠짐).
- **비밀 키 · 잠금 (1.13.3, 코드 검토 — 사용자 "보안·동작 오류부터 고쳤줘. 재현 시험을 먼저 만들고")**:
  - 구글 비밀 키 (`gToken`) 는 AI 키처럼 ERP 가 실행 중인 PC 밖으로 보내지 않는다 — 사내망의 다른 PC 브라우저에는 설정 답에서 빼고 (`server.js` `metaFor`), 그 브라우저는 `gUrl` · `gToken` 을 바꾸지 못한다 (`OWNER_META`). 그 브라우저의 구글 요청은 서버가 키를 넣되 연결된 웹 앱 주소로만. 새 비밀 설정을 만들면 `SECRET_META` · `OWNER_META` 에 더한다.
  - 덮어쓰기는 구글에만 있는 표 (이 ERP 가 아는 표) 도 빈 표로. 모르는 표 (새 판 ERP 의 표) 는 그대로.
  - 휴대폰 보기는 비밀번호 대신 휴대폰마다 열쇠를 기억하고, 비밀번호 잠금 (10번 · 10분) 은 기억해 둔 휴대폰을 막지 않는다 (누가 일부러 틀려 모두를 막지 못하게). 비밀번호를 바꾸면 열쇠도 모두 지운다.
  - Apps Script 속성 값은 9KB (UTF-8 바이트) 까지 — 글자 수로 재지 않는다. 덧붙이는 정보 (탭 이름 · 머리글) 를 못 써도 자료 저장은 실패하지 않게.
  - 실패한 [구글 시트 다시 쓰기] 는 버리지 않고 기다린 뒤 다시.
- **합치기 코드 하나 (1.13.4, 사용자 "남은 정리 항목 3개도 고쳐줘")**: 행 합치기 (3-way merge) · 행 지문 · `_id` 맞추기는 `app/js/merge.js` 하나 — 화면 `db.js` 와 서버 `cloudsync.js` 가 같이 쓴다. 규칙을 바꿀 때는 여기만. 같은 `_id` 두 행은 화면 · 서버 모두 `_id~순번`, 양쪽에 새로 생긴 같은 `_id` 는 겹침으로 세지 않는다.
- 서버가 화면에 그대로 보내는 오류 글은 한국어 / 베트남어 (`server.js` `ONLY_HERE` 등). 저장마다 백업 폴더 · 표 폴더를 훑지 않는다 (하루 백업 · 정리는 그날 처음 한 번, 공유의 `pending` 은 저장 번호로).
- **접속 중인 PC (1.13.17, Code.gs 8판, 사용자 "여기에 공유중인 pc 이름 표기할수있어? 접속되있는 pc 들")**: ERP 는 판마다 묻는 `cloud_info` 에 PC 이름 (`os.hostname`) 을 붙이고, 8판은 PC 마다 마지막으로 물은 시각을 **스크립트 캐시** (`CLOUD_PCS`, 하루 · 50대) 에 둬 `pcs` 로 돌려준다 — 30초 물음에 스크립트 속성을 쓰지 않는 규칙 (1.13.1) 그대로. 상태 `pcs` {at, list, senders}, 몇 분 전 (`ago`) 은 구글 시계로 잰다 (PC 시계가 틀려도 맞음). 화면: 3분 안 = 접속 중, 이 PC = "(이 PC)", 공유 카드 · 설정 카드. 8판이 아니면 표마다 보낸 PC 와 8판 안내 (1.13.3 의 6판 → 7판 안내를 대신함). 자세한 것: `docs/PROMPT_v18_CLOUD.md` 2-15.
- 설치형: `cloudsync.js` · `google/**` 가 app.asar 에 들어간다 (`build.files`).
- 시험: `npm run test:v18` 205개 + v17 · v16 · v15 · v14 · v13 · v12 · v11 · v9 · v8 · v7 · assistant.

### 2-18. 19차: 생산 계획 — 수주 대비 공정별 일 · 끝나는 날 · 모자랄 자재 (v1.14.0, 2026-11-03)
자세한 요청 · 결정은 `docs/PROMPT_v19_PLAN.md`, 작업 기록은 `docs/history/v19_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **메뉴 생산 계획** (`#/plan`, `app/js/p_plan.js`, 수주 관리와 생산 관리 사이 — 12차 규칙 "생산 관리 다음은 품목 · 현장 재고 · 원부자재 재고" 그대로, 사용자 2026-11-03 "생산 케파나 인원등 수주대비 언제 작업이 끝나고 뭐가 얼마나 필요할지 ai비서가 생산관리를 하게 …" → "네, 만들어 줘"). 계산은 `app/js/plan.js` (`ERP.plan`) 하나 — 화면 · AI 비서 `production_plan` · 엑셀이 같은 숫자.
- **대강의 능력 계획**: 진행 중 수주 (`C.orders` · `C.isOpen` · 남은 set > 0) 를 납기 순 → 사용자 구성 BOM (`bom_lines`) 을 풀어 공정별 일 → 공정 사이 기다리는 날 → 포장 → 출고 가능일. 줄 비고 = 자식을 만드는 공정 (사출 · 리필 · 조립 · 권취 · 포장 · 원료). 현장 재고 (반제품(세미) 재고 → 현재고, 원부자재 아님) 는 납기 이른 수주부터 쓰고, 불량률만큼 더 만든다 (÷ (1 − %), 1.14.2 부터 그만큼 아래 부품 · 자재도 — 포장 불량률은 맨 위 품목에서 한 번). 품목별 속도 · 금형 교체 · 설비 배정 · 인원은 아직 보지 않는다 (평균 속도).
  - **끝나는 날 = 하루씩 공정을 같이 돌림 (1.14.2, Codex 검토 2026-11-04 → 사용자 "네, 고쳐서 올려 줘")**: 날마다 앞 공정부터 (사출 · 리필 → 조립 품목군마다 → 권취 → 포장) 그날 능력을 납기 순으로 나누되, 그 수주의 앞 공정이 기다리는 날 전까지 내준 만큼 (비율) 만 한다 — 앞 공정과 겹쳐 진행하고, 아직 못 하는 수주는 건너뛰어 뒤 수주를 막지 않는다. 다음 공정을 "앞 공정이 끝난 뒤 · 납기 순서 그대로" 로 하면 지나치게 늦어진다 (실제 자료 63/67줄 평균 +25일 — 만들지 말 것). 끝을 정한 공정 = 포장부터 거슬러, 앞 공정이 마지막으로 내준 날에 바로 끝났으면 그 앞 공정. 달력의 공정 조 수 0 = 그날 그 공정은 쉼. 1.14.1 까지는 공정마다 오늘부터 따로 쌓고 max(그 공정, 앞 공정 + 기다림) 이었다 (아직 못 하는 수주의 포장을 먼저 세어 뒤 수주가 늦게 나옴).
- **하루 능력** (1.18.8) = 최근 91일 생산 일보에서 가장 많이 만든 이어진 6일 (`P.BEST_DAYS`, 공장이 일한 날 순서, 쉰 날은 0) 의 하루 평균 × 계획 조 수 ÷ 그 6일의 하루 조 수. 전체 평균 (`logDay` · `famLog`) 은 참고로만. 조립은 품목군별 (`P.fam` = `ERP.normDiv` + 품목 라인 `INV.LINE_DIV` 이름). 기준 자료에 직접 넣은 하루 능력이 이긴다. 포장은 pcs 칸만 (1.12.3).
  - 일보 줄은 계산에서만 정리: 오늘 뒤 날짜 · 똑같은 줄 (날짜 · 공정 · 조 · 설비 · 코드 · 품목군 · 수량 · PO · 출처) 은 빼고, 같은 날 · 공정에 누적 이력이 있으면 그날 일보 · ERP 양식 줄을 뺀다 (엑셀 업로드 규칙과 같음). 몇 줄인지 "확인할 것" 에 알린다 (생산 관리 화면 숫자는 그대로).
  - 일보 실적이 설비 기준 최대 (설비 마스터의 사용 설비 `per_shift` × 조 수) 의 10% 아래면 빨강 (일보가 잘못 들어갔을 수 있음), 3배 위면 노랑.
- **범위**: [PO미정 포함 (기본, 수주 진행과 같음) | 확정 PO 만] (`C.isPoNone`). **판정**: 지연 예상 (출고 가능일 > 납기) · 빠듯함 (여유 0 ~ 6일) · 여유 (7일 이상) · 이미 납기 지남 · 납기 없음 · 계산 못 함 (능력 모름 · 800 근무일 넘음 — 날짜를 지어내지 않음). 대시보드의 "납기 경과" 와 다른 말이다.
- **자재**: 원부자재 잎 (RM · SM · CM · 원료 비고 · 품목에 없는 코드) 을 그 자재를 쓰는 공정이 그 수주를 한 만큼 날마다 쓴다고 보고 (1.14.2), 납기 순으로 쌓은 양이 재고 + 그날까지 도착하는 입고 예정 (해외 주문 `buy_orders` 의 받지 않은 주문, 도착 = eta 또는 주문일 + 리드타임, 따로 관리 재고 주문 제외) 을 넘는 첫날 = 필요한 날 (원료 → 사출 · 리필 기다림만큼 앞, 오늘 전일 수 있음 · 그날 쓰던 수주 = 처음 모자라는 수주), − 리드타임 (품목 `lead_days`, 해외 주문 품목은 기본 `buyLead`) = 발주 마감. 1.14.1 까지는 처음 넘는 수주를 그 공정이 시작하는 날이었다. 조립 자재는 그 자재를 쓰는 조립 품목군의 진행으로 (`by['ASM|품목군']`), 800 근무일 안에 다 못 한 일의 나머지는 마지막 근무일에 쓴다고 본다 (빼먹으면 모자람이 "충분" 으로 보임). 판정 충분 · 리드타임 없음 · 늦음 (지금 발주 → 도착일) · 이번 주 발주 · 여유. 자재 탭의 리드타임 칸은 품목 `lead_days` 를 바꾼다.
  - **자재 구분 (1.15.2, 사용자 2026-11-10 "생산계획에서 자재 모자라는 것만 표시하는건 원자재 부자재 소모품 반제품 이런식으로 선택해서 표시할수있게 해줘")**: `P.matKindOf` = 품목 마스터의 단계 (원부자재 재고 화면과 같은 기준, 품목 마스터에서 고칠 수 있음) — RM 원재료 (= 사용자의 "원자재") · SM 부자재 · CM 소모품 · 반제품 (WIP 단계 · SG) · FG 완제품, 단계 없는 품목은 품목구분 (ECOUNT), 품목 마스터에 없는 코드는 '품목에 없음' (이름 · BOM 비고로 짐작하지 않음). 자재 탭 구분 단추: 원재료 · 부자재 · 소모품 · 반제품 은 0 이어도 늘, 완제품 · 기타 · 품목에 없음 은 있을 때만. 누르면 그 구분만 · 더 누르면 같이 · 다시 누르면 뺌 (`ERP.state.plan.mkinds`, 없어진 구분은 풂). [모자라는 것만 · 전체] 숫자는 고른 구분 안에서, 숫자 카드 · 탭 이름은 거르지 않은 수. 반제품은 공장에서 만들어 공정별 부하로 세므로 자재에는 BOM 비고가 원료인 반제품만 나온다 (실제 자료 0 — 알림으로 설명). 엑셀 자재 시트 '구분' 칸 · AI 비서 자재 `category`.
- **대체 자재 (1.15.4, 사용자 2026-11-12 "대신 BOM에 양쪽다 사용가능해서 MRP에서 빠질수있게 할수있어?" · "MRP는 실제 빠지는게 아니고 필요량 계산만하는거야")**: 같은 자재 · 다른 수입지 코드 (예: KAOLIN R-031 한국산 ↔ R-031A 미국산 — 사용자가 코드 둘로 나눠 두기로 함 "지금처럼 둘게") 를 표 `mat_alt` (자재 코드 · 같이 쓸 수 있는 자재 코드 · 메모, 제품 · BOM · 배합 → 대체 자재 탭) 로 잇는다. 한 줄 = 두 코드, 양쪽으로 이어지고 이어진 코드끼리 한 묶음 (`INV.altGroups`, A ↔ B · B ↔ C 면 A · B · C).
  - **계산만**: 소요량 계산 (MRP, `mrpCalc` 원재료 줄) 과 생산 계획 자재 (`plan.js`) 에서 모자라는 코드만 같은 묶음 코드의 **남는 재고** (재고 − 그 코드의 필요량) 를 같이 센다 — 자기 재고를 먼저 쓰고 모자란 만큼만, 묶음 코드 순서대로 (`INV.altCover`, 빌려준 재고는 한 번만 셈). 필요량 · 지금 재고 칸 · 실제 재고 · 수불 · 안전재고 · 해외 주문 (buy.js 는 생산 계획 `need` 를 씀) 은 코드마다 그대로. 생산 계획은 처음 모자라는 수주 · 판정도 (재고 + 빌린 양) 으로 셈.
  - **단위가 같은 품목끼리만** (품목 마스터 단위, `INV.unitN` — KG/KGS = kg, PCS/PC/EA = PCS): 단위가 다르거나 · 비었거나 · 품목 마스터에 없는 코드는 이어 두어도 합치지 않고, 대체 자재 탭에 알린다 (`INV.altBad`). 실제 자료 (2026-11-12) 원재료 115개 모두 KG.
  - 보이는 곳: MRP 표 · 엑셀 '대체 자재' 칸 (현재 재고 다음, 예 "R-031A 700"), 생산 계획 자재 탭 · 엑셀 자재 시트 끝 칸, AI 비서 `mrp` · `production_plan` 의 `alternates_used`.
  - Codex 검토 (2026-11-12) 로 정한 것: 같은 코드가 여러 줄이면 필요량을 합쳐 남는 재고를 센다 · 생산 계획 자재는 대소문자만 다른 BOM 자식 코드 (b · B) 를 품목 코드 하나로 모아 한 줄 (예전에는 두 줄이 재고를 따로 다 셈) · 마이너스 재고는 MRP 에서 그만큼 더 모자라므로 (예전 그대로) 빌리는 양도 그만큼, 생산 계획은 마이너스 재고 = 0.
  - 예전 버전 PC (1.15.3 까지) 도 구글 공유에서 `mat_alt` 표를 지우지 않고 받아 둔다 (cloudsync 는 구글에 있는 표 이름을 모두 합침) — 계산에는 1.15.4 부터 들어간다.
- **배합표 원료 연결 (1.15.5, 사용자 2026-11-13 "네, 고쳐줘")**: 배합표 (`recipes`) 의 원료는 이름으로 품목을 찾는다. 이름이 같은 원재료가 여러 코드면 (예: Carmine 6B = BC6B · R-029 · R-029P) 예전에는 품목 표에서 먼저 나온 코드 (`INV.rmByName`) 였고, 그래서 색상별 BOM 으로 푸는 소요량 계산이 안료 8가지를 B 코드로 셌다 — 사용자 "BC로 시작하는 코드만 BIC꺼다" (BIC 전용 재고 = BC6B · BCB).
  - 소요량 계산 (`p_bom.js` matByName → `INV.rawByName`) 도 생산 반영 (`postRows` rawItem) 과 같은 순서: **사용자가 연결한 것 (코드 연결 · 원료 이름 `code_map` kind raw) 이 먼저**, 그다음 이름이 같은 RM.
  - 고르는 곳: 제품 · BOM · 배합 → 배합표 탭 위 "원료 이름이 같은 원재료 — 소요량 계산이 볼 코드" (`INV.rawChoices`: 원재료 2개 이상과 이름이 같거나 연결이 있는 배합표 원료 이름, 코드 · 품명 · 재고). 고르면 `INV.setRawLink` 가 같은 이름 (대소문자 · 기호 무시) 줄을 모두 고치거나 한 줄 더함 (줄이 늘지 않음) — 생산 반영 → 연결한 코드 목록에서 보이고 지울 수 있음.
  - 같은 이름 연결이 여러 줄이면 `INV.codeMap().raw` 처럼 마지막 줄, 그 품목이 없으면 이름으로 (생산 반영과 같음, Codex 검토 2026-11-13).
  - 대체 자재 (위) 와 같이 쓴다: 연결 = 어느 코드의 재고를 먼저 쓸지, 대체 자재 = 같은 묶음의 남는 재고도 같이 셈.
  - 소요량 계산이 배합표를 쓰는 것은 사용자 구성 BOM (`bom_lines`) 이 없는 품번뿐 (실제 자료 2026-11-13: 진행 중 수주 39 품번 중 4 — Glass · 52-7412-K-000 · 52-7412-k-000 · 68-7424-M-010).
- **기준 자료 = 표 (모든 PC 같음)**: `plan_proc` (공정 줄 = 조 수 · 근무 시간 · 휴식 · 불량률 · 하루 능력 직접 · 인원 / 조립 품목군 줄 = 하루 능력만 / 조립 공정 줄의 하루 능력 = 품목군 없는 조립) · `plan_cal` (기본 = 일요일만 쉼, 설정 `planSunOff` · 그와 다른 날 · 조 수 · 잔업이 다른 날만) · `plan_wait` (RAW>INJ · RAW>REF 비우면 0, INJ>ASM · REF>ASM · REF>WRP · ASM>PCK · WRP>PCK · PCK>OUT 비우면 1). 설비 마스터 `per_shift` · `people`. 인원은 아직 계산에 쓰지 않는다 (참고로 저장).
- **생산계획_기준자료_양식 엑셀** (xl.js `plan_*`, 엑셀 업로드): 1 설비 → 설비 마스터 (공정 · 조립 품목군 · 번호로 맞춤, 가동 = 사용 · 수리 · 정지 = 사용 안 함 + 비고 · 상태 없는 새 설비 = 사용 안 함) · 2 조 설정 · 4 인원 · 7 불량 → `plan_proc` · 3 근무 달력 → `plan_cal` (기본과 다른 날만, 양식의 날짜 범위 교체) · 5 → `plan_wait` · 6 자재 → 품목 리드타임 (지금 값과 다를 때만). 안내 · 일보 참고 칸 · 외주 · 최소 발주량 · 거래처 · 입고 예정은 읽지 않고 미리보기에 알린다. 다시 올려도 줄이 늘지 않는다.
- **AI 비서**: 도구 `production_plan` (query = PO · 품번, scope all/firm, view summary/orders/loads/materials). 규칙 한 줄 — 계획의 late 는 지연 예상. 내장 모드: 언제 끝나 · 출고 가능 · 늦어질 · 지연 예상 · 병목 · 케파 · 공정 부하 → plan (PO · 품번이 있으면 그 줄), 모자랄 · 부족할 · 수주 대비 · 발주 마감 → plan_mat. "모자란 자재" · "뭐가 모자라" 는 예전처럼 안전재고 + 수주 대비 모자랄 자재 한 줄.
- **이번 달 할 일 (1.15.7, 사용자 2026-11-26 "생산 계획에 이번달에해야할거 프린트할수있게 해줘 엑셀로 다운로드 할수있게도 해주고")**: 생산 계획 두 번째 탭 '이번 달 할 일' (달 고르기 · [이번 달] · [다음 달], 지난 달은 계획에 없어 고를 수 없음).
  - **계산은 새로 하지 않는다** — 위의 하루씩 같이 돌린 계산에서 그 달 근무일 몫만 (`P.workIn(R, from, to)` · `P.month(R, ym)`, 이번 달은 오늘부터). 계산 결과에 날마다 쌓인 양을 남겨 둔다 (`R._sim` = 근무일 · 공정별 누적 능력, 줄의 `_t` = 공정 일 — enumerable 아님, 엑셀 · AI 비서 · JSON 에 나가지 않음).
  - 줄 = 그 달에 할 일이 있는 수주 + 납기가 그 달 끝까지인데 출고 가능일이 그 달 첫날 (이번 달은 오늘) 뒤거나 계산 못 한 수주 (능력 모름 · 납기 지난 수주가 빠지지 않게, 출고가 그 달 전으로 계획된 수주는 뺌). 납기 순.
  - 칸 = 순서 · PO · 품번 · 품목군 · 거래처 · 남은 set · 납기 · 출고 가능일 · 판정 · 사출 · 리필 성형 · 조립 · 종이 권취 · 포장 pcs · 포장 set (공정마다 그 달 양 pcs, 그 달에 끝나면 '끝 날짜', 빈칸 = 그 달에 할 일 없음, '능력 모름' = 하루 능력 없는 공정) + 합계 줄. 포장 set = 남은 set × 그 달 포장 pcs ÷ 그 수주 포장 일. 위에 **공정별 합계** (할 양 · 그 달 능력 · 능력 대비 % · 수주 줄 — 공정별 부하와 같은 줄).
  - **[인쇄]** = `ERP.printEl` (A4 가로, 인쇄하는 동안 body 끝 `#erpPrint` 만 보임, afterprint 에 치움): 제목 (이번 달 할 일 YYYY-MM) · 요약 · 뽑은 때 · 공정별 합계 · 수주별 · 설명. **[엑셀로 받기]** = `production_plan_month_YYYY-MM.xlsx` — 시트 '할 일 YYYY-MM' (제목 · 요약 · 머리 · 줄 · 합계 · 설명, 마지막 칸 = 그 달에 끝나는 공정 · 출고) · '공정별 합계' (`P.monthSheets`). 페이지 머리의 [엑셀로 받기] (계획 전체 6시트) 는 그대로.
  - 실제 자료 사본 (2026-11-26, 11-26 ~ 11-30 근무일 4일): 수주 41줄 · 포장 39,274 set (888,649 pcs).
- 시험: `npm run test:v19` 186개 (1.14.1 해외 주문 수주 MRP 11-2장 · 1.14.2 Codex 검토 13장 · 1.15.2 자재 구분 14장 · 1.15.4 대체 자재 15장 · 1.15.5 배합표 원료 연결 16장 · 1.15.7 이번 달 할 일 17장 포함 — 17장은 손 계산 오늘 ~ +9: 사출 90,240 · 리필 50,000 · 조립 28,000 · 권취 5,000 · 포장 23,580 pcs = 840 set) + v18 · v17 · v16 · v15 · v14 · v13 · v12 · v11 · v9 · v8 · v7 · assistant.
- **Codex 검토 (2026-11-04, 사용자 "네, 같이 검토")**: 출시 전에 Codex 가 바뀐 코드를 읽기 전용으로 검토한다 (CLAUDE.md 출시 절차 1번). 지적은 코드 · 실제 자료 사본 · 재현 시험으로 확인해 맞는 것만 고친다 — 1.14.2 의 1번처럼 Codex 가 말한 고치는 방법이 맞지 않을 수 있다.

### 2-19. 20차: 현장 재고 = 공정마다 따로 · 현장 분류 (ERP CODE 안 씀) (v1.15.0, 2026-11-06)
사용자 2026-11-06: "현장재고에 보이는게 이상하다. 공정체크하니까 중복으로 보여지는데 사출현장재고따로 리필성형 현장재고 따로 조립현장재고 따로 포장 현장재고 따로 이렇게 보이게 해야한다." · "완전히 잘못만들어놨다 지금" → 설계안 → "네, 이대로" · "이카운터에서 가져온 erp코드는 무시하고 너가 만들어". 문서 `docs/PROMPT_v20_FLOOR_PROC.md`, 기록 `docs/history/v20_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **현장 재고 위 = 공정 카드** (`app/js/pivot.js` `ERP.floorPivot`): 사출 · 리필 성형 · 조립 · 종이 권취 · 포장 (+ 분류 안 된 품목 — 보일 줄이 있을 때만, 1.15.1: 재고 0 인 품목만 있으면 빈 카드였음). **공정끼리 · 구분끼리 (배럴 + 스푼) · 단위끼리 (SET + CT) 는 더하지 않는다** — 다시 공정을 더하는 표를 만들지 않는다.
  - 사출 = 구분 줄 (배럴 · 노즈콘 · 홀더 · 스푼 · 그 밖의 부품) × 품목군 칸, 줄마다 합계 (맨 아래 합계 없음). 리필 · 권취 = 품목군 줄, 맨 아래 합계. 조립 · 포장 = 품목군 줄 × 구분 칸 (조립품 · 조립 중간품 / 세트 (SET) · 박스 (CT), 단위마다 칸), 칸마다 합계. 분류 안 된 품목 = 품목 줄, 합계 없음.
  - 카드 [설정] (`floorCards`, 모든 PC 같음): 줄 (품목군까지 · 품목까지) · 품목군 · 범위 · 0 줄 · 숨기기. 공정 고르기 없음. 예전 `floorPivots` 는 지우지 않고, floorCards 가 없을 때 품목군 · 범위 · 0 줄만 읽는다.
  - 경고 = 생산 반영 진단 (`INV.prodPost().diag`): 0 으로 보임 (1.15.6 전에는 '마이너스', → 아래 표) · 못 넣은 일보 · BOM 없는 생산 · 단위를 못 바꿈 (→ 생산 반영) · BOM 의 부품이 품목에 없음 (아래 줄). 칸 설명 = 실사 + 생산 − 사용 ± 기타 = 현재 (0 으로 보이는 칸은 아래 1.15.6).
  - 엑셀 = 카드마다 시트 + 품목 목록 (`XL.exportSheets`). 원재료 환산 카드 (1.13.9) 는 공정 카드 다음, 공정 = 현장 분류.
  - 종합 현황 위젯 `floor_stock` = 공정 하나 · 품목군 · 줄. 예전 '모든 공정' · '기타' 위젯은 공정 카드 묶음.
- **현장 분류** (`INV.floorClass` → { proc, kind, line, multi, src }): **ERP CODE (단계 · 제품군) 와 ECOUNT BOM 줄 비고는 쓰지 않는다.** 앞의 것이 이긴다: 품목 '생산 공정' (`items.proc`) · '현장 구분' (`fkind`) · '현장 품목군' (`fline`) → 단위 SET · CT = 포장 → 생산 일보 (전체 기간, 가장 많이 만든 공정) → 색상별 BOM 역할 · 리필 규격 · 품목 구성 → 반제품 목록 CL-1/2/3 → BOM 구조 (부모 · 자식) → 이름 낱말 → 분류 안 됨.
  - 품목군 글 읽기 `INV.floorLine` = `ERP.normDiv` → `INV.lineOfDiv` → 낱말, **Peel = Glass**.
  - 사출 일보의 묶음 이름 (Barrel · Holder …) 으로 여러 품목군을 만든 품목 (`multi`) 은 생산 입고를 일보 줄의 품목군 칸으로 나눈다 (`INV.floorSplit`) — 개별 부품의 조립 소모와 같은 칸에서 상쇄된다.
  - 재고 숫자 (INV.rows) 는 그대로 — 카드 합 = 아래 품목 표 합 (공정 · 단위마다). 어떤 품목이 현장 재고인지 (`INV.groupOf`) 도 그대로.
- **현장 재고 품목 표**: 공정 탭 (모든 공정 · 공정 · 분류 안 됨) · 구분 · 품목군 (`st.proc` · `st.kind` · `st.fline`, '~' = 품목군 미지정). 원부자재 재고는 예전처럼 ERP CODE 제품군 · 분류 · 세부.
- 포장 재고의 출고 반영은 아직 없음 (다음 차수에 기준을 정함).
- **현장 재고는 마이너스 수량을 0 으로 보임 (1.15.6, 사용자 2026-11-25 "현장재고 마이너스로 표시안되게해줘 마이너스 수량이되면 그냥 0으로 표시되게 바꿔줘")**: 현장 재고 (`INV.groupOf` 'floor' = 반제품 · 완제품) 의 **재고 수량** (기초 · 창고 · 공장 · 합계 · set · pcs) 은 0 아래면 0 으로 보인다 — `INV.showQty(s, v)` 하나로 (`INV.isFloorRow` · `INV.floorZero` = 합계가 0 아래). **계산은 그대로**: `C.stock` · 카드 칸 값 `v` (품목군 합) · 생산 계획 · 소요량 · 해외 주문의 상태 · 권장 주문량. 흐름 (생산 · 소모 · 기타 · 수불부 ± 칸) 은 그대로. 원부자재는 예전처럼 마이너스가 보인다.
  - 보이는 곳 전부: 공정 카드 (칸 `show` = max(0, v), 줄 · 맨 아래 합계 = 보이는 값끼리, 0 아래였던 칸은 '0' · 정확히 0 은 '·', 칸 설명 = "재고 0 (계산이 0 아래)" 한 줄 + 내역 한 줄 — 식 "= 값" 없음, 실사가 0 아래면 0) · 경고 "0 으로 보임 N품목" (카드에 들어간 품목 · 카드 범위 기준, 누르면 아래 표도 같은 범위 · 품목군 하나면 그 품목군) · 품목 표 (상태 "0 으로 보임", 숫자 카드 "0 으로 보이는 품목", "재고 있는 품목" = 0 보다 큰 것, 상태 '재고 0' · '재고 0 숨김' 은 보이는 값으로) · 엑셀 (카드 시트 · 품목 목록 · 현재 보기) · 수불부 (잔액 칸 · 기초 줄 · 숫자 카드, 안내 글) · 수불 입력 (지금 재고, "0 아래가 되는 품목" 은 숫자 없이) · 통합 검색 · 수주 상세 완제품 재고 · 품목 상세 완제품 재고 · 해외 주문 (현장 품목이면 재고 · Total · 엑셀) · 배합표 원료 고르기 · 자료 점검 (마이너스 목록에서 빼고 "0 으로 보이는 현장 재고" 따로 숫자 없이, 이동 누락 의심 줄은 0 아래 쪽이 0, 엑셀 `floor_shown_zero` 시트) · 종합 현황 (마이너스 재고 = 원부자재만 + "현장 재고: 0 으로 보임 N", 재고 흐름 위젯 현장 단계에 −숫자 없음 · 재고 있는 품목 = 0 보다 큰 것, 미달 목록) · 휴대폰 요약 (`neg.floor` 0 · `floorZero`) · AI 비서 (`shown_as_zero`, status neg → low, 권장 = 안전재고 − 보이는 재고, `negative_stock_items` = 원부자재만, `floor_shown_as_zero`).
  - 창고 · 공장 · 합계를 따로 0 으로 하므로 창고 + 공장 ≠ 합계 일 수 있다 (예: 창고 10 · 공장 −15 → 10 · 0 · 0). 마이너스가 생기는 까닭은 대개 생산 일보 · BOM 의 품목코드가 현장 실사 코드와 다른 것 (`D:\ERP\19_floor_neg`, 사용자 "BOM 에서 맞출게") — 그 목록은 자료 점검 "0 으로 보이는 현장 재고".
- 시험: `npm run test:v20` 52개 + v17 (1~6 → 공정 카드) · v16 · v12 · v7 고침. 1.15.6 현장 0 표시 = 15장 (v20 94개).

### 2-20. 21차: 작업지시서 자동 반영 (v1.16.0, 2026-12-02)
사용자 2026-12-02: "D 드라이브 ERP 폴더에 있는거다 권한줄테니 확인해줘" (수주 등록 내용 = 사장님 PC 의 `작업지시서 정리.xlsx` 를 ERP 에 자동으로 올릴 수 있는지). 문서 `docs/PROMPT_v21_WORKORDER.md`, 기록 `docs/history/v21_work_log.md`.

**규칙 (이후 버전에서도 지킬 것)**
- **작업지시서 시트가 수주의 원본, ERP 표기 · 현장 값은 덮지 않는다.** 자동 반영 (`app/js/woauto.js` `ERP.wo`) 은 새 줄 = 모든 칸, 이미 있는 줄 = 수량 (pcs · set · cs) · 납기 · 상태 (취소 · 보류, 뜻이 다를 때만) 만 바꾼다. 품목군 · 구분2 · 국가 · RFID · 비고 · 포장수량 · ERP 에서 고친 칸 (`lock`) 은 그대로. 바꾸는 칸을 늘릴 때는 표기 차이 (구분2 `0` ↔ `Classic`, 품목군 `Bulk` ↔ `Mini` …) 로 올릴 때마다 바뀌지 않는지 실제 자료 사본으로 확인한다.
- **줄 찾기는 엑셀 업로드와 같은 코드** (`XL.po`: PO_KEYS n번째 ↔ n번째 · `similarPo` 는 넣지 않음 · `matchPoNone` · `lockPcs`) + 품번 없는 줄 (`matchBare`, 거래처가 있는 PO 미정 줄만) + **PO 확정** (PO 번호2 · 품번이 같은 PO 미정 줄이 하나뿐 · 새 줄도 하나 → 그 줄에 PO 번호). 규칙을 다른 곳에 따로 만들지 않는다.
- **지우지 않는다**: 같은 수주로 보이는 줄 · 시트에서 없어진 줄은 알림만 (새로 생긴 경고만 한 번).
- **되돌릴 수 있게**: 반영마다 서버가 수주 표 백업 (`<data>/backup/wo`, 30개) · 반영한 칸만 기록 (`<data>/wo.json` 기록 20개) → 되돌리기는 그 뒤에 고친 칸은 그대로. 업로드 이력 (`uploads` kind 'po' mode 'auto' · 되돌리기 kind 'undo').
- **처음 한 번은 미리보기 + 확인**, 그 뒤로 자동: 파일 sig (수정 시각 · 크기) 가 바뀌고 5초 그대로면 (저장 끝) 반영, 내용 지문 (sha256) 이 같으면 안 함. 확인은 ERP 를 켠 PC 의 화면이 3초 뒤 · 1분마다 · 창으로 돌아올 때.
- **한 PC 만**: 설정 `woPc` (모든 PC 같음) = 맡은 PC 이름 (`/api/wo` 의 pc = 구글 공유 PC 이름). 파일 경로 · 켜기 · 기록은 PC 마다 (`wo.json`, 구글 공유 안 함). `/api/wo*` 는 loopback 만 (사내망 · 휴대폰 403).
- **엑셀 읽기** (`xl.js`, 엑셀 업로드도): 수주 끝 칸 Packed · Diff · Y/N · Mark 는 머리글 이름으로 (없으면 예전 자리, 그 자리에 다른 끝 칸 이름이 있으면 읽지 않음) — 작업지시서 시트 (20칸, 20번째 = mark) 를 올려도 포장수량을 0 으로 덮지 않는다. 품목 구성은 `Item · Manila · Rfid` 머리글 줄의 Item 칸부터, 작업지시서 정리 파일의 '아이템표' 는 기본 체크 안 함.
- **공개 저장소의 문서 · 시험에는 실제 PO 번호 · 거래처를 쓰지 않는다** (사용자 2026-12-04 "예시로 바꿔서 올리기") — 예시 번호로 쓰고, 실제 자료로 확인한 숫자 · 기록은 사장님 PC 의 `D:\ERP` 번호 폴더에만 둔다.
- 시험: `npm run test:v21` 65개 + 전체 (v20 · v19 · v18 · v17 · v16 · v15 · v14 · v13 · v12 · v11 · v9 · v8 · v7 (ERP_PREV = 1.15.7) · assistant).

**1.16.1 (2026-12-22) — 클릭 펜슬 코드 끝 A** (사용자 2026-12-09 "A 붙은 코드 (CPCL001A 등) 에서 A전부 지우워줘 CPCL001 이 맞다" · "A 없는 코드로 합쳐" · 12-22 "응, 고쳐줘")
- 생산 일보 (prod_log) 에 쓰는 모든 길은 `ERP.prodCode(r)` (`schema.js`) 를 지난다: `XL.analyze` (엑셀 전부, 미리보기 전) · 일보 입력 저장 · 일보 조회의 추가 / 수정 창 (`beforeSave`). prod_log 에 쓰는 새 길을 만들면 같이 부른다.
- `ERP.cpCode`: `CP(CL|NO|PS)` + 숫자 3자리 + `A` 만. 다른 A 코드 (R-031A · 04-…-005A) · 포장 (PCK, 코드 = 수주 품번) 은 그대로. 현장 재고 실사 · ECOUNT 품목 · BOM 업로드에는 넣지 않았다.
- 시험: `npm run test:v21` 8장.

**1.18.10 (2026-12-25) — 소요량 계산 구분 = 원재료 · 부자재 · 소모품** (사용자 "이거 원부자재 아니다. 제품bom 탭에 부자재로 빼줘")
- `ERP.mrp` 줄에 `cls` (RM · SM · CM · semi · asm = 품목 마스터의 단계). `kind` 와 계산은 그대로 — 화면 칩 · 단추 · 숫자 칸 · 엑셀 · 차례 · AI 비서 (sub) 만 cls 를 봄. 품목에 없는 코드는 이름으로 짐작하지 않음.
- `C.kindName(p)`: 수주 품목군 '유리용' · '유리' → 'Glass' (사용자 "Glass 하고 유리용 같은거다"). 저장된 값은 그대로, 화면 · 집계는 `C.kindName` / `C.kindOf` 로.

**1.18.9 (2026-12-24) — 종합 현황 조립 재고 = 반제품만** (사용자 "조립품 아니고 반제품으로 표시 … 부속품칸은 없애줘야지. 종합현황에서 보는거다")
- `P.buildCard(proc, cfg, semi)`: 위젯의 조립은 `kind === 'ASSY'` 만, 이름 '반제품'. 현장 재고 화면의 조립 카드 (조립품 · 부속품) 는 그대로.

**1.18.8 (2026-12-24) — 하루 능력 = 최고 생산 능력** (사용자 "최고의 capa로 설정하는거다 … 내년에 계속 입력될 자료로" → 선택 "가장 잘한 일주일 평균" · "최근 3개월")
- `P.capacity` 의 `best` (공정) · `famBest` (조립 품목군) = { day, from, to, sh, perDay }. 직접 넣은 하루 능력이 이김.

**1.18.7 (2026-12-24) — AI 비서: PO 대비 주문량** (사용자 "ai 비서에 po대비 지금 주문해야되는 원자재량을 알려주는것도 만들어줘")
- 도구 `po_order_need` (assistant_tools.js) + 내장 답 `po_order` (assistant_local.js). 숫자는 생산 계획 → 자재 (`ERP.plan.run().mats` 의 short) 그대로. **안전재고는 넣지 않음** (사용자 선택 "수주에 모자란 양만"). "발주 필요한 자재" 는 그대로 안전재고 답 (reorder).
- 실제 자료 사본으로 시험할 때 기본 meta.openDate (데모 기준일) 가 남으면 재고가 마이너스로 잘못 나온다 → 사본에서 `ERP.db.meta.openDate = {}`.

**1.18.6 (2026-12-24) — 재고관리파일은 원부자재만** (사용자 "반제품 재고, 조립품 차감에는 영향을 주지 않는다. 자재 필요량은 계산에 필요하다. 재고파일이 KHO NVL 으로 시작하는 이름의 파일이다")
- 1.10.1 (반제품 코드 → 창고 재고) 규칙은 없앰. `INV.whSkip` = grp/src 'wh' 줄인데 품목이 원부자재가 아니면 재고 · 수불부 · 수불 목록에서 뺀다 (예전 줄 · 옛 버전 PC 대비).
- 포장 일보의 제품 찾기 (`itemOf`) 는 src 'wh' 카톤 품목을 쓰지 않고, 품목이 없어도 그 번호의 `bom_lines` 가 있으면 조립품을 뺀다 → 파일을 올리든 안 올리든 같다. 새 규칙을 넣을 때 사본에서 전후 비교할 것.
- 구분 · ERP CODE · BOM 이 없는 빈 품목은 파일의 구분 (원재료 · 부자재) 으로 채운다. 파일 이름은 `XL.analyze` 에서 검사 (ctx.file 이 있을 때).

**1.18.5 (2026-12-24) — 포장했는데 안 빠지던 조립품** (사용자 "바로잡아줘")
- `INV.postRows`: `isPack` = SG 또는 단계 · ERP CODE 없이 BOM 에 조립 색연필 (WIP · WIP55) 이 있는 코드. `passSG` 는 세트 안의 세트도 들어가되 안쪽에서는 조립 색연필만 뺀다. `itemOf` 는 `ERP.cpCode` (끝 A) 로도 찾는다.

**1.18.4 (2026-12-24) — 공정별 실적 월평균** (사용자 "공정별 실적을 월평균수량으로 바꿔줘 … 2일전꺼까지 평균으로")
- `ERP.procAvgRange(ref, today)` (1일 ~ min(기준일, 오늘 − 2)) · `ERP.procAvg(p, from, to)` (일보가 있는 날만 나눔). 다른 기준일 위젯은 그대로.

**1.18.3 (2026-12-24) — 원재료 사용량의 LDPE** (사용자 "심생산으로만 적어줘" · 심 생산수량은 2026-12 부터 제대로 입력하므로 그 전 달은 창고 출고량과 맞춰 보지 않는다)
- `C.ldpePer(code)` (bom_lines 를 원료까지) · `C.rawAll()` = { by, miss } · `C.rawTable().miss` · `ERP.rawMissEl`. LDPE = REF 양품 수량 × BOM. BOM 이 없는 코드는 빼고 표 아래에 알림 (비슷한 코드로 짐작 금지).

**1.18.2 (2026-12-23) — 조립품 / 조립 중간품** (사용자 "현장재고 조립재고에 조립품하고 조립 중간품이 뭐야? 어떻게 나눈거야?" → "응, 고쳐줘")
- `INV.floorClass`: BOM 구조로만 조립품이 된 코드 (단위 빈칸) 의 자식이 둘 이상이고 모두 조립품 · 권취품이면 포장 · 세트, 그것을 담은 코드는 박스. 이름은 '부속품' (사용자 "조립 중간품이 아니고 부속이다. 부속품"). 일보 · 공장 자료 · 사람이 정한 것은 그대로.

**1.18.1 (2026-12-23) — 같은 날짜 일보 다시 올리기** (사용자 2026-12-23 "직원들이 같은 날짜를 수량만 수정해서 다시 업로드하면 덮어씌울수있게 … 수량중복되서 입력되지 않게")
- 반장 일보 하나 = 날짜 · 공정 · (PK 박스 포장) · 작업장 (`merge.js placeKey`, xl.js 도 같은 것을 씀). 올릴 때 줄에 `_up` (시각 + 일보 지문) 을 적고, `merge3 · mergeFirst` 가 같은 일보의 묶음이 둘이면 나중 것만 남긴다 (`latestUp`). 표시가 없는 예전 줄 · 날짜나 작업장을 손으로 옮긴 줄은 지우지 않는다.
- 합칠 때 이번에 새로 들어온 누적 이력은 반장 일보가 있는 날이면 뺀다 (`foremanFirst`).
- 권취 파일에 박스 포장 표가 있고 줄이 없으면 그날 PK 줄을 비운다 (`job.emptyBox`).

**1.18.0 (2026-12-22) — 관리자 잠금** (사용자 2026-12-22 "직원들에게 파일나눠줄건대 데이터를 초기화하거나 전체 삭제 같은거 못하게")
- 공유 설정 `adminLock` {salt, hash (scrypt)} + PC 마다 `<data>/admin.json` {hash}: 같으면 관리자 PC, 아니면 잠김. 사내망 브라우저는 언제나 잠김. 비밀번호가 없으면 모두 예전 그대로.
- `adminLock` 은 화면에 보내지 않고 PATCH · PUT /api/meta 로 못 바꾼다 (전체 삭제 · 복원을 해도 남음). 바꾸기는 `/api/admin/set · unlock · lock · clear`. 5번 틀리면 1분 기다림.
- 화면: `app/js/admin.js` (`ERP.locked()` · `ERP.needAdmin()` · 설정 카드). 자료를 통째로 지우거나 바꾸는 새 단추를 만들면 꼭 `needAdmin()` 을 넣는다. `DB.wipe · restore · loadSeed` 도 막는다.
- 서버: 구글 덮어쓰기는 구글 쪽 설정의 adminLock 까지 보고 막는다 (아직 연결 안 한 PC 에서도). 공유 끄기 · Apps Script 코드도 막음.
- 실수를 막는 장치이지 해킹을 막는 장치는 아니다 (그 PC 의 파일을 직접 고치면 풀 수 있음).

**1.17.2 (2026-12-22) — BIC 연결 · 핫포일 · 주문 이유 칸** (사용자 2026-12-22 "연결해줘 같은거다" · "너가 만들어줘" · "조립수량으로 계산한다")
- `INV.BOM_SAME` (8805085 → BIC) · `INV.bomCode`: 품번에 BOM 이 직접 없을 때만. 생산 계획 · MRP · 포장 일보 차감이 같이 쓴다.
- 핫포일 `INV.foilOf(line, sub)`: 새로 조립하는 1자루 = 1개 (사용자가 미니도 1:1 로 정함). SIL · SUP → R-203, 펜슬 SIL → R-205, NEON → R-206, BIC → R-209, 다이알은 CRA 만 R-200. MARLIN · AMOS · 클릭 펜슬 없음. BOM 에 핫포일 줄이 있으면 그것을 쓴다.
- 주문 파일의 Safety stock · 월 사용량 칸은 여전히 없고 (1.14.1), Total 오른쪽에 이유 네 칸이 있다. 다시 올릴 때는 Total 까지만 읽는다.

**1.17.1 (2026-12-22) — 창고 자재 파일은 입출고 시트만** (사용자 2026-12-22 "이파일은 자재재고 수량만 보는거다" · "order korea 는 저 형식만 … 숙지하고 … 업로드시 읽지 않는다")
- 한 통합 문서에 `wh_ledger` (Nhập - xuất) 가 있으면 `XL.analyze` 가 다른 시트의 작업을 모두 뺀다. Oder Korea 만 있는 파일은 예전처럼 `buy_list` 로 읽는다.
- F = 코드, G = 상위 코드, L · M = 입고, N · O = 창고 → 생산, P · Q = 재고 (무게 · 수량). 기초재고 = 기말 − 입고 + 출고 이므로 기간 안의 `src: 'buy'` 조정은 반영할 때 지운다 (`whOldAdj`).

**1.17.0 (2026-12-22) — 작업반장 일보 · 불량률 관리 (22차)** (사용자 2026-12-22 "작업반장들이 실제로 사용하는 엑셀형식을 업로드할거고 반장들 컴퓨터에 erp설치해서 직접 업로드하게 할거다" · "반장 파일 우선")
- 출처 `source: 'foreman'`. 읽기는 `xl.js` 의 `foreman-pck` · `foreman-ref` · `foreman-asm` · `foreman-wrp` (머리글 이름으로 칸을 찾음, 'daily' 보다 앞). 일보인지 볼 때는 `XL.isDaily(r)` 를 쓴다.
- 반장 파일 우선: 반장 일보는 그날 · 공정의 history · daily-report · template 줄을 언제나 바꾸고, 다른 업로드는 `XL.foremanDays()` 의 날을 건너뛴다. 이 규칙을 깨면 불량 · 로스가 지워진다.
- 포장: 코드 = 수주 품번, `retail_no`, ok_qty = set, ok_ea = set × 자루 수, NG 빈칸은 빈칸 그대로. 리필: 실제 무게 · 수량만, `loss_kg`, 계획 · 주야 무시. 조립: 주간 · 야간 시트를 `XL.joinAsm` 으로 합치고 같은 설비 · 번호 · 코드는 한 줄, 부품 날짜 · Tổng 무시.
- 권취: WR = 권취 (생산수량에 NG 가 들어 있음 → ok = 생산수량 − NG, plan_qty = 생산수량, 이력과 같음), PK = 박스 포장 (PCK · Glass). 포장 반장이 둘이라 날 · 공정 열쇠는 `XL.dayProc` (PCK 의 Glass 는 따로) — `date|process` 를 직접 만들지 않는다. 품목에 없는 코드는 색 이름 연결 (code_map) 의 품목을 `item` 에.
- 조립 · 포장의 빈 NG 칸 = 불량 0개 (사용자 확인), 깨진 수식 · 글은 못 읽음으로 알림 (`ngOf`). 권취의 빈 NG 는 기록 없음. 두 파일의 날 · 공정 · 작업장이 같으면 반영하지 않는다 (`XL.foremanClash`).
- 날짜: 1 ~ 12일은 날짜 칸의 일 · 월이 바뀌어 저장되는 파일이 있다 → `XL.foremanDate` (파일 이름과 맞을 때만 바로잡음).
- 불량률 관리: `p_defect.js` (`ERP.defect.pick` = 비율에 넣을 줄 고르기, 목표 = 설정 `defectTarget`). 시험: `npm run test:v22`.
