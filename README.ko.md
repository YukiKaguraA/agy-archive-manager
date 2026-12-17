<a id="readme-top"></a>

<div align="center">

<img src="logo.svg" width="96" height="96" alt="세션 관리 Logo" />

# 세션 관리 · Session Manager

**Google Antigravity 세션을 검색하고 미리 보며, 보관하거나 Markdown으로 내보내는 관리 패널**

작업공간 탐색 · 전문 검색 · 복원 없는 미리보기 · 인계 및 분기 · AI 읽기 전용 기록 MCP · 휴지통 · Markdown 일괄 내보내기 · 5개 언어 지원

🌐 [简体中文](./README.md) · [English](./README.en.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · **한국어**

[**📝 변경 이력**](./CHANGELOG.md) · [**📦 릴리스**](https://github.com/YukiKaguraA/agy-archive-manager/releases) · [**🐛 문제 신고**](https://github.com/YukiKaguraA/agy-archive-manager/issues)

<p>
  <a href="https://github.com/YukiKaguraA/agy-archive-manager/releases"><img src="https://img.shields.io/github/v/release/YukiKaguraA/agy-archive-manager?style=flat-square&color=3186ff&label=Release" alt="Latest Release" /></a>
  <img src="https://img.shields.io/badge/Antigravity-%E2%89%A5%202.35.0-0f172a?style=flat-square" alt="Antigravity 2.35.0+" />
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-1e293b?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Node.js-22.13%2B%20%7C%2024%20LTS-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 22.13+ or 24 LTS" />
  <img src="https://img.shields.io/badge/i18n-5_languages-8b5cf6?style=flat-square" alt="简体中文 | English | 繁體中文 | 日本語 | 한국어" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-2563eb?style=flat-square" alt="License: MIT" /></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/hero-light.png" />
  <img src="docs/screenshots/hero-light.png" width="100%" alt="활성 세션을 기본으로 표시하는 세션 관리 패널" />
</picture>

</div>

> **비공식 커뮤니티 프로젝트 안내 (Non-Affiliation Disclaimer)**
>
> Google Antigravity용 독립 오픈 소스 커뮤니티 플러그인이며 Google LLC와 제휴, 후원 또는 공식 승인 관계가 없습니다. 본문의 “Antigravity” 및 “Google” 표기는 호환성 설명을 위한 것입니다. 설정에서 한국어, 영어, 일본어, 중국어 간체 또는 중국어 번체를 선택할 수 있으며 세션 제목, 메시지, 태그, 메모는 원문으로 표시합니다.

---

## 🎬 기능 미리보기

작업공간 및 활동 요약, 검색어 강조 표시, `F3` 이동, 상세 통계, 마스킹된 인계 대화상자, 보관 실행 취소, 태그 관리, AI 기록 MCP·알림 설정, 언어 전환을 한눈에 확인해 보세요:

<p align="center">
  <img src="docs/screenshots/demo.webp" width="100%" alt="검색, F3 이동, 상세 통계, 마스킹된 인계 대화상자, 보관 실행 취소, MCP 및 알림 설정, 언어 전환 애니메이션 데모" />
</p>

---

## ✨ 사용 방법

상단에서 「대화 목록」, 「태그」, 「설정」을 전환합니다. 패널을 열면 「활성」 탭에서 최근에 업데이트된 작업공간이 펼쳐집니다. 각 작업공간은 한 번에 최대 50개의 세션을 불러옵니다. 세션 카드에는 사용자 턴 수, 단계 수, 파일 수와 저장 용량이 표시됩니다.

| 작업 | 방법 |
| --- | --- |
| 세션 검색 | 정확한 문구 또는 키워드 검색에서 「전체 / 제목 및 메모 / 내 메시지 / 어시스턴트 응답」 범위를 고를 수 있으며, 본문 일치 항목은 최대 3개 발췌까지 펼쳐 원문 메시지로 바로 이동합니다. |
| 최근 활동 시간·날짜 필터링 | 「전체 기간」에서 오늘, 이번 주, 지난주, 이번 달, 지난달, 올해, 이전 또는 사용자 지정 로컬 날짜 범위를 선택합니다. |
| 새 대화 생성 및 이어가기 | 상단 `+ 새로 만들기` 또는 미리보기 `↪ 이동 / 이어가기`로 작업공간과 공식 모델을 고르고 마스킹된 인계 요약을 편집해 새 대화를 시작합니다. |
| 메시지 지점에서 분기 | Antigravity v2.39 이상에서는 오른쪽 클릭 메뉴의 「Antigravity에서 분기」로 기본 Fork(Git Worktree 지원)로 바로 이동하며, 분기 대화에는 「🌿 분기 원본」 배지가 표시됩니다. 「메시지 인계 분기」는 기본 켜짐 상태(v2.5.0과 동일)를 유지하며 설정에서 끌 수 있습니다. |
| 분기 관계 따라가기 | 분기 원본과 파생 분기 사이를 이동합니다. 「분기만」으로 목록을 좁히거나 「큰 용량순」으로 정렬할 수 있습니다. |
| 어시스턴트 활동 확인 | 어시스턴트 응답 아래 접혀 있는 활동 요약을 펼쳐 도구 호출, 변경 파일, 마스킹된 명령을 확인합니다. |
| 보관 및 복원 | 세션 카드나 미리보기 도구 모음에서 보관하거나 복원합니다. 여러 세션을 한 번에 처리하고 작업을 실행 취소할 수도 있습니다. |
| 휴지통에서 복원 | 휴지통으로 이동하면 세션이 보관됩니다. 복원하면 이전 보관 상태로 돌아가며, 확인 후 영구 삭제할 수도 있습니다. 기본 보관 기간은 7일이며 설정에서 1~365일로 바꿀 수 있습니다. |
| 긴 대화 읽기 및 타임라인 | 미리보기 오른쪽의 반응형 타임라인, 질문 목차, 이전 위치로 돌아가기, 화자 필터를 제공하며 마지막 읽기 위치를 자동 복원합니다(설정에서 끄기/지우기 가능). `F3` / `Shift+F3`로 검색 결과를 순회합니다. |
| 메시지 북마크 및 즐겨찾기 | 개별 메시지에 로컬 북마크·이름·메모를 저장하고(본문 미저장) 「즐겨찾기」에서 여러 대화를 가로질러 바로 이동합니다. 보관 시 유지되며 휴지통에서는 숨겨집니다. |
| 패널 단축키 사용 | `/`로 검색창에 이동하고, `↑` / `↓`나 `j` / `k`로 대화를 고릅니다. `1` / `2`로 본문과 통계를 전환하고, `Esc`로 현재 작업을 닫습니다. |
| 메시지 또는 턴 복사 | 메시지 카드를 오른쪽 클릭한 뒤 「메시지 전문 복사」 또는 「대화 턴 전체 복사」를 선택합니다. 접힌 메시지도 전문이 복사됩니다. |
| 상세 통계 확인 및 복사 | 「통계」에서 턴 수, 도구 호출, 파일 변경과 기록된 토큰·비용 통계를 확인하고 Markdown 요약을 복사할 수 있습니다. |
| 태그 관리 | 태그를 만들고, 검색하고, 이름을 변경·병합·삭제하거나 태그별로 일괄 내보내기할 수 있습니다. |
| 내보내기·발췌 내보내기·일괄 내보내기 | 단일 `.md` 저장, 선택한 메시지·턴·화자 또는 여러 대화의 북마크를 사전 검증 후 한 파일로 병합 내보내기, 또는 `index.md`가 포함된 일괄 내보내기를 지원합니다. 설정에서 마스킹, YAML Frontmatter, 어시스턴트 활동 요약을 켤 수 있습니다. |
| 프리릴리스 구독 | 기본값은 정식 버전만 추적합니다. 「설정 → 플러그인 업데이트」에서 프리릴리스 구독을 켜면 RC를 별도로 확인할 수 있으며, RC 설치 시 항상 대상 버전을 명시적으로 확인합니다. |
| AI가 과거 대화 검색 | 채팅에서 이전 대화를 찾아 달라고 요청하면 로컬 읽기 전용 `history` MCP가 마스킹된 요약을 단계별로 조회합니다. 「설정 → AI 기록 검색」에서 언제든 끌 수 있습니다. |
| 컨텍스트 한도 알림 | 기본값은 「알리지 않음」입니다. 「설정 → 컨텍스트 한도 알림」에서 자동 양보 또는 항상 켜기로 전환하고 임계값을 조정할 수 있습니다. |
| 저장소 용량 점검 | 「설정 → 대화 저장소 점검」에서 저장 공간과 메모리 사용량을 읽기 전용으로 확인합니다. 용량 상위 10개 항목의 로그나 파일 위치를 열 수 있으며, 파일이 남아 있는 고아 대화도 지원합니다. |
| 표시 이름 설정 | 「설정 → 메시지 카드 표시 이름」에서 사용자 및 어시스턴트 이름을 지정하면 메시지 카드와 Markdown에 함께 적용됩니다. 필드를 비워 두면 현재 언어의 기본 이름을 씁니다. |

<p align="center">
  <img src="docs/screenshots/preview-archived.png" width="100%" alt="보관된 세션의 검색 결과와 메시지 미리보기" />
</p>

---

## 🔗 Usage Monitor · AGY-Context 연동

「통계」는 [**Usage & Speed Monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor)나 [**AGY-Context (antigravity-context-viewer)**](https://github.com/elviscjn-cjn/antigravity-context-viewer)의 로컬 원장을 **읽기 전용**으로 자동 조회합니다. 두 원장에 모두 기록이 있으면 유효한 단계가 더 많은 쪽을 사용하며, 같은 경우 Usage Monitor를 우선합니다. AGY-Context 인덱스가 유효하면 선택한 대화의 바이트 범위만 읽습니다.

| 항목 | 대화 로그만 사용 | 로컬 원장 연동 |
| :--- | :---: | :---: |
| 턴 수, 도구 호출, 파일 변경 | ✅ | ✅ |
| 입력 / 캐시 읽기 / 출력 토큰, 캐시 적중률, 모델별 분포 | ✅ 대화 로그 값 사용 (기록 시) | ✅ 로컬 읽기 전용 원장 사용 |
| 추론 / 응답 토큰 세부 구분 | — | ✅ |
| 평균 토큰/초, 평균 TTFT | — | ✅ 기록이 있는 경우 |
| 최대 컨텍스트 사용량, 압축 횟수 | ✅ 로그에 기록된 경우 | ✅ 최대값은 원장에서 확인하고 압축 횟수는 로그에서 보완 가능 |
| API 환산 비용, 캐시 절감액 및 참고 통화 | — | ✅ 비용·단가 기록이 있는 경우. 환산에는 로컬 환율 캐시 사용 |

<p align="center">
  <img src="docs/screenshots/preview-stats.png" width="100%" alt="상세 통계: Usage Monitor 로컬 원장의 토큰 및 모델별 사용량" />
</p>

- 통계 카드 상단에 데이터 출처(`Usage Monitor`, `AGY-Context` 또는 「대화 로그」)가 표시되며, 원장에 기록되지 않은 대화와 원장 오류를 구분합니다.
- API 환산 비용은 단가가 확인된 사용량으로 계산하며 통화 환산에는 로컬 환율 캐시를 사용합니다. 실제 청구액과 구독 한도는 서비스 제공업체에서 확인할 수 있습니다.
- 두 원장에 모두 사용 가능한 기록이 없으면 대화 로그에 기록된 수치를 사용합니다. 두 연동 모두 읽기 전용입니다.

> 감사 말씀: 깔끔하고 안정적인 로컬 사용량 원장 구조를 제공해 주신 [**yuhuan-dev/antigravity-usage-monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor)에 감사드립니다. 덕분에 비침습적인 방식으로 더 풍부한 세션별 토큰·속도 통계를 보여드릴 수 있게 되었습니다.

---

## 🤝 Obsidian Prism과 충돌 없는 협업

이 플러그인은 [**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism)과 역할이 명확히 나뉘어 충돌 없이 함께 사용할 수 있습니다:

- **컨텍스트 알림 자동 양보**: 「유사 플러그인 자동 양보(`auto`)」 모드에서 활성화된 Obsidian Prism의 `Ch24 contextGuard`를 자동 감지해 중복 알림 없이 양보합니다.
- **저장소 점검 배너 중복 없음**: 세션 관리는 설정 화면의 수동 **읽기 전용** 점검만 제공하며(사용 가능한 시스템 메모리 및 Prism `conversations_archive/` 오프라인 백업 배치 수·크기·진행 상태를 읽기 전용으로 표시), 호스트 창에 별도의 경고 배너를 띄우지 않습니다.
- **함께 쓰기 추천**: 상시 동작하는 **메모리 및 대화 저장소 상태 보호**(OS·언어 서버 메모리 모니터링, 단계별 유휴 경고, 오프라인 콜드 아카이브 정리)가 필요하다면 [**Obsidian Prism**](https://github.com/RMvdesi/obsidian-prism)을 함께 사용하는 것을 추천합니다.

---

## 🆕 v2.6.0 변경점

- **AGY-Context · Usage Monitor 이중 원장 읽기 전용 지원**: 상세 통계가 두 로컬 원장을 자동 인식해 유효 단계가 더 많은 출처를 선택·표시하며, 대화 로그만 있을 때도 최대 컨텍스트와 압축 횟수를 표시하고 Markdown 통계 요약 원클릭 복사를 추가했습니다.
- **범위·날짜 검색, 양방향 분기 계보 및 단축키**: 제목/메모·내 메시지·어시스턴트 응답 범위 검색, 로컬 날짜 범위 필터, 최대 3개 본문 발췌 펼치기 및 원문 바로 가기를 지원하며, 부모·자식 분기 양방향 이동, 「분기만」 필터, 「큰 용량순」 정렬, `/`·`j`/`k`·`1`/`2`·`Esc` 단축키를 추가했습니다.
- **반응형 타임라인, 읽기 위치 기억 및 메시지 북마크**: 미리보기 오른쪽 질문 타임라인, 질문 목차, 이전 위치로 돌아가기, 화자 필터 및 마지막 읽기 위치 자동 복원(본문 미저장, 설정에서 끄기/지우기 가능)을 추가했고, 개별 메시지 로컬 북마크와 즐겨찾기 통합 검색을 지원합니다.
- **발췌 Markdown 내보내기, 저장소 상위 10개 위치 열기 및 프리릴리스 채널**: 선택한 메시지·턴·화자 또는 여러 대화의 북마크를 사전 검증 후 하나의 Markdown 노트로 병합 내보내기할 수 있으며, 일반 내보내기에도 어시스턴트 활동 요약 옵션을 추가했습니다. 저장소 점검 상위 10개 항목의 파일 위치 열기와 기본값이 꺼짐인 프리릴리스(Pre-release) 구독 스위치를 설정에 추가했습니다.

[전체 변경 이력](./CHANGELOG.md)

---

## 🚀 설치 및 업데이트

Antigravity 2.35.0 이상을 지원합니다. Sidecar를 실행할 Node.js에서 `node:sqlite`를 불러올 수 있어야 합니다. Node.js 22.13 이상의 22.x LTS 또는 24 LTS를 권장합니다.

### 방법 1: AGY Market에서 원클릭 설치 (권장)

[**AGY Market**](https://github.com/azwosile/agy-market) 사이드바에서 `archive-manager`(세션 관리)를 검색해 설치하거나 아래 명령을 실행합니다:

```bash
npx --yes github:azwosile/agy-market add https://github.com/YukiKaguraA/agy-archive-manager
```

설치 후 **Customizations → Plugins**에서 **会话管理 (Session Manager)**를 활성화하세요. 업데이트도 AGY Market 사이드바에서 바로 진행할 수 있습니다.

### 방법 2: AI 어시스턴트로 설치

Antigravity Agent, Claude Code, Cursor 등 AI 어시스턴트를 사용하는 경우 아래 단계를 실행하도록 요청할 수 있습니다:

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager

# 1. OS에 맞는 설치 스크립트 실행 (Windows는 .\scripts\install.ps1)
./scripts/install.sh

# 2. Sidecar 런타임의 node:sqlite 지원 여부 확인 ("function"이 출력되면 정상)
node -e "import('node:sqlite').then(m => console.log(typeof m.DatabaseSync))"
```

이후 Antigravity의 **Customizations → Plugins**에서 **会话管理 (Session Manager)**를 활성화하도록 안내해 주세요.

### 방법 3: 설치 스크립트

**Windows (PowerShell)**

```powershell
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager
.\scripts\install.ps1
```

**macOS / Linux**

```bash
git clone https://github.com/YukiKaguraA/agy-archive-manager.git
cd agy-archive-manager
chmod +x scripts/install.sh
./scripts/install.sh
```

로컬에서 갱신한 소스를 적용할 때도 같은 설치 스크립트를 실행합니다. 설치 후 **Customizations → Plugins**로 이동해 **会话管理 (Session Manager)**를 활성화한 뒤 오른쪽 플러그인 메뉴에서 열 수 있습니다.

---

## 🔒 권한 및 보안 안내 (Hooks · 로컬 Stdio MCP)

이 플러그인은 **서드파티 npm 런타임 의존성 0개**(Node.js 내장 모듈만 사용)이며 원격 MCP 엔드포인트가 없고 대화 내용을 외부로 전송하지 않습니다:

| 구성 요소 | 기본 상태 | 외부 통신 | 비활성화 방법 |
| :--- | :--- | :---: | :--- |
| **Sidecar 패널** | 활성화 후 필요 시 실행 | 선택적 GitHub Release 확인만 | 플러그인 비활성화 |
| **라이프사이클 Hooks** | **기본 꺼짐(`off`)** | 없음 | 설정에서 「알리지 않음」 유지/선택 |
| **로컬 Stdio MCP (`history`)** | 기본 켜짐(읽기 전용 4도구) | 없음 | 설정에서 원클릭 끄기(주입 0) |

<p align="center">
  <img src="docs/screenshots/preview-settings.png" width="100%" alt="설정의 컨텍스트 한도 알림 및 AI 기록 검색(MCP 도구) 제어 카드" />
</p>

- **Sidecar 패널**(`sidecar.json`, `server.mjs`): 사용자 조작 시에만 로컬 `ConversationService`를 호출하며, SQLite는 읽기 전용으로 열고 메모·설정은 플러그인 전용 데이터 폴더에 원자적으로 저장합니다.
- **라이프사이클 Hooks**(`hooks.json`, `hooks/*.mjs`): 기본값 `off`로 즉시 `{}`를 반환합니다. 현재 대화 로그 끝부분만 읽기 전용으로 확인(심볼릭 링크 거부)하고 플러그인 데이터 폴더에 중복 방지 상태(최대 50건)만 기록하며, 입력은 `1 MiB`·`1200ms`로 제한되고(호스트 제한 `5s`) 오류 시 항상 **fail-open**(`{}` 반환)으로 대화를 방해하지 않습니다.
- **로컬 Stdio MCP (`history`)**(`mcp_config.json`, `history-mcp.mjs`, `history-query.mjs`): 4개 도구(`list_tags`, `search`, `get_brief`, `read_excerpt`) 모두 읽기 전용·비파괴로 선언되며 SQLite는 매 조회 후 즉시 닫고 자격 증명 자동 마스킹 및 휴지통·하위 에이전트 강제 제외를 적용합니다. 설정 파일 손상 시 **fail-closed**로 노출을 차단하며, 주 스위치를 끄면 즉시 빈 `tools/list`를 반환하고 호스트에 갱신을 알리며 `SKILL.md`에서도 셸 우회 스캔을 금지합니다.

---

## ❓ 자주 묻는 질문

**왼쪽 사이드바에 바로 가기가 표시되지 않습니다**

왼쪽 사이드바 바로 가기와 보관된 세션 수 배지는 Chrome DevTools Protocol(CDP)을 사용합니다. 이 기능을 이용하려면 `--remote-debugging-port=0`으로 Antigravity를 실행합니다. 오른쪽 플러그인 메뉴에서도 패널을 열 수 있습니다.

**패널이 열리지 않거나 SQLite 오류가 표시됩니다**

Sidecar에서 사용하는 Node.js가 `node:sqlite`를 지원하는지 확인합니다. 위「방법 2: AI 어시스턴트로 설치」의 확인 명령이 `function`을 출력하면 사용할 수 있습니다.

**오래된 세션에서 일부 메시지만 표시됩니다**

미리보기는 `transcript_full.jsonl`을 우선 읽고, 내용이 일치하면 `transcript.jsonl`과 결합합니다. 로그에서 본문을 읽을 수 없는 경우 검색 색인의 일부를 표시하고 본문이 불완전할 수 있음을 알립니다.

**내보낸 파일, 태그, 메모는 어디에 저장되나요?**

Markdown은 기본적으로 `~/Documents/Antigravity-Exports`에 저장되며, 설정에서 폴더 변경 및 자격 증명 마스킹·YAML Frontmatter(Obsidian 호환, 기본 꺼짐) 옵션을 켤 수 있습니다. 일괄 내보내기는 `index.md`가 포함된 전용 폴더를 생성합니다. 태그는 Antigravity에 반영 후 다시 읽어 확인하며, 메모와 이전 로컬 태그 기록은 Sidecar 데이터 폴더에 저장됩니다.

**컨텍스트 한도 알림이 뜨지 않아요. 켜거나 다른 플러그인과 함께 쓰려면?**

`v2.5.0`부터 기본 모드가 **「알리지 않음(`off`)」**입니다. 사용하려면 **「설정 → 컨텍스트 한도 알림」**에서 **「유사 플러그인 자동 양보(`auto`)」** 또는 **「항상 켜기(`on`)」**로 전환하세요. 자동 양보는 활성화된 다른 컨텍스트 가드 훅을 감지하면 중복 알림을 피하도록 양보하며, 경고(50–95%, 기본 75%)·긴급(60–98%, 기본 90%)·권장 상한(기본 400,000 토큰)과 알림 방식을 조정할 수 있습니다.

**AI 읽기 전용 기록 검색은 어떻게 쓰며, 끄거나 전환이 바로 반영되지 않으면 어떻게 하나요?**

활성화 상태에서는 채팅으로 과거 대화를 찾아 달라고 말하면 `history` MCP가 `list_tags` → `search` → `get_brief` → `read_excerpt` 순으로 마스킹된 요약과 발췌(기본 4,000자 제한)를 읽어 옵니다. **「설정 → AI 기록 검색(MCP 도구)」** 주 스위치를 끄면 빈 도구 목록(`[]`, 도구 주입 0)을 반환해 `v2.4.3` 상태로 되돌릴 수 있으며 휴지통·하위 에이전트는 항상 제외됩니다. 전환 후 현재 대화창에 이전 목록이 남아 있으면 **새 대화를 열면** 반영됩니다(최초 설치 시 필요하면 Antigravity를 한 번 재시작하세요).

**Antigravity 업데이트 후 일부 기능이 동작하지 않습니다**

보관은 내부 `ConversationService`를 사용하고 검색과 미리보기는 SQLite 검색 색인과 로그를 읽습니다. 문제가 발생하면 Antigravity 버전과 함께 알려 주세요. [문제 신고](https://github.com/YukiKaguraA/agy-archive-manager/issues) · [Sidecar 문서](https://antigravity.google/docs/sidecars/)

---

## 🛠️ 개발 및 테스트

저장소 루트에서 `node --test`를 실행합니다. 테스트는 모의 서비스와 임시 데이터를 사용하며, Node.js 22.15 이상의 22.x LTS 또는 24 LTS를 권장합니다.

---

## 📄 라이선스

이 프로젝트는 [MIT License](./LICENSE)에 따라 오픈 소스로 제공됩니다.

<p align="right"><a href="#readme-top">⬆ 맨 위로</a></p>
