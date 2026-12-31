<script setup lang="ts">
/**
 * MapBody.vue: CesiumJS를 사용하여 3D 디지털 트윈 지도를 표시하고 관리하는 컴포넌트입니다.
 */
import { onMounted, ref, shallowRef, computed, onBeforeUnmount, watch } from 'vue';
import * as Cesium from 'cesium';
import { useMapStore } from '@/store/useMapStore';
import { useOceanStore } from '@/store/useOceanStore';
import { frameToPixels, smoothUpscale, fadeEdges, sstToColorInRange } from '@/utils/oceanColor';
import { deltaContourImage } from '@/utils/oceanContour';
import { sampleAt, type SampleResult } from '@/utils/oceanSample';
import { toValue, getCellSeries } from '@/services/oceanDataService';
import ClickCard from "@/components/map/ClickCard.vue";
import {lonLatToCell} from "@/utils/oceanSample";
import {useToastStore} from "@/store/useToastStore";
import ObsDetailModal from "@/components/map/ObsDetailModal.vue";
import TimeDock from "@/components/map/TimeDock.vue";
import OceanPanel from "@/components/map/OceanPanel.vue";
import { MAJOR_PORTS, type PortLandmark } from "@/constants/ports";
import { dailyAverage } from "@/utils/climatology";

const ION_TOKEN = import.meta.env.VITE_CESIUM_ACCESS_TOKEN as string | undefined;
if (!ION_TOKEN) {
  console.warn('[Cesium] VITE_CESIUM_ACCESS_TOKEN is not set. Initializing without world terrain.');
} else {
  Cesium.Ion.defaultAccessToken = ION_TOKEN;
}

// 뷰어는 반드시 shallowRef 로 둔다. ref 로 두면 Vue 가 Cesium 내부 객체까지 프록시로 감싸서,
// 지도에서 집은 엔티티가 우리가 넣은 것과 다른 객체가 된다. (불필요한 감시로 느려지기도 한다)
const cesiumViewer = shallowRef<Cesium.Viewer | null>(null);
const cesiumContainer = ref<HTMLElement | null>(null);
const mapStore = useMapStore();
const oceanStore = useOceanStore();

const initCesium = () => {
  if (cesiumViewer.value) {
    cesiumViewer.value.destroy();
    cesiumViewer.value = null;
  }
  oceanEntity = undefined;
  pillarEntities = [];
  clickHandler?.destroy();
  clickHandler = undefined;
  portEntities.clear();
  stopTracking?.();
  stopTracking = undefined;
  clickMarker = undefined; // viewer 와 함께 사라졌다
  clickPoint = undefined;
  clicked.value = null;
  anchor.value = null;

  if (cesiumContainer.value) {
    cesiumViewer.value = new Cesium.Viewer(cesiumContainer.value, {
      terrain: ION_TOKEN ? Cesium.Terrain.fromWorldTerrain() : undefined,
      animation: false, // 애니메이션 적용해서 시간 흐름 제어할 수 있게 함
      timeline: false, // 타임라인 바가 나와서 특정 시간대 조회할 수 있게 함
      navigationHelpButton: false, // 도움말 제공 (마우스 활용)
      sceneModePicker: false, // 2D/3D 모드 변경 가능
      baseLayerPicker: false, // 기본 레이어 선택 기능
      geocoder: false, // 위치 검색 기능
      homeButton: false,
      fullscreenButton: false,
      infoBox: false, // 세슘 기본 팝업 끄기
      selectionIndicator: false, // 클릭 시 나오는 초록색 테두리 끄기
      // scene3DOnly:true, // 3D 모드 고정
      creditContainer: document.createElement("div") // 크레딧 표시 영역 제거
    });

    dimBaseMap(cesiumViewer.value);
    addLandmarks(cesiumViewer.value);
    setupClick(cesiumViewer.value);

    // 한국 좌표로 초기 카메라 설정 (Cesium은 라디안 단위 사용)
    cesiumViewer.value.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(127.5, 36.5, 1000000.0)
    });
  }
};

