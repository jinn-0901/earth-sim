# earth-sim

A Living Virtual Earth — 현실의 지리 데이터를 바탕으로 가상의 인물들이 살아가는 세계를 탐험하는 프로젝트입니다.

## 배포
- GitHub Pages: https://jinn-0901.github.io/earth-sim/
- 저장소: https://github.com/jinn-0901/earth-sim
- `main` 브랜치에 변경 사항을 올리면 GitHub Actions가 사이트를 배포합니다.
- 저장소 Settings → Pages에서 Source를 GitHub Actions로 설정해야 합니다.

## 현재 기능
- MapLibre 기반 지구본 및 평면 지도
- OpenFreeMap / OpenStreetMap 지도와 3D 건물
- 주요 도시 이동 및 검색
- 1,024명의 가상 NPC 프로필과 위치 표시
- 시뮬레이션 시간과 배속 제어
- NPC별 대화 기록을 브라우저에 저장

## 제한
GitHub Pages는 정적 호스팅이므로 현재 NPC 대화는 브라우저에서 실행되는 로컬 시뮬레이션 응답입니다. 실제 생성형 AI 연결에는 API 키를 노출하지 않는 별도 백엔드가 필요합니다. NPC는 실제 거주자가 아닌 가상 데이터입니다.
