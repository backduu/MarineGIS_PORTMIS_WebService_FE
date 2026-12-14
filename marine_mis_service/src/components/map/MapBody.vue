<script setup lang="ts">
/**
 * MapBody.vue: CesiumJS를 사용하여 3D 디지털 트윈 지도를 표시하고 관리하는 컴포넌트입니다.
 */
import { onMounted, ref, onBeforeUnmount } from 'vue';
import * as Cesium from 'cesium';
import { useMapStore } from '@/store/useMapStore';
import { useOceanStore } from '@/store/useOceanStore';
import ObsDetailModal from "@/components/map/ObsDetailModal.vue";
import TimeSlider from "@/components/map/TimeSlider.vue";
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
    <div class="absolute top-6 right-6 z-10 flex flex-col gap-2">
      <button
          @click="resetView"
          class="flex items-center gap-2 bg-cy-bg/80 backdrop-blur text-neon-pink border border-neon-pink glow-pink px-4 py-2.5 uppercase tracking-widest font-mono-cyber font-bold text-sm transition-all hover:bg-neon-pink/25 hover:text-white active:scale-95"
      >
        <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
        한국 해역 보기
      </button>
    </div>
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
