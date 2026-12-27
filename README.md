# EARTH SIM

현실의 지리 데이터를 바탕으로 도시를 구성하고, 3D 공간을 탐험하는 오픈월드 시뮬레이션 프로젝트입니다.

## 실행 버전

### 웹 버전 — Three.js
- 배포: https://jinn-0901.github.io/earth-sim/
- React와 Three.js 기반으로 브라우저에서 실행됩니다.
- OpenStreetMap의 도로·건물·녹지 데이터와 Open-Meteo 고도 데이터를 불러옵니다.
- 모바일 터치 조이스틱, 카메라 회전, 시간 변화, NPC와 차량이 포함됩니다.
- GitHub Actions가 `npm run build` 결과물인 `build/`를 GitHub Pages에 배포합니다.

로컬 실행:
```bash
npm install
npm start
```

### 네이티브 버전 — Unreal Engine 5
프로젝트: `Unreal/EarthSim/EarthSim.uproject`

- Unreal Engine 5.4 C++ 프로젝트
- Lumen 전역 조명 및 반사, Virtual Shadow Maps, TAA, 대기 효과 설정
- C++ 액터가 Overpass API에서 OSM 건물 외곽선과 도로 경로를 요청
- ProceduralMeshComponent로 건물 외벽·지붕과 도로 메시 생성
- 액터의 Latitude / Longitude 속성으로 중심 위치 변경 가능
- 기본 위치: 서울 성수동

Unreal 프로젝트는 별도의 네이티브 실행 대상입니다. GitHub Pages에서 Unreal Engine을 직접 실행할 수는 없습니다. 브라우저에서 UE 장면을 스트리밍하려면 별도 서버와 Pixel Streaming 구성이 필요합니다.

## 빌드 상태와 제한

- Three.js 웹 버전은 GitHub Actions에서 빌드 및 Pages 배포됩니다.
- Unreal 프로젝트 소스는 저장소에 포함되어 있지만, 이 작업 환경에는 Unreal Engine 툴체인이 없어 컴파일·패키징 검증은 수행하지 못했습니다.
- Unreal 프로젝트를 열 때 Unreal Engine 5.4와 기본 제공 Procedural Mesh Component 플러그인이 필요합니다.
- OSM은 건물 footprint와 도로 중심선을 제공하는 지도 데이터입니다. 모든 건물의 실제 3D 외관·실내·재질을 제공하지는 않으므로, 실제 사진측량 수준의 도시 모델과는 차이가 있습니다.
- Unreal 액터에는 건물·도로·지면용 PBR 머티리얼 슬롯이 노출되어 있어 프로젝트에서 전용 머티리얼을 지정할 수 있습니다.
