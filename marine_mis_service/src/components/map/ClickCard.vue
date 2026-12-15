<script setup lang="ts">
/**
 * ClickCard.vue: 지도를 클릭했을 때 그 지점에 연결선으로 이어져 뜨는 정보 카드.
 *  - 머리글: 좌표 / 접기 / 닫기
 *  - 수온·전일 대비 두 값
 *  - 날짜별 수온 곡선 (SeriesChart)
 * 어디에 둘지(x, y 화면 픽셀)와 무엇을 보여줄지는 모두 부모(MapBody)가 정해서 내려 준다.
 */
import { computed, ref } from 'vue';
import type { SampleResult } from '@/utils/oceanSample';
import SeriesChart from '@/components/map/SeriesChart.vue';

const props = defineProps<{
  lon: number;                 // 클릭한 곳의 경도 (도)
  lat: number;                 // 클릭한 곳의 위도 (도)
  sample: SampleResult | null; // 수온을 구한 결과. null 이면 값 없음 (먼 육지, 격자 밖)
  delta: number | null;        // 전날 대비 변화량 (°C). 첫날이거나 값이 없으면 null
  x: number;                   // 카드를 이을 화면 위치 (지도 영역 안의 픽셀)
  y: number;
  bounds: { w: number; h: number }; // 지도 영역 크기 (카드가 화면 밖으로 잘리지 않게 방향을 고르려고)
  values: (number | null)[] | null; // 이 지점의 날짜별 수온. 없으면 null
  seriesState: 'idle' | 'loading' | 'ready' | 'error';
  dates: string[];
  current: number;             // 지금 선택된 날짜의 번호
}>();

defineEmits<{ close: []; select: [index: number] }>();

const collapsed = ref(false);

// 124.676 → "124.676°E", -10.5 → "10.500°W"
const lonText = computed(() => `${Math.abs(props.lon).toFixed(3)}°${props.lon >= 0 ? 'E' : 'W'}`);
const latText = computed(() => `${Math.abs(props.lat).toFixed(3)}°${props.lat >= 0 ? 'N' : 'S'}`);

const celsiusText = computed(() => (props.sample ? props.sample.celsius.toFixed(2) : '—'));
const deltaText = computed(() => {
  if (props.delta === null) return '—';
  return `${props.delta > 0 ? '+' : ''}${props.delta.toFixed(2)}`;
});
// 범례와 같은 약속: 따뜻해짐 = 빨강, 식음 = 파랑
const deltaClass = computed(() => {
  if (props.delta === null || props.delta === 0) return 'text-slate-100';
  return props.delta > 0 ? 'text-rose-300' : 'text-sky-300';
});

// ── 배치: 점에서 비스듬히 떨어진 곳에 카드를 두고, 점과 카드 모서리를 선으로 잇는다.
const CARD_W = 320;   // w-80
const OFFSET = 30;    // 점에서 카드 모서리까지 가로·세로 거리
const DOT_R = 9;      // 점 중심에서 이만큼 떨어진 곳에서 선을 시작한다 (점 위에 선이 겹치지 않게)

// 카드 높이 어림값. 높이는 내용에 따라 달라서 정확히 알 수 없으므로 넉넉하게 잡는다.
const cardHeight = computed(() => (collapsed.value ? 60 : 340));

// 기본은 점의 오른쪽 위. 그쪽 공간이 모자라면 공간이 더 넓은 쪽(왼쪽 / 아래)으로 뒤집는다.
const flip = computed(() => {
  const right = props.bounds.w - props.x - OFFSET;
  const left = props.x - OFFSET;
  const above = props.y - OFFSET;
  const below = props.bounds.h - props.y - OFFSET;
  return {
    x: right < CARD_W && left > right,
    y: above < cardHeight.value && below > above,
  };
});

// 점(0,0) 기준 카드의 가까운 모서리 좌표. 연결선의 끝이다.
const corner = computed(() => ({
  x: flip.value.x ? -OFFSET : OFFSET,
  y: flip.value.y ? OFFSET : -OFFSET,
}));

const lineStart = computed(() => {
  const len = Math.hypot(corner.value.x, corner.value.y);
  return { x: (corner.value.x / len) * DOT_R, y: (corner.value.y / len) * DOT_R };
});

// 점 위치에 크기 0인 틀을 놓고, 카드는 그 틀 기준으로 위치를 잡는다.
const frameStyle = computed(() => ({ transform: `translate(${props.x}px, ${props.y}px)` }));
const cardStyle = computed(() => ({
  ...(flip.value.x ? { right: `${OFFSET}px` } : { left: `${OFFSET}px` }),
  ...(flip.value.y ? { top: `${OFFSET}px` } : { bottom: `${OFFSET}px` }),
}));
</script>

