<script setup lang="ts">
/**
 * MapBody.vue: CesiumJS를 사용하여 3D 디지털 트윈 지도를 표시하고 관리하는 컴포넌트입니다.
 */
import { onMounted, ref, onBeforeUnmount, watch } from 'vue';
import * as Cesium from 'cesium';
import { useMapStore } from '@/store/useMapStore';
import { useOceanStore } from '@/store/useOceanStore';
import { frameToPixels, smoothUpscale } from '@/utils/oceanColor';
import { deltaContourImage } from '@/utils/oceanContour';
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
  oceanEntity = undefined;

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
// 지금 지도에 올라가 있는 수온 그림 (지도 위에 깔린 직사각형). Vue 가 감시할 필요가 없어서 ref 가 아닌 일반 변수로 둔다.
// 그림이 바뀔 때마다 새 레이어를 만들어 끼우고 빼는 방식은 쓰지 않는다:
// 지구 타일이 빠진 레이어의 그림을 계속 붙들고 있어서, 옛 그림이 유령처럼 남아 겹쳐 보이기 때문이다.
// 대신 직사각형 하나를 두고 그 안의 그림(재질)만 바꿔 끼운다.
let oceanEntity: Cesium.Entity | undefined;

// 수온 그림을 몇 배로 키워서 올릴지 (해안선을 부드럽게 하기 위함)
const UPSCALE = 4;
// 전일 대비(윤곽 영역)는 경계선을 곡선으로 그려야 해서 더 촘촘하게 만든다.
const DELTA_UPSCALE = 8;

// 지금 보기 방식(수온 / 전일 대비)에 맞는 이미지를 만든다. 보여줄 데이터가 없으면 undefined.
const buildImage = () => {
  const manifest = oceanStore.manifest;
  if (!manifest) return undefined;
  const { grid, encoding } = manifest;

  if (oceanStore.mode === 'delta') {
    const delta = oceanStore.deltaFrame;
    if (!delta) return undefined;
    // 변화량: 기준 이상 변한 곳만 부드러운 윤곽 영역으로
    return deltaContourImage(delta, grid, encoding, oceanStore.deltaThreshold, DELTA_UPSCALE);
  }

  const frame = oceanStore.frame;
  if (!frame) return undefined;
  // 수온: 칸마다 색을 칠하고, 한 칸이 9km 라서 계단처럼 보이는 해안선은 4배로 키우며 매끈하게 한다.
  const pixels = frameToPixels(frame, grid, encoding);
  return smoothUpscale(pixels, grid.nx, grid.ny, UPSCALE);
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

// 새 frame 이 도착하거나, 보기 방식(수온/전일 대비)이 바뀔 때마다 다시 그린다.
watch(
  [() => oceanStore.frame, () => oceanStore.deltaFrame, () => oceanStore.mode, () => oceanStore.deltaThreshold],
  () => {
    const image = buildImage();
    if (image) drawSst(image);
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
