# 세션 관리 · Session Manager

**Google Antigravity에서 세션을 검색하고 미리 보며, 보관하거나 Markdown으로 내보낼 수 있습니다.**

[**简体中文**](./README.md) · [**English**](./README.en.md) · [**繁體中文**](./README.zh-TW.md) · [**日本語**](./README.ja.md) · [**한국어**](./README.ko.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.png" />
  <img src="docs/screenshots/hero-light.png" width="100%" alt="활성 세션을 기본으로 표시하는 세션 관리 패널" />
</picture>

Google Antigravity용 커뮤니티 플러그인입니다. 설정에서 한국어, 영어, 일본어, 중국어 간체 또는 중국어 번체를 선택할 수 있습니다. 세션 제목, 메시지, 태그, 메모는 원문으로 표시합니다.

## 사용 방법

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

<img src="docs/screenshots/preview-archived.png" width="100%" alt="보관된 세션의 검색 결과와 메시지 미리보기" />

상세 통계는 로컬 Usage Monitor 원장을 우선 사용합니다. 원장이 없거나 세션이 원장에 기록되지 않은 경우에는 사용 가능한 대화 로그 수치를 표시합니다. 원장 형식이 호환되지 않거나 파일을 읽을 수 없으면 경고를 표시합니다.

## 🆕 v2.4.1 변경점

- 최근 활동 시간으로 세션을 좁힐 수 있는 7가지 기간 필터가 추가되었습니다.
- 상세 통계에서 원장에 기록되지 않은 세션과 Usage Monitor 원장 오류를 구분합니다.
- 한국어 화면, Markdown 내보내기 항목 이름, 한국어 사용 안내가 추가되었습니다(5개 언어 지원).
- 캐시, 스냅샷 공유 및 일괄 작업 동시성을 개선하고 메모/태그/즐겨찾기 카드 제자리 업데이트와 라이트·다크 테마 스크롤바를 적용했습니다.

[전체 변경 이력](./CHANGELOG.md)

## 설치 및 업데이트

Antigravity 2.35.0 이상을 지원합니다. Sidecar를 실행할 Node.js에서 `node:sqlite`를 불러올 수 있어야 합니다. Node.js 22.13 이상의 22.x LTS 또는 24 LTS를 권장합니다.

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

직접 설치할 경우 `plugin.json`, `logo.svg`, `README.ko.md`를 포함한 README 5개, `CHANGELOG.md`, `LICENSE`, `docs/screenshots/`, `skills/`, `sidecars/`를 `~/.gemini/config/plugins/archive-manager/`로 복사합니다. Windows에서는 `%USERPROFILE%\.gemini\config\plugins\archive-manager\`입니다.

Antigravity에서 **Customizations → Plugins**로 이동해 **会话管理 (Session Manager)**를 활성화한 뒤 오른쪽 플러그인 메뉴에서 엽니다. 로컬에서 갱신한 소스를 적용할 때도 같은 설치 스크립트를 실행합니다.

## 자주 묻는 질문

**왼쪽 사이드바에 바로 가기가 표시되지 않습니다**

왼쪽 사이드바 바로 가기와 보관된 세션 수 배지는 Chrome DevTools Protocol(CDP)을 사용합니다. 이 기능을 이용하려면 `--remote-debugging-port=0`으로 Antigravity를 실행합니다. 오른쪽 플러그인 메뉴에서도 패널을 열 수 있습니다.

**패널이 열리지 않거나 SQLite 오류가 표시됩니다**

Sidecar에서 사용하는 Node.js가 `node:sqlite`를 지원하는지 확인합니다. 다음 명령이 `function`을 출력하면 사용할 수 있습니다.

```sh
node -e "import('node:sqlite').then(m => console.log(typeof m.DatabaseSync))"
```

**오래된 세션에서 일부 메시지만 표시됩니다**

미리보기는 `transcript_full.jsonl`을 우선 읽고, 내용이 일치하면 `transcript.jsonl`과 결합합니다. 로그에서 본문을 읽을 수 없는 경우 검색 색인의 일부를 표시하고 본문이 불완전할 수 있음을 알립니다.

**내보낸 파일, 태그, 메모는 어디에 저장되나요?**

Markdown은 기본적으로 `~/Documents/Antigravity-Exports`에 저장되며, 설정에서 폴더를 바꿀 수 있습니다. 세션에 추가한 태그는 Antigravity에서 갱신된 값을 다시 읽어 확인합니다. 메모, 태그 목록과 이전 버전의 로컬 태그 정보는 Sidecar 데이터 폴더에 저장됩니다. 로컬 태그와 Antigravity 태그가 서로 다르면 미리보기에서 두 값을 확인한 뒤 사용할 값을 선택할 수 있습니다.

**Antigravity 업데이트 후 일부 기능이 동작하지 않습니다**

보관은 내부 `ConversationService`를 사용하고 검색과 미리보기는 SQLite 검색 색인과 로그를 읽습니다. 문제가 발생하면 Antigravity 버전과 함께 알려 주세요. [문제 신고](https://github.com/YukiKaguraA/agy-archive-manager/issues) · [Sidecar 문서](https://antigravity.google/docs/sidecars/)

## 개발 및 테스트

저장소 루트에서 `node --test`를 실행합니다. 테스트는 모의 서비스와 임시 데이터를 사용하며, Node.js 22.15 이상의 22.x LTS 또는 24 LTS를 권장합니다. 화면을 변경했다면 `node tools/render-hero.mjs`로 밝은 테마와 어두운 테마의 스크린샷을 다시 만들 수 있습니다.

[변경 이력](./CHANGELOG.md) · [릴리스](https://github.com/YukiKaguraA/agy-archive-manager/releases) · [MIT 라이선스](./LICENSE)
