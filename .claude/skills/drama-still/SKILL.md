---
name: drama-still
description: fal.ai의 Nano Banana 3(google/nano-banana-3)로 한국 TV 드라마 보도용 스틸 톤의 사진을 만들 때 사용. 막장드라마 대본의 장면을 스틸로 뽑거나, 레퍼런스 드라마 스틸과 같은 톤·퀄리티로 만들거나, 이미 만든 스틸을 다시 다듬을 때 쓴다. "드라마 스틸 만들어줘", "드라마톤 사진", "나노바나나로 장면 뽑아줘", "막장드라마 ○화 장면 이미지" 같은 요청에 쓴다.
---

# 드라마톤 스틸 만들기 (Nano Banana 3 · fal.ai)

이 PC 환경: Windows PowerShell 5.1. **Python, Node는 없음.** API 호출은 PowerShell `Invoke-RestMethod`로 한다.
키: 프로젝트 루트 `.env`의 `FAL_API_KEY` (스크립트가 알아서 찾는다). **키 값은 출력하거나 파일·답변에 적지 않는다.**

## 작업 순서

1. **원본 장면을 먼저 읽는다.**
   - 대본이 있으면 대본에서 장면을 고른다. 막장드라마는 `Week-1 숙제/막장드라마/막장드라마.md`이고, 등장인물 소개와 S#1~S#5 장면이 들어 있다.
   - 사용자가 "막장드라마 ○화"라고만 하면 반드시 대본 기준으로 만든다. 레퍼런스 사진은 **톤 참고용**이지 내용이 아니다. 대본 없이 장면을 지어내지 않는다.
   - 장면을 직접 골라야 하면 이미 만든 장면(`Week-3/class/프롬프트_기록.md` 참고)은 피하고, 대사·소품이 가장 막장다운 장면을 고른다. 어떤 장면을 왜 골랐는지 답변에 한 줄로 쓴다.

2. **인물 외형을 이전 컷과 맞춘다.**
   - 한책임: 30대 초반 한국 여성 대리(1화에서 팀장 승진). 어깨 길이의 부드러운 웨이브 흑발, 크림색 실크 블라우스(소매 걷음), 네이비 와이드 팬츠, 네이비 끈 사원증.
   - 두책임: 30대 초반 한국 남성 라이벌. 넘긴 머리, 차콜 정장.
   - 새 인물을 넣으면 외형을 `프롬프트_기록.md`에 적어서 다음 컷에도 똑같이 쓴다.
   - 실존 배우·유명인 얼굴을 따라 하지 않는다. 언제나 가상 인물로 만든다.

3. **아래 템플릿으로 영어 프롬프트를 쓴다.** `{ }` 부분만 장면에 맞게 바꾼다.
   ```text
   Official press still from a Korean {daily/weekend} makjang TV drama, episode {N}, scene {S#}, shot by the
   broadcaster's on-set stills photographer on an 85mm lens at f/2. {시간·장소 한 문장}.
   {구도: 예) Over-the-shoulder composition: in the left foreground, out of focus, ...}
   {주인공: 나이, 직업, 머리, 의상, 위치(right of center), 손동작, 시선, 표정과 감정}
   {배경: 장소를 알려주는 소품 3~5개 + 대본에 나오는 핵심 소품(예: 김치통)을 "clearly visible but softly blurred"로}
   Soft natural daylight from a window on the {left/right}, high-key, low contrast, clean slightly warm neutral
   color grading, natural skin texture, creamy background bokeh, medium shot from the waist up, eye level,
   polished Korean TV drama still photography, photorealistic.
   All products and appliances are generic and unbranded: no brand names, no logos, no readable labels or
   packaging text anywhere in the frame. No text overlay, no watermark, no subtitles.
   ```
   - 톤의 핵심은 **낮 자연광, 하이키, 낮은 콘트라스트, 살짝 따뜻한 뉴트럴 색감, 85mm 얕은 심도, 허리 위 미디엄샷**이다. 밤이나 비 오는 장면이어도 "polished press still" 질감은 그대로 둔다.
   - **"unbranded / no logos" 문장은 꼭 넣는다.** 빼면 맥심 같은 실제 브랜드 로고가 크게 나온다.
   - 화면에 넣을 한글은 따옴표로 정확히 쓴다(예: `stamped 'DNA 검사 결과서'`). 나노바나나3는 짧은 한글을 잘 쓴다.
   - 손에 뭘 들고 있으면 쥐는 법까지 쓴다(예: "right hand flat on the front, left hand under the bottom edge, five fingers on each hand").

