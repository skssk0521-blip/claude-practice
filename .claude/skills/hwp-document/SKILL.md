---
name: hwp-document
description: 한글(HWP) 문서를 만들거나 다른 문서(마크다운, 레시피, 보고서 등)를 .hwp로 변환·요약할 때 사용. 이 PC의 MS Word와 한컴오피스 2020을 COM으로 자동화해 HTML → .docx/.pdf → .hwp 순서로 만들고, 쪽수와 모양을 이미지로 확인한다. "hwp로 만들어줘", "한글 파일로", "한 장짜리 hwp 요약본", "워드/PDF/한글로 뽑아줘" 같은 요청에 쓴다.
---

# HWP 문서 만들기 (Windows · Word + 한컴오피스)

이 PC 환경(확인됨): Windows 10, Windows PowerShell 5.1, **MS Word 16 (COM)**, **한컴오피스 2020 (`HWPFrame.HwpObject` COM)**.
Node.js, Python, LibreOffice, pandoc, pdftoppm은 **없음**. 그래서 docx-js나 python-docx 대신 아래 방식을 쓴다.

## 작업 흐름

1. **HTML로 내용과 레이아웃 작성** (스크래치패드에, UTF-8)
   - 한 장짜리 요약본은 `templates/one-page-summary.html`을 복사해 내용만 바꾸면 된다. (상단 썸네일+제목, 재료 2열 표, 3×2 단계 사진 표, 팁)
   - 이미지는 `file:///C:/.../이미지.jpg` 절대 경로로 넣는다. 스크립트가 .docx 안에 이미지를 포함시킨다.
   - 쪽 설정은 `@page WordSection1 { size: 595.3pt 841.9pt; margin: ... }` + `<div class="WordSection1">` (A4).
   - 글꼴은 `"Malgun Gothic", "맑은 고딕"`.
   - 여러 쪽 문서의 쪽 나누기는 `style="page-break-before: always"`.
2. **Word로 .docx + .pdf 만들기**
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "<skill>\scripts\html2word.ps1" -Html "<abs.html>" -OutBase "<abs 경로, 확장자 없이>"
   ```
3. **한컴으로 .hwp 변환** (+ 한컴이 그린 미리보기 PDF)
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "<skill>\scripts\docx2hwp.ps1" -Src "<abs.docx>" -Dst "<abs.hwp>" -PreviewPdf "<스크래치패드\preview.pdf>"
   ```
   로그에 `pages: N`이 찍힌다. 한 장짜리 요청이면 반드시 `pages: 1`인지 확인한다.
4. **눈으로 확인**: PDF를 PNG로 바꿔 Read로 본다 (pdftoppm이 없어 Windows 내장 PDF API 사용).
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "<skill>\scripts\pdf2png.ps1" -Pdf "<abs.pdf>" -OutDir "<스크래치패드\pages>"
   ```
   Word가 만든 PDF와 한컴 미리보기 PDF를 **둘 다** 확인한다. 두 프로그램은 줄 간격이 조금 다르게 나온다.

결과물(.hwp/.docx/.pdf)은 사용자가 말한 폴더(예: `Week-1`)에 두고, 중간 파일은 스크래치패드에 둔다.

## 실행 방법 (중요)

- 스크립트는 `Start-Process powershell ... -PassThru -WindowStyle Hidden`으로 띄우고 `$p.WaitForExit(120000)`으로 기다린다. COM이 멈춰도 도구 호출 전체가 묶이지 않는다.
- 멈추면 남은 자동화 프로세스를 정리한다. **`/Automation` 인자가 있는 것만** 종료하고, 사용자가 직접 연 Word는 건드리지 않는다.
  ```powershell
  Get-CimInstance Win32_Process -Filter "Name='WINWORD.EXE'" | Where-Object { $_.CommandLine -match '/Automation' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false }
  ```
- 한글(한국어) 문자열을 .ps1 안에 직접 쓰지 않는다. PS 5.1은 BOM 없는 UTF-8 스크립트를 ANSI로 읽어 글자가 깨진다. 한국어는 HTML/JSON 파일에 두고 경로만 인자로 넘긴다.
- HTML을 PowerShell로 고칠 때는 `[IO.File]::ReadAllText(..., UTF8)` / `WriteAllText(..., UTF8Encoding $false)`를 쓴다.

## 겪었던 함정

- **Word COM으로 스타일 글꼴(`Styles.Item(-1).Font.Name` 등)을 바꾸면 멈춘다.** 그래서 Word에서 직접 문서를 조립하지 않고 HTML+CSS로 꾸민 뒤 Word로 연다.
- PowerShell 함수에 `-1`, `-63` 같은 값을 인자로 넘기면 문자열로 들어갈 수 있다. COM에 넘길 때는 `[int]`로 바꾼다.
- 한 장에 맞출 때 Word의 HTML 가져오기는 CSS `line-height`를 잘 반영하지 않는다. 이미지 크기, 쪽 여백, 표 칸 여백(padding)을 줄여 맞춘다. 본문 글자는 9pt 아래로 내리지 않는다. 한컴에서는 Word보다 살짝 짧게 나오는 편이지만, 결과는 항상 `pages:` 로그로 확인한다.
- 한컴에서는 표 밖 `border-bottom` 제목 밑줄이 일부 빠질 수 있다 (내용에는 문제 없음).
- 한컴 자동화는 파일에 접근할 때 **보안 승인 창**을 띄울 수 있다. 창이 뜨면 사용자에게 "접근 허용"을 직접 눌러 달라고 요청한다 (Claude가 대신 누르지 않는다). 스크립트는 그래서 한컴 창을 보이게 띄운다.

## rhwp 웹 뷰어 확인 (https://edwardkim.github.io/rhwp/)

- 데스크톱 앱의 내장 브라우저는 로컬 파일을 고를 수 없다. 외부 페이지에서 `127.0.0.1`로 보내는 요청도 막힌다(`ERR_BLOCKED_BY_CLIENT`). 그래서 자동 업로드가 되지 않는다.
- 대신 한컴 미리보기 PDF로 확인하거나, 사용자가 사이트를 열어 **파일 → 열기**로 .hwp를 직접 올려 보도록 안내한다. 사용자가 Claude in Chrome을 쓰라고 하면 그 확장의 파일 업로드 도구를 쓸 수 있다.

## 외부 API 키

이미지 생성 등에 API 키가 필요하면 환경 변수(예: `FAL_KEY`)로 받는다. 키를 파일이나 답변에 그대로 적지 않는다.