<template>
  <div class="pointer-events-none absolute top-0 left-0 z-10 h-0 w-0" :style="frameStyle">
    <!-- 점과 카드를 잇는 선 -->
    <svg class="absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden="true">
      <line
        :x1="lineStart.x" :y1="lineStart.y" :x2="corner.x" :y2="corner.y"
        stroke="black" stroke-opacity="0.45" stroke-width="3" stroke-linecap="round"
      />
      <line
        :x1="lineStart.x" :y1="lineStart.y" :x2="corner.x" :y2="corner.y"
        stroke="white" stroke-opacity="0.9" stroke-width="1.25" stroke-linecap="round"
      />
    </svg>

    <section
      class="click-card pointer-events-auto absolute w-80 select-none rounded-xl border border-white/10 bg-cy-panel/90 p-3.5 shadow-xl shadow-black/50 backdrop-blur-md"
      :style="cardStyle"
    >
      <!-- 머리글: 좌표 / 접기 / 닫기 -->
      <header class="flex items-center gap-2">
        <h3 class="min-w-0 flex-1 truncate text-[13px] font-semibold tabular-nums text-slate-50">
          {{ lonText }}, {{ latText }}
        </h3>
        <!-- 접었을 때는 핵심 값만 머리글에 남긴다 -->
        <span v-if="collapsed && sample" class="text-xs tabular-nums text-cyan-200">{{ celsiusText }}°C</span>
        <button
          type="button"
          :aria-label="collapsed ? '펼치기' : '접기'"
          :aria-expanded="!collapsed"
          class="grid h-6 w-6 place-items-center rounded-md text-slate-400 transition hover:bg-white/10 hover:text-white"
          @click="collapsed = !collapsed"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5 transition-transform"
            :class="collapsed ? 'rotate-180' : ''" fill="none" viewBox="0 0 24 24" stroke="currentColor"
          >
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 15l6-6 6 6" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="닫기"
          class="grid h-6 w-6 place-items-center rounded-md text-slate-400 transition hover:bg-white/10 hover:text-white"
          @click="$emit('close')"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      <template v-if="!collapsed">
        <!-- 값 두 개 -->
        <dl v-if="sample" class="mt-3 grid grid-cols-2 gap-2">
          <div class="rounded-lg bg-white/5 px-3 py-2">
            <dt class="text-[10px] text-slate-400">수온</dt>
            <dd class="mt-0.5 text-xl font-semibold leading-tight tabular-nums text-slate-50">
              {{ celsiusText }}<span class="ml-0.5 text-xs font-normal text-slate-500">°C</span>
            </dd>
          </div>
          <div class="rounded-lg bg-white/5 px-3 py-2">
            <dt class="text-[10px] text-slate-400">전일 대비</dt>
            <dd class="mt-0.5 text-xl font-semibold leading-tight tabular-nums" :class="deltaClass">
              {{ deltaText }}<span class="ml-0.5 text-xs font-normal text-slate-500">°C</span>
            </dd>
          </div>
        </dl>

        <!-- 클릭한 칸이 육지라서 옆 바다 칸의 값을 대신 보여 줄 때 -->
        <p v-if="sample?.moved" class="mt-2 text-[10px] leading-snug text-amber-300/80">
          클릭한 곳은 육지입니다. 가장 가까운 바다({{ sample.lon.toFixed(2) }}°, {{ sample.lat.toFixed(2) }}°)의 값입니다.
        </p>

        <!-- 값을 못 구했을 때 -->
        <p v-if="!sample" class="mt-3 text-[11px] leading-snug text-slate-400">
          이 위치는 바다에서 멀어 수온 값이 없습니다.
        </p>

        <!-- 날짜별 곡선 -->
        <div v-if="sample && seriesState !== 'idle'" class="mt-3 border-t border-white/10 pt-3">
          <SeriesChart
            v-if="seriesState === 'ready' && values"
            :values="values"
            :dates="dates"
            :current="current"
            @select="$emit('select', $event)"
          />
          <div v-else-if="seriesState === 'loading'" class="h-[150px] animate-pulse rounded-lg bg-white/5" aria-label="불러오는 중"></div>
          <p v-else class="py-6 text-center text-[11px] text-slate-500">수온 추이를 불러오지 못했습니다.</p>
        </div>
      </template>
    </section>
  </div>
</template>

<style scoped>
/* 나타날 때 살짝 떠오르며 선명해진다 */
.click-card {
  animation: card-in 160ms ease-out;
}
@keyframes card-in {
  from { opacity: 0; scale: 0.97; }
  to { opacity: 1; scale: 1; }
}
</style>
