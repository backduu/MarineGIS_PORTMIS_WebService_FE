<script setup lang="ts">
/**
 * OceanPanel.vue: 지도 왼쪽 위의 작은 패널.
 * 지도에 무엇을 보여줄지(수온 / 전일 대비)를 고르고, 색이 몇 도인지 범례로 알려 준다.
 */
import { computed } from 'vue';
import { useOceanStore } from '@/store/useOceanStore';
import { sstToColor, deltaToColor, legendGradient, SST_MIN, SST_MAX, DELTA_RANGE } from '@/utils/oceanColor';

const ocean = useOceanStore();

const MODES = [
  { value: 'sst', label: '수온' },
  { value: 'delta', label: '전일 대비' },
] as const;

// 모드마다 바뀌는 범례 정보
const legend = computed(() => {
  if (ocean.mode === 'sst') {
    return {
      gradient: legendGradient(sstToColor, SST_MIN, SST_MAX),
      labels: [`${SST_MIN}°`, `${(SST_MIN + SST_MAX) / 2}°`, `${SST_MAX}°`],
      caption: '해수면 온도 (°C)',
    };
  }
  return {
    gradient: legendGradient(deltaToColor, -DELTA_RANGE, DELTA_RANGE),
    labels: [`≤ −${DELTA_RANGE}°`, '0', `≥ +${DELTA_RANGE}°`],
    caption: '하루 사이 변화 (°C) · 파랑 식음, 빨강 따뜻해짐',
  };
});

// 첫날은 비교할 전날이 없어서 변화량이 없다.
const noPrevious = computed(() => ocean.mode === 'delta' && ocean.selectedIndex === 0);
</script>

<template>
  <section
    v-if="ocean.manifest"
    class="absolute top-5 left-5 z-10 w-56 rounded-xl border border-white/10 bg-cy-panel/70 backdrop-blur-md p-3.5 shadow-lg shadow-black/30 select-none"
  >
    <p class="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-500">Sea Surface</p>
    <h2 class="mt-0.5 text-sm font-semibold text-slate-100">해수면 온도</h2>

    <!-- 보기 방식 선택 -->
    <div role="tablist" aria-label="표시 방식" class="mt-3 grid grid-cols-2 gap-0.5 rounded-lg bg-white/5 p-0.5">
      <button
        v-for="m in MODES"
        :key="m.value"
        type="button"
        role="tab"
        :aria-selected="ocean.mode === m.value"
        class="rounded-md py-1 text-xs transition"
        :class="ocean.mode === m.value
          ? 'bg-white/15 text-slate-100 font-medium shadow-sm'
          : 'text-slate-400 hover:text-slate-200'"
        @click="ocean.mode = m.value"
      >
        {{ m.label }}
      </button>
    </div>

    <!-- 범례 -->
    <div class="mt-4">
      <div class="h-1.5 rounded-full" :style="{ background: legend.gradient }"></div>
      <div class="mt-1.5 flex justify-between text-[10px] tabular-nums text-slate-400">
        <span v-for="label in legend.labels" :key="label">{{ label }}</span>
      </div>
      <p class="mt-2 text-[10px] leading-snug text-slate-500">{{ legend.caption }}</p>
    </div>

    <p v-if="noPrevious" class="mt-3 text-[10px] leading-snug text-amber-300/80">
      첫날은 비교할 전날 데이터가 없습니다.
    </p>
  </section>
</template>
