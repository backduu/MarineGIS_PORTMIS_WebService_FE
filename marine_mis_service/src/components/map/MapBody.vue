<script setup lang="ts">
/**
 * MapBody.vue: CesiumJS를 사용하여 3D 디지털 트윈 지도를 표시하고 관리하는 컴포넌트입니다.
 */
import { onMounted, ref, onBeforeUnmount, watch } from 'vue';
import * as Cesium from 'cesium';
import { useMapStore } from '@/store/useMapStore';
import { useOceanStore } from '@/store/useOceanStore';
import { frameToPixels, sstToColor, deltaToColor, type RGBA } from '@/utils/oceanColor';
import ObsDetailModal from "@/components/map/ObsDetailModal.vue";
import TimeSlider from "@/components/map/TimeSlider.vue";
import OceanPanel from "@/components/map/OceanPanel.vue";
import { MAJOR_PORTS, type PortLandmark } from "@/constants/ports";

const ION_TOKEN = import.meta.env.VITE_CESIUM_ACCESS_TOKEN as string | undefined;
if (!ION_TOKEN) {
  console.warn('[Cesium] VITE_CESIUM_ACCESS_TOKEN is not set. Initializing without world terrain.');
} else {
  Cesium.Ion.defaultAccessToken = ION_TOKEN;
}

const cesiumViewer = ref<Cesium.Viewer | null>(null);
const cesiumContainer = ref<HTMLElement | null>(null);
const mapStore = useMapStore();
const oceanStore = useOceanStore();

const initCesium = () => {
  if (cesiumViewer.value) {
    cesiumViewer.value.destroy();
    cesiumViewer.value = null;
  }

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

    addLandmarks(cesiumViewer.value);

    // 한국 좌표로 초기 카메라 설정 (Cesium은 라디안 단위 사용)
    cesiumViewer.value.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(127.5, 36.5, 1000000.0)
    });
  }
};

// ── 수온 레이어
// 지금 지도에 올라가 있는 수온 그림. Vue 가 감시할 필요가 없어서 ref 가 아닌 일반 변수로 둔다.
let sstLayer: Cesium.ImageryLayer | undefined;
// 그림 만드는 중에 날짜가 또 바뀌었는지 확인하기 위한 번호표 (오래된 요청 무시용)
let drawCount = 0;

// 옛 레이어를 파괴(destroy)하기까지 기다리는 시간(ms)
const LAYER_DESTROY_DELAY_MS = 3000;

// 레이어를 지도에서 빼되, 파괴는 잠시 뒤로 미룬다.
// 바로 파괴하면 아직 로딩 중인 지구 타일이 그 레이어를 참조하고 있어서
// "This object was destroyed" 오류로 렌더링이 멈춘다. (날짜를 빠르게 넘길 때 발생)
const removeLayerSafely = (viewer: Cesium.Viewer, layer: Cesium.ImageryLayer) => {
  viewer.imageryLayers.remove(layer, false);
  setTimeout(() => {
    if (!layer.isDestroyed()) layer.destroy();
  }, LAYER_DESTROY_DELAY_MS);
};

// colorOf: 값을 색으로 바꾸는 함수. 수온이면 sstToColor, 변화량이면 deltaToColor
const drawSst = async (frame: Int16Array, colorOf: (v: number | null) => RGBA = sstToColor) => {
  const viewer = cesiumViewer.value;
  const manifest = oceanStore.manifest;
  if (!viewer || !manifest) return;

  const myCount = ++drawCount;
  const { nx, ny } = manifest.grid;

  // 픽셀 버퍼 → 캔버스 → 이미지 주소
  const pixels = frameToPixels(frame, manifest.grid, manifest.encoding, colorOf);
  const canvas = document.createElement('canvas');
  canvas.width = nx;
  canvas.height = ny;
  // 붓(2D 컨텍스트)을 얻어서 픽셀 버퍼를 한 번에 캔버스에 찍는다.
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.putImageData(new ImageData(pixels, nx, ny), 0, 0);

  // 이 그림이 덮을 영역. 칸의 "중심"(lon0/lat0)이 아니라 칸의 "가장자리"(bounds)를 쓴다.
  // 인자 순서: 서, 남, 동, 북
  const { west, south, east, north } = manifest.bounds;
  const rectangle = Cesium.Rectangle.fromDegrees(west, south, east, north);

  // 이미지를 "한 장짜리 타일"로 만든다. (이미지 로딩을 기다리므로 await)
  const provider = await Cesium.SingleTileImageryProvider.fromUrl(canvas.toDataURL(), { rectangle });

  // 기다리는 사이 더 새로운 요청이 시작됐다면, 이 그림은 이미 낡았으니 버린다.
  if (myCount !== drawCount) return;

  // 새 레이어를 먼저 올리고 옛 레이어를 지운다. (반대로 하면 그 사이에 지도가 깜빡인다)
  // (add 는 아무것도 돌려주지 않으므로, 레이어를 먼저 변수로 만들어 둔다)
  const newLayer = new Cesium.ImageryLayer(provider);
  viewer.imageryLayers.add(newLayer);
  if (sstLayer) removeLayerSafely(viewer, sstLayer);
  sstLayer = newLayer;
};

