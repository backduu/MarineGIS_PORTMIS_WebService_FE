<script setup lang="ts">
/**
 * ClickCard.vue: 지도를 클릭했을 때 그 지점 옆에 뜨는 작은 정보 카드.
 */
import { computed } from 'vue';
import type { SampleResult } from '@/utils/oceanSample';

const props = defineProps<{
  lon: number;                 // 클릭한 곳의 경도 (도)
  lat: number;                 // 클릭한 곳의 위도 (도)
  sample: SampleResult | null; // 수온을 구한 결과. null 이면 값 없음 (먼 육지, 격자 밖)
  delta: number | null;        // 전날 대비 변화량 (°C). 첫날이거나 값이 없으면 null
  x: number;                   // 카드를 붙일 화면 위치 (지도 영역 안의 픽셀)
  y: number;
  boundsW: number;             // 지도 영역의 폭 (카드가 오른쪽 끝에서 잘리는지 보려고)
}>();

defineEmits<{ close: [] }>();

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
  if (props.delta === null || props.delta === 0) return 'text-slate-200';
  return props.delta > 0 ? 'text-rose-300' : 'text-sky-300';
});

const CARD_W = 240;  // 카드 폭 (w-60 = 15rem)
const CARD_H = 140;  // 카드의 넉넉한 높이 (안내 문구가 붙은 경우까지)
const GAP = 14;      // 점과 카드 사이 간격

// 기본은 점의 오른쪽 위. 화면 가장자리에서 잘리면 반대쪽(왼쪽 / 아래)으로 뒤집는다.
const placement = computed(() => {
  const flipX = props.x + GAP + CARD_W > props.boundsW - 8;
  const flipY = props.y - GAP - CARD_H < 0;
  const left = flipX ? props.x - GAP - CARD_W : props.x + GAP;
  // 위쪽에 둘 때의 "- 100%" 는 카드 자기 높이만큼 위로 올린다는 뜻
  const top = flipY ? `${props.y + GAP}px` : `calc(${props.y - GAP}px - 100%)`;
  return { transform: `translate(${left}px, ${top})` };
});
</script>

<template>
  <section
    class="absolute top-0 left-0 z-10 w-60 rounded-xl border border-white/10 bg-cy-panel/80 backdrop-blur-md p-3 shadow-lg shadow-black/40 select-none"
    :style="placement"
  >
    <!-- 머리글: 좌표 + 닫기 -->
    <header class="flex items-center justify-between gap-2">
      <h3 class="text-xs font-semibold tabular-nums text-slate-100">{{ lonText }}, {{ latText }}</h3>
      <button
        type="button"
        aria-label="닫기"
        class="grid h-5 w-5 place-items-center rounded text-slate-400 transition hover:bg-white/10 hover:text-white"
        @click="$emit('close')"
      >
        <svg xmlns="http://www.w3.org/2000/svg" class="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </header>

    <!-- 값이 있을 때: 이름 / 값 / 단위 -->
    <dl v-if="sample" class="mt-2.5 space-y-1.5 text-xs">
      <div class="flex items-baseline justify-between">
        <dt class="text-slate-400">수온</dt>
        <dd class="tabular-nums text-slate-100">{{ celsiusText }} <span class="text-slate-500">°C</span></dd>
      </div>
      <div class="flex items-baseline justify-between">
        <dt class="text-slate-400">전일 대비</dt>
        <dd class="tabular-nums" :class="deltaClass">{{ deltaText }} <span class="text-slate-500">°C</span></dd>
      </div>
    </dl>

    <!-- 클릭한 칸이 육지라서 옆 바다 칸의 값을 대신 보여 줄 때 -->
    <p v-if="sample?.moved" class="mt-2.5 text-[10px] leading-snug text-amber-300/80">
      클릭한 곳은 육지입니다. 가장 가까운 바다
      ({{ sample.lon.toFixed(2) }}°, {{ sample.lat.toFixed(2) }}°)의 값입니다.
    </p>

    <!-- 값을 못 구했을 때 -->
    <p v-if="!sample" class="mt-2.5 text-[11px] leading-snug text-slate-400">
      이 위치는 바다에서 멀어 수온 값이 없습니다.
    </p>
  </section>
</template>
