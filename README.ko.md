<a id="readme-top"></a>

<div align="center">

<img src="logo.svg" width="96" height="96" alt="세션 관리 Logo" />

# 세션 관리 · Session Manager

**Google Antigravity 세션을 검색하고 미리 보며, 보관하거나 Markdown으로 내보내는 관리 패널**

작업공간 탐색 · 전문 검색 · 복원 없는 미리보기 · 휴지통 · 태그 관리 · Markdown 내보내기 · 5개 언어 지원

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

검색어 강조 표시, `F3` 이동, 상세 통계, 보관 및 실행 취소, 태그 관리, 언어 전환을 한눈에 확인해 보세요:

<p align="center">
  <img src="docs/screenshots/demo.webp" width="100%" alt="검색, 미리보기, 상세 통계, 보관 실행 취소 및 언어 전환 애니메이션 데모" />
</p>

---

## ✨ 사용 방법

상단에서 「대화 목록」, 「태그」, 「설정」을 전환합니다. 패널을 열면 「활성」 탭에서 최근에 업데이트된 작업공간이 펼쳐집니다. 각 작업공간은 한 번에 최대 50개의 세션을 불러옵니다. 세션 카드에는 사용자 턴 수, 단계 수, 파일 수와 저장 용량이 표시됩니다.

| 작업 | 방법 |
| --- | --- |
| 세션 검색 | 검색창 오른쪽에서 정확한 문구 또는 키워드 검색을 선택합니다. 작업공간, 그룹, 태그로 범위를 좁히고 강조 표시된 검색 결과를 확인할 수 있습니다. |
| 최근 활동 시간으로 필터링 | 「전체 기간」에서 오늘, 이번 주, 지난주, 이번 달, 지난달, 올해 또는 이전을 선택합니다. 최근 활동 시간을 기준으로 하며, 주는 월요일에 시작합니다. |
| 보관 및 복원 | 세션 카드나 미리보기 도구 모음에서 보관하거나 복원합니다. 여러 세션을 한 번에 처리하고 작업을 실행 취소할 수도 있습니다. |
| 휴지통에서 복원 | 휴지통으로 이동하면 세션이 보관됩니다. 복원하면 이전 보관 상태로 돌아가며, 확인 후 영구 삭제할 수도 있습니다. 기본 보관 기간은 7일이며 설정에서 1~365일로 바꿀 수 있습니다. |
| 긴 메시지 읽기 | 미리보기에서 서식과 원문을 전환할 수 있습니다. 접힌 메시지를 펼치거나 `F3`, `Shift+F3`를 눌러 다음 또는 이전 검색 결과로 이동합니다. |
| 메시지 또는 턴 복사 | 메시지 카드를 오른쪽 클릭한 뒤 「메시지 전문 복사」 또는 「대화 턴 전체 복사」를 선택합니다. 접힌 메시지도 전문이 복사됩니다. |
| 상세 통계 확인 | 미리보기에서 「통계」를 열면 턴 수, 도구 호출, 로그에 기록된 파일 변경을 확인하고 디스크에 남아 있는 파일을 열 수 있습니다. |
| 태그 관리 | 태그를 만들고, 검색하고, 정렬하거나 이름을 변경하고 병합합니다. 태그로 세션을 필터링하거나 미리보기에서 기존 태그를 추가할 수 있습니다. |
| 표시 이름과 내보내기 | 「설정 → 메시지 카드 표시 이름」에서 사용자 및 어시스턴트 이름을 지정하면 메시지 카드와 Markdown에 함께 적용됩니다. 필드를 비워 두면 현재 언어의 기본 이름을 씁니다. |

<p align="center">
  <img src="docs/screenshots/preview-archived.png" width="100%" alt="보관된 세션의 검색 결과와 메시지 미리보기" />
</p>

---

## 🔗 Usage Monitor 연동

[**Usage & Speed Monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor)를 함께 사용하면 미리보기의 「통계」가 별도 설정 없이 로컬 토큰 원장을 **읽기 전용**으로 자동 조회합니다:

| 항목 | 대화 로그만 사용 (미설치 / 미기록) | Usage Monitor 원장 연동 |
| :--- | :---: | :---: |
| 턴 수, 도구 호출, 파일 변경 | ✅ | ✅ |
| 입력 / 캐시 읽기 / 출력 토큰, 캐시 적중률, 모델별 분포 | ✅ 대화 로그 값 사용 (기록 시) | ✅ 로컬 읽기 전용 원장 사용 |
| 추론 / 응답 토큰 세부 구분 | — | ✅ |
| 평균 토큰/초, 평균 TTFT, 최대 컨텍스트 사용량 및 비율 | — | ✅ |

<p align="center">
  <img src="docs/screenshots/preview-stats.png" width="100%" alt="상세 통계: Usage Monitor 로컬 원장의 토큰 및 모델별 사용량" />
</p>

