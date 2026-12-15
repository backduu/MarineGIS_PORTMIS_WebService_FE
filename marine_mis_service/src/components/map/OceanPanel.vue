<script setup lang="ts">
/**
 * OceanPanel.vue: 지도 왼쪽 위의 작은 패널.
 * 지도에 무엇을 보여줄지(수온 / 전일 대비)를 고르고, 색이 몇 도인지 범례로 알려 준다.
 */
import { computed, ref, watch } from 'vue';
import { useOceanStore } from '@/store/useOceanStore';
import { sstToColor, deltaToColor, legendGradient, SST_MIN, SST_MAX, DELTA_RANGE } from '@/utils/oceanColor';

const ocean = useOceanStore();

// 슬라이더를 끌고 있는 동안의 값. 손을 뗄 때(change)만 store 에 반영해서 지도를 다시 그린다.
const draftThreshold = ref(ocean.deltaThreshold);
watch(() => ocean.deltaThreshold, (v) => { draftThreshold.value = v; });
const commitThreshold = () => { ocean.deltaThreshold = draftThreshold.value; };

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
  // 기준 안쪽(변화가 작은 곳)은 칠하지 않으므로 범례에서도 어두운 빈 구간으로 보여 준다.
  const t = ocean.deltaThreshold;
  const colorOf = (v: number | null) => {
    if (v === null || Math.abs(v) < t) return [40, 48, 66, 255] as [number, number, number, number];
    const m = (Math.abs(v) - t) / (DELTA_RANGE - t);
    return deltaToColor(Math.sign(v) * (0.75 + 0.75 * Math.min(1, m)));
  };
  return {
    gradient: legendGradient(colorOf, -DELTA_RANGE, DELTA_RANGE, 60),
    labels: [`≤ −${DELTA_RANGE}°`, '0', `≥ +${DELTA_RANGE}°`],
    caption: `하루 사이 ±${t.toFixed(2)}°C 이상 변한 곳만 표시 · 파랑 식음, 빨강 따뜻해짐`,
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

    <!-- 전일 대비: 얼마나 변해야 "변한 곳"으로 칠할지 -->
    <div v-if="ocean.mode === 'delta'" class="mt-3">
      <div class="flex items-baseline justify-between text-[10px] text-slate-400">
        <label for="delta-threshold">표시 기준</label>
        <span class="tabular-nums text-slate-200">±{{ draftThreshold.toFixed(2) }}°C</span>
      </div>
      <input
        id="delta-threshold"
        v-model.number="draftThreshold"
        type="range"
        min="0.25"
        max="1"
        step="0.05"
        class="threshold-range mt-1 w-full"
        aria-label="전일 대비 표시 기준"
        @change="commitThreshold"
      />
    </div>

    <p v-if="noPrevious" class="mt-3 text-[10px] leading-snug text-amber-300/80">
      첫날은 비교할 전날 데이터가 없습니다.
    </p>
  </section>
</template>

<style scoped>
/* 표시 기준 슬라이더: 시간 슬라이더와 같은 모양 */
.threshold-range {
  -webkit-appearance: none;
  appearance: none;
  height: 4px;
  border-radius: 9999px;
  background: rgb(255 255 255 / 0.12);
  outline: none;
  cursor: pointer;
}
.threshold-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 9999px;
  background: #fff;
  border: 3px solid var(--color-neon-cyan, #67e8f9);
}
.threshold-range::-moz-range-thumb {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: #fff;
  border: 3px solid var(--color-neon-cyan, #67e8f9);
}
</style>