// 지도 위의 수온(변화량) 그림을 지운다. 보여줄 데이터가 없을 때 쓴다. (예: 첫날의 전일 대비)
const clearSst = () => {
  drawCount++; // 그리는 중이던 요청이 있다면 그것도 무효로 만든다
  const viewer = cesiumViewer.value;
  if (viewer && sstLayer) {
    removeLayerSafely(viewer, sstLayer);
    sstLayer = undefined;
  }
};

// 새 frame 이 도착하거나, 보기 방식(수온/전일 대비)이 바뀔 때마다 다시 그린다.
watch(
  [() => oceanStore.frame, () => oceanStore.deltaFrame, () => oceanStore.mode],
  () => {
    const isDelta = oceanStore.mode === 'delta';
    const data = isDelta ? oceanStore.deltaFrame : oceanStore.frame;
    if (data) drawSst(data, isDelta ? deltaToColor : sstToColor);
    else clearSst();
  },
);

onMounted(() => {
  initCesium();
  oceanStore.init();
});

// 컴포넌트가 소멸되기 직전에 호출 (메모리 누수 방지를 위한 객체 제거)
onBeforeUnmount(() => {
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

// 대표 항만 랜드마크 마킹
const addLandmarks = (viewer: Cesium.Viewer, portList: PortLandmark[] = MAJOR_PORTS) => {
  const baseColor = Cesium.Color.fromCssColorString('#3b82f6');

  portList.forEach(port => {
    viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(port.lon, port.lat, port.height ?? 500),
      label: {
        text: port.name,
        font: 'bold 12px sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -10),
        disableDepthTestDistance: Number.POSITIVE_INFINITY
      },
      point: {
        pixelSize: new Cesium.CallbackProperty((time) => {
          const seconds = time.secondsOfDay;
          const pulse = Math.abs(Math.sin(seconds * 2.5)); // 속도 조절
          return 8 + pulse * 10;
        }, false),
        color: new Cesium.CallbackProperty((time) => {
          const seconds = time.secondsOfDay;
          const pulse = Math.abs(Math.sin(seconds * 2.5));
          return baseColor.withAlpha(0.6 + pulse * 0.4); // 0.6 ~ 1.0 사이 투명도
        }, false),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: new Cesium.CallbackProperty((time) => {
          const seconds = time.secondsOfDay;
          return 1 + Math.abs(Math.sin(seconds * 2.5)) * 2;
        }, false),

        disableDepthTestDistance: Number.POSITIVE_INFINITY
      }
    });
  });
}
</script>

<template>
  <!-- 지도가 그려질 컨테이너 영역 -->
  <main class="flex-1 relative z-0">
    <div ref="cesiumContainer" style="height: 100%; width: 100%;"></div>

    <!-- 리셋 버튼 -->
    <div class="absolute top-5 right-5 z-10 flex flex-col gap-2">
      <button
          @click="resetView"
          class="flex items-center gap-1.5 rounded-lg border border-white/10 bg-cy-panel/70 backdrop-blur-md shadow-lg shadow-black/30 text-slate-200 px-3 py-1.5 text-xs transition hover:bg-white/10 hover:text-white active:scale-95"
      >
        <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
        한국 해역 보기
      </button>
    </div>

    <!-- 좌상단 패널: 보기 방식 선택 + 범례 -->
    <OceanPanel />
    <!-- 하단 시간 조정 바 -->
    <TimeSlider
        v-if="oceanStore.manifest"
        :dates="oceanStore.manifest.dates"
        :loading="oceanStore.isLoadingFrame"
      v-model="oceanStore.selectedIndex"
    />
    <!-- 조위관측소 상세 모달 -->
    <ObsDetailModal />
  </main>
</template>

<style scoped>
</style>