- 통계 카드 상단에 데이터 출처(`Usage Monitor` 또는 「대화 로그」)가 표시되며, 원장에 기록되지 않은 세션과 원장 오류를 구분해 안내합니다.
- 원장이 없거나 세션이 미기록 상태이거나 형식이 호환되지 않을 때는 오류 시에만 경고를 띄우고 대화 로그 수치로 안전하게 폴백합니다. Usage Monitor 데이터에는 절대 쓰기 작업을 하지 않습니다.

> 감사 말씀: 깔끔하고 안정적인 로컬 사용량 원장 구조를 제공해 주신 [**yuhuan-dev/antigravity-usage-monitor**](https://github.com/yuhuan-dev/antigravity-usage-monitor)에 감사드립니다. 덕분에 비침습적인 방식으로 더 풍부한 세션별 토큰·속도 통계를 보여드릴 수 있게 되었습니다.

---

## 🆕 v2.5.0 변경점

- 읽기 전용 `history` MCP 서버를 내장하고 단계별 조회 도구 4종(`list_tags`, `search`, `get_brief`, `read_excerpt`)을 추가해 AI가 자동 마스킹된 과거 대화를 필요한 만큼만 조회할 수 있습니다(휴지통 및 하위 에이전트 대화는 항상 제외).
- 설정에 AI 기록 검색 스위치를 추가해 끄면 빈 도구 목록을 반환하고 호스트에 갱신을 알려 도구 주입을 완전히 중단할 수 있으며, 보관된 대화 포함 여부도 별도로 제어할 수 있습니다.
- 컨텍스트 한도 알림에 「알리지 않음」(`off`) 모드를 추가해 기본값으로 설정하고, `PreInvocation` 훅에서 `systemMessage.metadata` 출력을 제거해 호스트 역직렬화 오류를 해결했습니다.

[전체 변경 이력](./CHANGELOG.md)

---

## 🚀 설치 및 업데이트

Antigravity 2.35.0 이상을 지원합니다. Sidecar를 실행할 Node.js에서 `node:sqlite`를 불러올 수 있어야 합니다. Node.js 22.13 이상의 22.x LTS 또는 24 LTS를 권장합니다.

### 방법 1: AI 어시스턴트로 설치 (권장)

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

### 방법 2: 설치 스크립트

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

## ❓ 자주 묻는 질문

**왼쪽 사이드바에 바로 가기가 표시되지 않습니다**

왼쪽 사이드바 바로 가기와 보관된 세션 수 배지는 Chrome DevTools Protocol(CDP)을 사용합니다. 이 기능을 이용하려면 `--remote-debugging-port=0`으로 Antigravity를 실행합니다. 오른쪽 플러그인 메뉴에서도 패널을 열 수 있습니다.

**패널이 열리지 않거나 SQLite 오류가 표시됩니다**

Sidecar에서 사용하는 Node.js가 `node:sqlite`를 지원하는지 확인합니다. 위「방법 1: AI 어시스턴트로 설치」의 확인 명령이 `function`을 출력하면 사용할 수 있습니다.

**오래된 세션에서 일부 메시지만 표시됩니다**

미리보기는 `transcript_full.jsonl`을 우선 읽고, 내용이 일치하면 `transcript.jsonl`과 결합합니다. 로그에서 본문을 읽을 수 없는 경우 검색 색인의 일부를 표시하고 본문이 불완전할 수 있음을 알립니다.

**내보낸 파일, 태그, 메모는 어디에 저장되나요?**

Markdown은 기본적으로 `~/Documents/Antigravity-Exports`에 저장되며, 설정에서 폴더를 바꿀 수 있습니다. 세션에 추가한 태그는 Antigravity에서 갱신된 값을 다시 읽어 확인합니다. 메모, 태그 목록과 이전 버전의 로컬 태그 정보는 Sidecar 데이터 폴더에 저장됩니다. 로컬 태그와 Antigravity 태그가 서로 다르면 미리보기에서 두 값을 확인한 뒤 사용할 값을 선택할 수 있습니다.

**Antigravity 업데이트 후 일부 기능이 동작하지 않습니다**

보관은 내부 `ConversationService`를 사용하고 검색과 미리보기는 SQLite 검색 색인과 로그를 읽습니다. 문제가 발생하면 Antigravity 버전과 함께 알려 주세요. [문제 신고](https://github.com/YukiKaguraA/agy-archive-manager/issues) · [Sidecar 문서](https://antigravity.google/docs/sidecars/)

---

## 🛠️ 개발 및 테스트

저장소 루트에서 `node --test`를 실행합니다. 테스트는 모의 서비스와 임시 데이터를 사용하며, Node.js 22.15 이상의 22.x LTS 또는 24 LTS를 권장합니다. 화면을 변경했다면 `node tools/render-hero.mjs` 및 `node tools/render-demo.mjs`로 정적 스크린샷과 데모 애니메이션을 다시 생성할 수 있습니다.

---

## 📄 라이선스

이 프로젝트는 [MIT License](./LICENSE)에 따라 오픈 소스로 제공됩니다.

<p align="right"><a href="#readme-top">⬆ 맨 위로</a></p>