// ── 수온 레이어
// 지금 지도에 올라가 있는 수온 그림 (지도 위에 깔린 직사각형). Vue 가 감시할 필요가 없어서 ref 가 아닌 일반 변수로 둔다.
// 그림이 바뀔 때마다 새 레이어를 만들어 끼우고 빼는 방식은 쓰지 않는다:
// 지구 타일이 빠진 레이어의 그림을 계속 붙들고 있어서, 옛 그림이 유령처럼 남아 겹쳐 보이기 때문이다.
// 대신 직사각형 하나를 두고 그 안의 그림(재질)만 바꿔 끼운다.
let oceanEntity: Cesium.Entity | undefined;

// 수온 그림을 몇 배로 키워서 올릴지 (해안선을 부드럽게 하기 위함)
const UPSCALE = 4;
// 전일 대비(윤곽 영역)는 경계선을 곡선으로 그려야 해서 더 촘촘하게 만든다.
const DELTA_UPSCALE = 8;
// 그림의 바깥 테두리를 안쪽으로 몇 칸(약 9km × 칸 수)에 걸쳐 서서히 투명하게 할지
const EDGE_FEATHER_CELLS = 8;

// ── 층 띄우기
// 수온 그림을 지구 표면에서 띄워 덮개처럼 보이게 함.
const lifted = ref(false);
const LIFT_HEIGHT = 120_000; // 덮개의 높이
// 3D로 띄었을 때 보이는 테두리와 기둥선의 색
const GUIDE_COLOR = Cesium.Color.fromCssColorString('#5ee0f0').withAlpha(0.6);
// 네 모서리에서 땅까지 내리는 기둥선. 그림이 떠 있다는 것을 알 수 있게 한다.
let pillarEntities: Cesium.Entity[] = [];

// lifted 값에 맞게 직사각형의 높이·테두리·기둥선을 맞춘다.
const applyLift = () => {
  const viewer = cesiumViewer.value;
  const manifest = oceanStore.manifest;
  const rectangle = oceanEntity?.rectangle;
  if (!viewer || !manifest || !rectangle) return;

  // 높이를 주면 땅에서 떨어지고, undefined 면 다시 지형에 붙는다.
  // Cesium.ConstantProperty는 Cesium에 값을 넣을 때 변하지 않는 값을 포장하는 것
  rectangle.height = lifted.value ? new Cesium.ConstantProperty(LIFT_HEIGHT) : undefined;
  // 테두리선은 높이를 준 직사각형에만 그릴 수 있다.
  rectangle.outline = new Cesium.ConstantProperty(lifted.value);
  rectangle.outlineColor = new Cesium.ConstantProperty(GUIDE_COLOR);

  if (lifted.value && pillarEntities.length === 0) {
    const { west, south, east, north } = manifest.bounds;
    const corners = [[west, south], [east, south], [east, north], [west, north]] as const;
    pillarEntities = corners.map(([lon, lat]) => viewer.entities.add({
      polyline: {
        positions: Cesium.Cartesian3.fromDegreesArrayHeights([lon, lat, 0, lon, lat, LIFT_HEIGHT]),
        arcType: Cesium.ArcType.NONE, // 지표를 따라 휘지 않는 직선
        width: 1.5,
        material: GUIDE_COLOR,
      },
    }));
  }
  pillarEntities.forEach((pillar) => { pillar.show = lifted.value; });
};

const toggleLift = () => {
  lifted.value = !lifted.value;
  closeCard(); // 높이가 바뀌면 눌러 둔 점의 위치가 어긋나므로 카드를 닫는다
  applyLift();

  if (!lifted.value) {
    resetView();
    return;
  }
  // 위에서 곧장 내려다보면 높이가 안 보이므로, 남쪽에서 비스듬히 본다.
  cesiumViewer.value?.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(127.5, 26.5, 900_000),
    orientation: { heading: 0, pitch: Cesium.Math.toRadians(-45), roll: 0 },
    duration: 1.5,
  });
};

