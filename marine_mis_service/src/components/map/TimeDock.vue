<script setup lang="ts">
/**
 * TimeDock.vue: 지도 아래에 붙는 "시간" 영역.
 *  - 머리줄: 재생·날짜 조절(TimeSlider), 그래프 보기 범위, 접기
 *  - 본문: 누른 지점의 날짜별 수온 그래프(SeriesChart)
 */
import { ref } from 'vue';
import TimeSlider from '@/components/map/TimeSlider.vue';
import SeriesChart from '@/components/map/SeriesChart.vue';

defineProps<{
  dates: string[];
  loading: boolean;                  // 지도 그림을 받아오는 중
  values: (number | null)[] | null;  // 누른 지점의 날짜별 수온. 없으면 null
  seriesState: 'idle' | 'loading' | 'ready' | 'error';
  label: string;                     // 누른 지점의 이름이나 좌표
  average: (number | null)[] | null; // 하루의 평균치를 받아서 전달함
}>();

const index = defineModel<number | undefined>();

const playing = ref(false);
const collapsed = ref(false);
const range = ref(0);
const show = ref({ average: true, warm: true, cold: true});

// 범례 토글
const TOGGLES = [
  { key: 'average', label: '6년 평균', swatch: 'w-3.5 border-t border-dashed border-slate-300' },
  { key: 'warm', label: '평소보다 따뜻', swatch: 'h-2 w-3.5 rounded-xs bg-hot/55' },
  { key: 'cold', label: '평소보다 참', swatch: 'h-2 w-3.5 rounded-xs bg-cold/55' },
] as const;

const RANGES = [
  { value: 90, label: '90일' },
  { value: 365, label: '1년' },
  { value: 0, label: '전체' },
];

// 그래프에서 날짜를 고르면 재생은 멈춘다
const pick = (i: number) => {
  playing.value = false;
  index.value = i;
};
</script>

<template>
  <section
    class="flex shrink-0 flex-col gap-1.5 border-t border-white/10 bg-cy-bar px-4 py-2 max-sm:px-3"
    :class="collapsed ? '' : 'h-[224px] max-sm:h-[210px]'"
    aria-label="날짜와 수온 시계열"
  >
    <div class="flex items-center gap-3 max-sm:gap-2">
      <TimeSlider v-model="index" v-model:playing="playing" :dates="dates" :loading="loading" class="flex-1"/>

      <div v-if="!collapsed && seriesState === 'ready'" class="flex shrink-0 overflow-hidden rounded-lg border border-white/20 max-sm:hidden" role="group" aria-label="그래프 보기 범위">
        <button
          v-for="r in RANGES"
          :key="r.value"
          type="button"
          class="px-2.5 py-0.5 text-xs transition"
          :class="range === r.value ? 'bg-neon-cyan/20 text-neon-cyan' : 'text-muted hover:text-slate-100'"
          :aria-pressed="range === r.value"
          @click="range = r.value"
        >
          {{ r.label }}
        </button>
      </div>

      <button
        type="button"
        class="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-white/10 hover:text-white"
        :aria-label="collapsed ? '그래프 펼치기' : '그래프 접기'"
        :aria-expanded="!collapsed"
        @click="collapsed = !collapsed"
      >
        <svg class="h-3.5 w-3.5 transition-transform" :class="collapsed ? 'rotate-180' : ''" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 9l6 6 6-6" />
        </svg>
      </button>
    </div>

    <template v-if="!collapsed">
      <template v-if="seriesState === 'ready' && values">
        <div class="flex items-center justify-between gap-3">
          <h2 class="truncate text-[13px] font-bold text-slate-100">수온 시계열 · {{ label }}</h2>
          <!-- 범례 -->
          <ul class="flex shrink-0 gap-3 text-[11px] text-muted max-sm:hidden">
            <li class="flex items-center gap-1.5"><i class="w-3.5 border-t-2 border-neon-cyan"></i>그날 수온</li>
            <li v-for="t in TOGGLES" :key="t.key">
              <button
                type="button"
                class="flex items-center gap-1.5 rounded transition hover:text-slate-100"
                :class="show[t.key] ? '' : 'line-through opacity-40'"
                :aria-pressed="show[t.key]"
                @click="show[t.key] = !show[t.key]"
              >
                <i :class="t.swatch"></i>{{ t.label }}
              </button>
            </li>
          </ul>
        </div>
        <div class="min-h-0 flex-1">
          <SeriesChart :values="values" :dates="dates" :current="index ?? 0" :range="range" :average="average" @select="pick" :show="show"/>
        </div>
      </template>

      <div v-else-if="seriesState === 'loading'" class="min-h-0 flex-1 animate-pulse rounded-lg bg-white/5" aria-label="불러오는 중"></div>

      <div v-else class="grid min-h-0 flex-1 place-items-center rounded-lg border border-dashed border-white/10 px-4 text-center text-xs text-muted">
        {{ seriesState === 'error' ? '수온 추이를 불러오지 못했습니다.' : '지도에서 바다나 항만을 누르면 그 지점의 수온 시계열이 여기에 나옵니다.' }}
      </div>
    </template>
  </section>
</template>
