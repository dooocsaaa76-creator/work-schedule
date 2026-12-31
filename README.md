# 업무 일정

본사 안내 이미지를 올리면 날짜, 할 일, 링크를 찾아 달력에 정리하는 개인용 웹앱입니다.

- 접속 주소: https://ai-memo-1033c.web.app (구글 로그인)
- 저장소: Firebase Firestore. 지정한 계정 한 개만 읽고 쓸 수 있습니다 (`firestore.rules`, `public/js/firebase-config.js`의 `ownerUid`).
- 이미지 글자 인식은 브라우저 안에서 처리합니다. 외부 AI로 보내지 않습니다. 인식 모델은 처음 한 번만 내려받습니다.

## 구조

| 파일 | 역할 |
|---|---|
| `public/js/parser.js` | 안내 글에서 일정·링크를 찾는 규칙 |
| `public/js/ocr.js`, `src/ocr-worker.src.js` | 이미지 글자 인식 |
| `public/js/store.js` | Firebase 저장·로그인 |
| `public/js/academy.js` | 학원 행사 일정표의 '학원행사'를 읽기 전용으로 연동 |
| `public/js/app.js`, `public/style.css` | 화면 |

## 시험과 배포

```
node --test tests/parser.test.mjs
firebase deploy
```

`localhost`에서 주소 뒤에 `?demo`를 붙이면 Firebase 없이 시험할 수 있습니다.

## 글자 인식 작업자 다시 묶기

`src/ocr-worker.src.js`를 고친 경우에만 필요합니다.

```
npm i ppu-paddle-ocr@6.12.0 ppu-ocv@4.0.1 onnxruntime-web@1.23.2 esbuild@0.28.2 --legacy-peer-deps
npx esbuild src/ocr-worker.src.js --bundle --minify --format=esm --alias:onnxruntime-web=./node_modules/onnxruntime-web/dist/ort.wasm.min.mjs --outfile=public/js/ocr-worker.js
```

사용한 공개 소프트웨어: ppu-paddle-ocr(MIT), ONNX Runtime Web(MIT), PaddleOCR 모델(Apache-2.0), Pretendard(OFL).