// 지금 보기 방식(수온 / 전일 대비)에 맞는 이미지를 만든다. 보여줄 데이터가 없으면 undefined.
const buildImage = () => {
  const manifest = oceanStore.manifest;
  if (!manifest) return undefined;
  const { grid, encoding } = manifest;

  if (oceanStore.mode === 'delta') {
    const delta = oceanStore.deltaFrame;
    if (!delta) return undefined;
    // 변화량: 기준 이상 변한 곳만 부드러운 윤곽 영역으로
    const image = deltaContourImage(delta, grid, encoding, oceanStore.deltaThreshold, DELTA_UPSCALE);
    fadeEdges(image, EDGE_FEATHER_CELLS * DELTA_UPSCALE);
    return image;
  }

  const frame = oceanStore.frame;
  if (!frame) return undefined;
  // 수온: 칸마다 색을 칠하고, 한 칸이 9km 라서 계단처럼 보이는 해안선은 4배로 키우며 매끈하게 한다.
  const pixels = frameToPixels(frame, grid, encoding, sstToColorInRange(oceanStore.sstMin, oceanStore.sstMax));
  const image = smoothUpscale(pixels, grid.nx, grid.ny, UPSCALE);
  // 격자가 끝나는 곳에서 색이 뚝 끊겨 "네모난 그림"처럼 보이지 않게 가장자리를 서서히 투명하게 한다.
  fadeEdges(image, EDGE_FEATHER_CELLS * UPSCALE);
  return image;
};

const drawSst = (image: { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }) => {
  const viewer = cesiumViewer.value;
  const manifest = oceanStore.manifest;
  if (!viewer || !manifest) return;

  // 픽셀 버퍼 → 캔버스
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  // 붓(2D 컨텍스트)을 얻어서 픽셀 버퍼를 한 번에 캔버스에 찍는다.
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);

  if (!oceanEntity) {
    // 이 그림이 덮을 영역. 칸의 "중심"(lon0/lat0)이 아니라 칸의 "가장자리"(bounds)를 쓴다.
    // 인자 순서: 서, 남, 동, 북
    const { west, south, east, north } = manifest.bounds;
    oceanEntity = viewer.entities.add({
      rectangle: {
        coordinates: Cesium.Rectangle.fromDegrees(west, south, east, north),
        material: new Cesium.ImageMaterialProperty({ image: canvas, transparent: true }),
      },
    });
    applyLift();
  } else {
    // 이미 있는 직사각형은 그림만 바꿔 끼운다.
    const material = oceanEntity.rectangle?.material;
    if (material instanceof Cesium.ImageMaterialProperty) {
      material.image = new Cesium.ConstantProperty(canvas);
    }
    oceanEntity.show = true;
  }
};

// 지도 위의 수온(변화량) 그림을 숨긴다. 보여줄 데이터가 없을 때 쓴다.
const clearSst = () => {
  if (oceanEntity) oceanEntity.show = false;
};

// ── 지도를 클릭하면 그 지점의 수온을 구한다
// 클릭 이벤트를 받는 감시자. 직접 만든 것이라 viewer.destroy() 가 치워 주지 않으므로 우리가 destroy 해야 한다.
let clickHandler: Cesium.ScreenSpaceEventHandler | undefined;

// 클릭 지점을 지도 위에 표시하는 작은 점
let clickMarker: Cesium.Entity | undefined;
// 클릭한 지구 위의 점(3D). 카드를 이 점에 붙이려고 매 프레임 화면 위치로 바꾼다.
let clickPoint: Cesium.Cartesian3 | undefined;
// 카드 위치 추적(scene.preRender 구독)을 멈추는 함수
let stopTracking: (() => void) | undefined;

// 마지막으로 클릭한 "위치"만 저장한다. 아직 클릭 전이거나 닫았으면 null.
// 수온 값은 저장하지 않고 아래 computed 로 그때그때 구한다 → 날짜를 바꾸면 카드 값도 따라 바뀐다.
// 항만 마커를 눌렀으면 name 에 항만 이름이 들어간다.
const clicked = ref<{ lon: number; lat: number; name?: string } | null>(null);

