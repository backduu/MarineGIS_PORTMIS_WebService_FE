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
  { value: 'sst', label: '수온', desc: '표층 수온 (°C)' },
  { value: 'delta', label: '전일 대비', desc: '하루 사이 변한 곳' },
] as const;

// 자료가 담긴 기간 (예: 2020–2025)
const period = computed(() => {
  const dates = ocean.manifest?.dates;
  if (!dates?.length) return '';
  return `${dates[0]!.slice(0, 4)}–${dates[dates.length - 1]!.slice(0, 4)}`;
});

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
    class="glass absolute top-4 left-4 z-10 w-[232px] p-3 select-none max-sm:top-2 max-sm:right-2 max-sm:left-2 max-sm:w-auto max-sm:p-2"
    aria-label="레이어"
  >
    <h2 class="text-[13px] font-bold text-slate-100 max-sm:hidden">레이어</h2>

    <!-- 지도에 표시할 값 -->
    <div role="radiogroup" aria-label="지도에 표시할 값" class="mt-2.5 grid gap-1 max-sm:mt-0 max-sm:grid-cols-2">
      <button
        v-for="m in MODES"
        :key="m.value"
        type="button"
        role="radio"
        :aria-checked="ocean.mode === m.value"
        class="flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition"
        :class="ocean.mode === m.value
          ? 'border-neon-cyan/45 bg-neon-cyan/10 text-slate-100'
          : 'border-transparent text-muted hover:bg-white/5 hover:text-slate-100'"
        @click="ocean.mode = m.value"
      >
        <span
          class="h-3 w-3 shrink-0 rounded-full border-[1.5px]"
          :class="ocean.mode === m.value ? 'border-neon-cyan bg-neon-cyan shadow-[inset_0_0_0_2px_#0d1424]' : 'border-muted'"
        ></span>
        <span class="min-w-0">
          <b class="block text-[13px] font-medium">{{ m.label }}</b>
          <small class="block text-[11px] text-muted max-sm:hidden">{{ m.desc }}</small>
        </span>
      </button>
    </div>

    <!-- 범례 -->
    <div class="mt-3 max-sm:mt-2">
      <div class="h-2 rounded" :style="{ background: legend.gradient }"></div>
      <div class="mt-1 flex justify-between font-data text-[10.5px] tabular-nums text-muted">
        <span v-for="label in legend.labels" :key="label">{{ label }}</span>
      </div>
      <p class="mt-1.5 text-[11px] leading-snug text-muted max-sm:hidden">{{ legend.caption }}</p>
    </div>

    <!-- 전일 대비: 얼마나 변해야 "변한 곳"으로 칠할지 -->
    <div v-if="ocean.mode === 'delta'" class="mt-3 max-sm:mt-2">
      <div class="flex items-baseline justify-between text-[11px] text-muted">
        <label for="delta-threshold">표시 기준</label>
        <span class="font-data tabular-nums text-slate-200">±{{ draftThreshold.toFixed(2) }}°C</span>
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

    <p v-if="noPrevious" class="mt-3 text-[11px] leading-snug text-amber-300/80">
      첫날은 비교할 전날 데이터가 없습니다.
    </p>

    <p class="mt-2.5 border-t border-white/10 pt-2 text-[10.5px] text-muted max-sm:hidden">
      Copernicus 표층 재분석, {{ period }}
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
