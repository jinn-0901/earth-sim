# earth-sim

**A Living Virtual Earth** — 현실의 지리 데이터를 바탕으로 가상의 인물들이 살아가는 세계를 탐험하는 프로젝트입니다.

## GitHub Pages 배포

이 저장소는 서버 없이 실행되는 정적 사이트로 구성되어 있습니다.

1. GitHub 저장소 이름을 `earth-sim`으로 만듭니다.
2. 이 프로젝트의 파일을 저장소의 `main` 브랜치에 올립니다.
3. 저장소의 **Settings → Pages → Build and deployment**에서 Source를 **GitHub Actions**로 설정합니다.
4. `main` 브랜치에 push하면 `.github/workflows/deploy.yml`이 `public/` 폴더를 자동 배포합니다.

배포 주소: `https://jinn-0901.github.io/earth-sim/`

## 로컬 실행

Node.js가 설치되어 있다면 기존 개발 서버로 실행할 수 있습니다.

```bash
npm start
```

그 다음 `http://localhost:4173`을 엽니다.

## 현재 기능

- MapLibre 기반 지구본 및 평면 지도
- OpenFreeMap / OpenStreetMap 기반 지도와 3D 건물
- 주요 도시 이동 및 검색
- 1,024명의 가상 NPC 프로필과 위치 표시
- 시뮬레이션 시간과 배속 제어
- NPC별 대화 기록을 브라우저에 저장

## 현재 버전의 제한

- GitHub Pages는 정적 호스팅이므로 서버 API를 실행하지 않습니다.
- NPC 대화는 브라우저에서 실행되는 로컬 시뮬레이션 응답입니다. 실제 생성형 AI 대화를 연결하려면 API 키를 브라우저에 노출하지 않는 별도 백엔드가 필요합니다.
- NPC는 실제 거주자가 아닌 가상 데이터이며, 현재는 일부 주요 도시에 데모 인물이 생성됩니다.
- 지도 타일과 글꼴을 불러오려면 인터넷 연결이 필요합니다.