// 카드를 붙일 화면 위치(지도 영역 안의 픽셀). 점이 지구 뒤편에 가려지면 null → 카드를 숨긴다.
// w, h 는 지도 영역의 크기 (카드가 화면 밖으로 잘리지 않는 방향을 고르는 데 쓴다)
const anchor = ref<{ x: number; y: number; w: number; h: number } | null>(null);

// 클릭 지점의 수온. 값을 못 구하면 null (격자 밖, 먼 육지)
const clickedSample = computed<SampleResult | null>(() => {
  const manifest = oceanStore.manifest;
  const frame = oceanStore.frame;
  const point = clicked.value;
  if (!manifest || !frame || !point) return null;
  return sampleAt(frame, point.lon, point.lat, manifest.grid, manifest.encoding);
});

// 같은 칸의 전일 대비(°C). 첫날이거나 값이 없으면 null
const clickedDelta = computed<number | null>(() => {
  const manifest = oceanStore.manifest;
  const delta = oceanStore.deltaFrame;
  const sample = clickedSample.value;
  if (!manifest || !delta || !sample) return null;
  return toValue(delta[sample.row * manifest.grid.nx + sample.col]!, manifest.encoding);
});

// 클릭 지점의 날짜별 수온(전체 기간). 큰 배열을 Vue 가 하나하나 감시할 필요가 없어서 shallowRef.
const clickedSeries = shallowRef<Int16Array | null>(null);
const seriesState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle');

// 시계열은 "어느 칸"인지만 바뀔 때 다시 받는다. (날짜를 바꿔도 같은 칸이면 그대로)
// sample 객체는 날짜가 바뀔 때마다 새로 만들어지므로, 비교용으로 "row,col" 문자열만 뽑아서 감시한다.
watch(
  () => {
    const s = clickedSample.value;
    return s ? `${s.row},${s.col}` : null;
  },
  async (key, _old, onCleanup) => {
    const s = clickedSample.value;
    if (key === null || !s) {
      clickedSeries.value = null;
      seriesState.value = 'idle';
      return;
    }

    // 다른 칸을 또 클릭하면 앞의 요청은 취소한다. (onCleanup 은 첫 await 전에 등록해야 한다)
    const controller = new AbortController();
    onCleanup(() => controller.abort());

    clickedSeries.value = null;
    seriesState.value = 'loading';
    try {
      const data = await getCellSeries(s.row, s.col, controller.signal);
      if (controller.signal.aborted) return;
      clickedSeries.value = data;
      seriesState.value = data ? 'ready' : 'idle'; // null = 시계열 파일이 없음 → 그래프 영역을 보여주지 않는다
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error('[series]', err);
      seriesState.value = 'error';
    }
  },
);

// 정수 배열 → °C 배열 (육지·빈 값은 null)
const clickedValues = computed<(number | null)[] | null>(() => {
  const manifest = oceanStore.manifest;
  const raw = clickedSeries.value;
  if (!manifest || !raw) return null;
  return Array.from(raw, (v) => toValue(v, manifest.encoding));
});

// 하루의 평균치 계산
const clickedAverage = computed<(number | null)[] | null>(() => {
  const manifest = oceanStore.manifest;
  const raw = clickedValues.value;

  if(!manifest || !raw) return null;

  return dailyAverage(raw, manifest.dates);
});

// 도크의 그래프 제목에 쓰는 지점 이름: 항만 이름, 없으면 좌표
const clickedLabel = computed(() => {
  const point = clicked.value;
  if (!point) return '';
  return point.name ?? `${point.lat.toFixed(2)}°N ${point.lon.toFixed(2)}°E`;
});

// 클릭 지점에 작은 점을 찍는다. 이미 있으면 위치만 옮긴다.
const showMarker = (viewer: Cesium.Viewer, point: Cesium.Cartesian3) => {
  if (!clickMarker) {
    clickMarker = viewer.entities.add({
      position: point,
      point: {
        // 수온 색(파랑→초록→노랑→빨강) 위에서도 눈에 띄도록 "어두운 점 + 흰 테두리".
        // 청록·분홍 같은 색은 바다 색과 섞여 보이지만, 검정/흰색 조합은 어떤 색 위에서도 구분된다.
        pixelSize: 11,
        color: Cesium.Color.fromCssColorString('#0b1220'),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 3,
        disableDepthTestDistance: Number.POSITIVE_INFINITY, // 지형에 가려도 보이게
      },
    });
  } else {
    clickMarker.position = new Cesium.ConstantPositionProperty(point);
    clickMarker.show = true;
  }
};