4. **스크립트로 생성한다.** 기본값은 4:3, 2K, thinking high, 2장이다.
   ```powershell
   # 프롬프트를 UTF-8 파일로 스크래치패드에 저장한 뒤
   & ".claude\skills\drama-still\scripts\gen-still.ps1" -PromptFile "<스크래치패드>\prompt.txt" -OutFile (Join-Path (Get-Location).Path "Week-3\class\drama-ep1-s4_nano-banana-3.png")
   ```
   - 파일 이름 규칙은 `drama-ep{화}-s{장면}_nano-banana-3.png`이다. 두 번째 장은 `_2`가 붙는다.
   - 한글이 들어간 경로는 꼭 **인자로** 넘긴다. 스크립트 안에 한글 경로를 적으면 PowerShell 5.1에서 깨진다.
   - 2장 생성에 약 $0.19~0.23이 든다. 비용은 스크립트가 `cost:`로 출력한다.
   - 비교용으로 Seedream을 같이 돌리려면 `-Model 'bytedance/seedream/v5.5/text-to-image' -Count 1`을 쓴다.

5. **결과를 직접 보고 고른다.** 저장된 PNG를 Read로 열어서 아래를 확인한다.
   - 대본에 맞는지: 핵심 소품, 동작(구긴 종이컵 등), 표정
   - 손가락 수와 손 모양
   - 브랜드 로고나 이상한 글자가 없는지
   - 인물 외형이 이전 컷과 이어지는지
   - 고른 컷은 기본 파일 이름으로 바꾸고, 버린 컷은 휴지통으로 보낸다(`Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile` + `SendToRecycleBin`).

6. **고칠 게 있으면 text-to-image로 다시 뽑는다. edit은 쓰지 않는다.**
   - `google/nano-banana-3/edit`에 원본을 넣고 수정을 지시하면 원본과 거의 똑같이 나온다. 손도 블러도 안 바뀌고 $0.22만 든다(2026-12-12 확인).
   - 대신 고칠 점을 프롬프트 본문에 구체적으로 넣고 2장을 새로 뽑아서 고른다.

7. **기록한다.** `Week-3/class/프롬프트_기록.md`(또는 그 주차 폴더의 기록 파일)에 아래를 추가한다.
   - 장면 출처
   - 파일 표(파일, 모델, 크기, 비용)
   - 프롬프트 전문
   - 다시 뽑았다면 무엇을 바꿨고 결과가 어땠는지
   - 사용자가 지우라고 한 컷은 기록에서도 지운다.

8. **사용자에게 보여준다.** 고른 이미지를 SendUserFile(display: render)로 보낸다. 답변에는 대본에 맞춘 점, 아쉬운 점, 비용을 짧게 쓴다. 커밋은 사용자가 요청할 때만 한다.

## 알려진 한계 (Nano Banana 3)

1. **앞사람(전경 인물)이 잘 흐려지지 않는다.** "heavily out of focus"를 넣어도 선명하게 나오는 경우가 많다. 레퍼런스처럼 앞사람이 흐린 어깨 너머 구도가 꼭 필요하면 Seedream 5.5가 더 잘한다.
2. **사원증 안의 작은 글씨, 증명사진**은 뭉개질 수 있다. 크게 보이는 글씨는 따옴표로 한 줄만 지정한다.
3. 같은 프롬프트로 뽑아도 컷마다 구도가 크게 달라진다. 그래서 2장을 뽑아 고르는 게 기본이다.
