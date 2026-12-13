# Bokgi.com (복기닷컴 · 복닷)

Chess.com 실전 기보에서 크게 손해 본 장면을 Stockfish 19로 추출해 최선의 수 찾기 퍼즐로 만들어 주는 복기 트레이너입니다.

- **라이브 웹앱 (GitHub Pages):** `https://dongsiki.github.io/bokgi/`
- **설치 없음 · 서버비 0원:** 접속해서 왼쪽 하단 **계정 분석**에 본인 Chess.com 아이디를 입력하면, 브라우저 내장 **Stockfish 19 WASM(`stockfish-19-lite-single.wasm`, 1.8MB)**이 Web Worker 병렬로 기보를 직접 분석하고 브라우저 `IndexedDB`에 저장합니다.
- **하이브리드 로컬 고속 모드:** 로컬에서 `node serve_trainer.mjs --open`(또는 `체스_복기_실행.bat`)으로 실행하면 로컬 멀티코어 네이티브 Stockfish를 자동 감지해 대량 대국을 고속 분석합니다.

## 주요 기능

- **누구나 아이디 입력 → 실시간 실수 추출:** 최근 10/30/60판 또는 전체 판 선택, Depth 12/14/15 조절, 계정별 `IndexedDB` 저장 및 원클릭 전환
- **SM-2 간격 반복 복습:** 오늘의 복습 / 전체 실수 / 집중 훈련(단계·유형·오프닝·손실 크기 필터)
- **실수 분석 대시보드:** 오프닝·미들·엔드게임 평균 손실(cp), 실수 유형 분포, 취약 오프닝 상위 5개, 최근 14일 연속 풀이 기록
- **키보드 단축키 & 접근성:** `H` 힌트 · `R` 다시 두기 · `S` 해답 · `N` 다음 퍼즐 · `F` 판 뒤집기 · 방향키/Enter 기물 이동 · 다크/라이트 모드 · JSON 백업 내보내기/가져오기

## 로컬 실행

```powershell
# 기본 정적 서버 (브라우저 Stockfish 19 WASM 모드)
uv run --no-project python -m http.server 8765 --bind 127.0.0.1 --directory docs

# 로컬 하이브리드 서버 (네이티브 Stockfish 연동 + 프록시)
node serve_trainer.mjs --open
```

## 테스트

```powershell
node --test tests/*.test.mjs
uv run --no-project --with-requirements pipeline/requirements.txt python -m unittest discover -s tests -p 'test_*.py'
node tests/check-dataset.mjs docs/data/puzzles.json
```

## 데이터와 라이선스

- 기본 탑재 데모 12문제: [Lichess Open Database (CC0)](https://database.lichess.org/) 실전 대국 기반 Stockfish 19 분석
- 브라우저 엔진: [Stockfish.js 19 (`lite-single`)](docs/vendor/stockfish/LICENSE) (GPLv3)
- 체스 규칙 엔진: [chess.js 1.4.0](docs/vendor/chess.js.LICENSE)
- 공개 기보 조회: [Chess.com PubAPI](https://support.chess.com/en/articles/9650547-what-is-the-pubapi)