const closeCard = () => {
  clicked.value = null;
  clickPoint = undefined;
  if (clickMarker) clickMarker.show = false;
};

const setupClick = (viewer: Cesium.Viewer) => {
  clickHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);

  // click.position 은 "화면 위 픽셀 좌표" (Cartesian2: x, y). 아직 경도·위도가 아니다.
  clickHandler.setInputAction((click: { position: Cesium.Cartesian2 }) => {
    const manifest = oceanStore.manifest;
    const frame = oceanStore.frame;
    if (!manifest || !frame) return; // 데이터가 아직 안 왔으면 할 일이 없다

    // 항만 마커를 눌렀으면 눌린 픽셀 대신 그 항만의 위치를 쓴다.
    const port = pickPort(viewer, click.position);
    if (port) {
      clicked.value = { lon: port.lon, lat: port.lat, name: port.name };
      clickPoint = Cesium.Cartesian3.fromDegrees(port.lon, port.lat, port.height ?? 500);
      if (clickMarker) clickMarker.show = false; // 항만에는 마커가 이미 있다
      return;
    }

    //   지구 바깥(하늘, 우주)을 클릭하면 undefined 가 나온다. 그때는 그냥 return
    // 층을 띄웠으면 눈에 보이는 그림은 땅 위 LIFT_HEIGHT 에 있다. 같은 높이의 타원체에서 집어야 누른 곳이 맞는다.
    const ground = viewer.scene.globe.ellipsoid;
    const { x, y, z } = ground.radii;
    const surface = lifted.value
      ? new Cesium.Ellipsoid(x + LIFT_HEIGHT, y + LIFT_HEIGHT, z + LIFT_HEIGHT)
      : ground;
    const point = viewer.camera.pickEllipsoid(click.position, surface);
    if(point === undefined) return;

    //  라디안으로 변경
    const cartographic = Cesium.Cartographic.fromCartesian(point);
    const lon = Cesium.Math.toDegrees(cartographic.longitude);
    const lat = Cesium.Math.toDegrees(cartographic.latitude);

    // 미서비스 중인 해역을 관측하려 할 때 메시지를 표출한다.
    const coord = lonLatToCell(lon, lat, manifest.grid);
    if(coord === null) {
      closeCard();
      useToastStore().addToast('미개척 영역입니다.', 'info');
      return;
    }
    // 위치만 저장하면 수온·전일 대비는 clickedSample / clickedDelta 가 알아서 구한다.
    clicked.value = { lon, lat };
    clickPoint = point;
    showMarker(viewer, point);
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  // 항만 마커 위에서는 손가락 커서로 "누를 수 있음"을 알린다.
  clickHandler.setInputAction((move: { endPosition: Cesium.Cartesian2 }) => {
    viewer.scene.canvas.style.cursor = pickPort(viewer, move.endPosition) ? 'pointer' : '';
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

  // 카드를 클릭한 점에 붙여 둔다. 지구를 돌리거나 확대하면 점의 화면 위치가 달라지므로
  // 화면을 그리기 직전(preRender)마다 "3D 점 → 화면 픽셀"을 다시 계산한다.
  const toCamera = new Cesium.Cartesian3(); // 매 프레임 새로 만들지 않으려고 재사용하는 임시 벡터
  stopTracking = viewer.scene.preRender.addEventListener(() => {
    if (!clickPoint) {
      if (anchor.value) anchor.value = null;
      return;
    }
    // 점이 지구 뒤편에 가려졌는지 확인한다. 지구는 볼록하므로
    // "점에서 카메라로 향하는 방향"이 "그 점의 위쪽(수직 방향)"과 같은 쪽이면(내적 > 0) 보이는 점이다.
    const up = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(clickPoint);
    Cesium.Cartesian3.subtract(viewer.camera.positionWC, clickPoint, toCamera);
    const visible = Cesium.Cartesian3.dot(up, toCamera) > 0;
    const pixel = visible ? viewer.scene.cartesianToCanvasCoordinates(clickPoint) : undefined;
    if (!pixel) {
      if (anchor.value) anchor.value = null;
      return;
    }
    // 같은 자리면 값을 바꾸지 않는다. (매 프레임 새 객체를 넣으면 Vue 가 매번 화면을 다시 그린다)
    const x = Math.round(pixel.x);
    const y = Math.round(pixel.y);
    const w = viewer.scene.canvas.clientWidth;
    const h = viewer.scene.canvas.clientHeight;
    const a = anchor.value;
    if (a?.x !== x || a?.y !== y || a?.w !== w || a?.h !== h) anchor.value = { x, y, w, h };
  });
};

// 지금 상태에 맞는 수온(변화량) 그림을 지도에 그린다. 보여줄 데이터가 없으면 숨긴다.
const redrawSst = () => {
  const image = buildImage();
  if (image) drawSst(image);
  else clearSst();
};

// 지도 그림에 영향을 주는 값이 하나라도 바뀌면 다시 그린다.
// (새 frame·deltaFrame 도착, 보기 방식, 전일 대비 표시 기준, 수온 표시 구간)
watch(
  [
    () => oceanStore.frame,
    () => oceanStore.deltaFrame,
    () => oceanStore.mode,
    () => oceanStore.deltaThreshold,
    () => oceanStore.sstMin,
    () => oceanStore.sstMax,
  ],
  redrawSst,
);

onMounted(() => {
  initCesium();
  oceanStore.init();
  // 다른 화면에 갔다가 돌아오면 store 에는 이미 frame 이 있어서 watch 가 울리지 않는다. 한 번 직접 그려 준다.
  redrawSst();
});

// 컴포넌트가 소멸되기 직전에 호출 (메모리 누수 방지를 위한 객체 제거)
onBeforeUnmount(() => {
  clickHandler?.destroy();
  stopTracking?.();
  if (cesiumViewer.value) {
    cesiumViewer.value.destroy();
  }
});

// 뷰를 한국 해역 중심으로 초기화
const resetView = () => {
  if(cesiumViewer.value) {
    cesiumViewer.value.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(127.5, 36.5, 1200000.0),
      duration: 1.5,
      easingFunction: Cesium.EasingFunction.QUADRATIC_IN_OUT,
    });
  }
}

// 바탕 지도를 어둡고 옅게 눌러서, 수온 색과 마커가 앞에 나오게 한다.
const dimBaseMap = (viewer: Cesium.Viewer) => {
  const base = viewer.imageryLayers.length > 0 ? viewer.imageryLayers.get(0) : undefined;
  if (!base) return;
  base.brightness = 0.5;
  base.saturation = 0.3;
  base.contrast = 1.05;
};

// 마커의 "고리 + 가운데 점" 그림. 선명하게 보이도록 2배 크기로 그린다.
const createPortIcon = () => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const circle = (r: number) => { ctx.beginPath(); ctx.arc(24, 24, r, 0, Math.PI * 2); };

  circle(18);
  ctx.strokeStyle = 'rgba(6, 10, 19, 0.75)';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.strokeStyle = '#5ee0f0';
  ctx.lineWidth = 3;
  ctx.stroke();

  circle(9);
  ctx.fillStyle = '#e7eef8';
  ctx.fill();
  ctx.strokeStyle = '#06101c';
  ctx.lineWidth = 3;
  ctx.stroke();
  return canvas;
};

// 마커 엔티티 → 항만. 클릭한 것이 어느 항만인지 찾는 데 쓴다.
const portEntities = new Map<Cesium.Entity, PortLandmark>();

const pickPort = (viewer: Cesium.Viewer, position: Cesium.Cartesian2) => {
  const picked = viewer.scene.pick(position);
  return picked?.id instanceof Cesium.Entity ? portEntities.get(picked.id) : undefined;
};

// 대표 항만 랜드마크 마킹
const addLandmarks = (viewer: Cesium.Viewer, portList: PortLandmark[] = MAJOR_PORTS) => {
  const accent = Cesium.Color.fromCssColorString('#5ee0f0');
  const icon = createPortIcon();
  // 움직임을 줄이도록 설정한 사용자에게는 퍼지는 고리를 그리지 않는다.
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 2.4초마다 0 → 1 을 반복하는 값
  const phase = () => (performance.now() % 2400) / 2400;

  portList.forEach(port => {
    const entity = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(port.lon, port.lat, port.height ?? 500),
      billboard: {
        image: icon,
        width: 24,
        height: 24,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      label: {
        text: port.name,
        font: '500 24px "Noto Sans KR", sans-serif', // 2배로 그리고 절반으로 줄여 글자를 선명하게
        scale: 0.5,
        fillColor: Cesium.Color.fromCssColorString('#e7eef8'),
        outlineColor: Cesium.Color.fromCssColorString('#060a13'),
        outlineWidth: 7,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        pixelOffset: new Cesium.Cartesian2(15, 0),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      // 바깥으로 퍼지며 사라지는 고리 (속은 비우고 테두리만)
      point: reduceMotion ? undefined : {
        pixelSize: new Cesium.CallbackProperty(() => 14 + phase() * 24, false),
        color: Cesium.Color.TRANSPARENT,
        outlineColor: new Cesium.CallbackProperty(() => accent.withAlpha(0.85 * (1 - phase())), false),
        outlineWidth: 1.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });
    portEntities.set(entity, port);
  });
}
</script>

<template>
  <!-- 위: 지도와 그 위에 띄우는 패널 / 아래: 시간 도크 -->
  <main class="relative z-0 flex min-w-0 flex-1 flex-col">
   <div class="relative min-h-0 flex-1 overflow-hidden">
    <div ref="cesiumContainer" class="absolute inset-0"></div>

    <!-- 리셋 버튼 (좁은 화면에서는 레이어 패널과 겹치지 않게 아래로) -->
    <div class="absolute top-4 right-4 z-10 flex flex-col gap-2 max-sm:top-auto max-sm:right-2 max-sm:bottom-2">
      <button
          @click="resetView"
          class="glass flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-200 transition hover:text-neon-cyan active:scale-95"
      >
        <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
        한국 해역 보기
      </button>
      <button
          @click="toggleLift"
          :aria-pressed="lifted"
          class="glass flex items-center gap-1.5 px-3 py-1.5 text-xs transition hover:text-neon-cyan active:scale-95"
          :class="lifted ? 'text-neon-cyan' : 'text-slate-200'"
      >
        <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5" />
        </svg>
        {{ lifted ? '지도에 붙이기' : '3D로 띄우기' }}
      </button>
    </div>

    <!-- 클릭한 지점 옆에 붙는 수온 카드 -->
    <ClickCard
      v-if="clicked && anchor"
      :lon="clicked.lon"
      :lat="clicked.lat"
      :name="clicked.name"
      :sample="clickedSample"
      :delta="clickedDelta"
      :average="clickedAverage?.[oceanStore.selectedIndex ?? 0] ?? null"
      :x="anchor.x"
      :y="anchor.y"
      :bounds="{ w: anchor.w, h: anchor.h }"
      :values="clickedValues"
      :date="oceanStore.selectedDate ?? ''"
      :current="oceanStore.selectedIndex ?? 0"
      @close="closeCard"
    />

    <!-- 좌상단 패널: 보기 방식 선택 + 범례 -->
    <OceanPanel />
   </div>

    <!-- 하단 도크: 날짜 조절 + 누른 지점의 수온 시계열 -->
    <TimeDock
      v-if="oceanStore.manifest"
      v-model="oceanStore.selectedIndex"
      :dates="oceanStore.manifest.dates"
      :loading="oceanStore.isLoadingFrame"
      :values="clickedValues"
      :series-state="seriesState"
      :label="clickedLabel"
      :average="clickedAverage"
    />
    <!-- 조위관측소 상세 모달 -->
    <ObsDetailModal />
  </main>
</template>

<style scoped>
</style>
