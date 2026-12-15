<script setup lang="ts">
/**
 * SeriesChart.vue: 한 지점의 날짜별 수온 곡선
 */
import { computed, ref } from 'vue';

const props = defineProps<{
  values: (number | null)[]; // °C, 날짜 순서. 값이 없는 날은 null
  dates: string[];           // values 와 같은 길이의 'YYYY-MM-DD'
  current: number;           // 지금 선택된 날짜의 번호
}>();

const emit = defineEmits<{ select: [index: number] }>();

// 그림 크기 (viewBox). 화면에서는 가로폭에 맞춰 늘어난다.
const W = 292;
const H = 118;
const PAD = { left: 4, right: 30, top: 8, bottom: 18 }; // 오른쪽은 눈금 글자, 아래는 연도 글자 자리
const L = PAD.left;
const R = W - PAD.right;
const T = PAD.top;
const B = H - PAD.bottom;

const n = computed(() => props.values.length);

const stats = computed(() => {
  let min = Infinity, max = -Infinity, sum = 0, count = 0;
  for (const v of props.values) {
    if (v === null) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    count++;
  }
  return count === 0 ? null : { min, max, mean: sum / count };
});

// "보기 좋은" 눈금 간격 (1, 2, 5, 10 × 10의 거듭제곱)
const niceStep = (raw: number) => {
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
};

// 세로축 범위와 눈금. 위아래로 조금 여유를 둔다.
const yAxis = computed(() => {
  const s = stats.value;
  if (!s) return { min: 0, max: 1, ticks: [] as number[] };
  const span = Math.max(s.max - s.min, 1);
  const min = s.min - span * 0.08;
  const max = s.max + span * 0.08;
  const step = niceStep((max - min) / 3);
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) ticks.push(v);
  return { min, max, ticks };
});

const xOf = (i: number) => L + (n.value <= 1 ? 0 : (i / (n.value - 1)) * (R - L));
const yOf = (v: number) => B - ((v - yAxis.value.min) / (yAxis.value.max - yAxis.value.min)) * (B - T);

// 값이 있는 구간(연속된 날들)마다 선과 영역을 만든다. 빈 날(null)에서는 선을 끊는다.
const paths = computed(() => {
  const lines: string[] = [];
  const areas: string[] = [];
  let seg: string[] = [];
  let firstX = 0, lastX = 0;

  const flush = () => {
    if (seg.length > 0) {
      lines.push('M' + seg.join('L'));
      areas.push(`M${firstX},${B}L${seg.join('L')}L${lastX},${B}Z`);
    }
    seg = [];
  };

  props.values.forEach((v, i) => {
    if (v === null) { flush(); return; }
    const x = xOf(i);
    if (seg.length === 0) firstX = x;
    lastX = x;
    seg.push(`${x.toFixed(1)},${yOf(v).toFixed(1)}`);
  });
  flush();
  return { line: lines.join(''), area: areas.join('') };
});

// 가로축: 매년 1월 1일에 눈금과 연도
const xTicks = computed(() => {
  const ticks: { x: number; label: string }[] = [];
  props.dates.forEach((d, i) => {
    if (d.endsWith('-01-01')) ticks.push({ x: xOf(i), label: d.slice(0, 4) });
  });
  return ticks;
});

// 지금 선택된 날짜의 점
const currentPoint = computed(() => pointAt(props.current));

function pointAt(i: number) {
  const v = props.values[i];
  if (v === undefined || v === null) return null;
  return { x: xOf(i), y: yOf(v), value: v, date: props.dates[i] ?? '' };
}

// ── 마우스: 올리면 그 날짜의 값, 클릭하면 그 날짜로 이동
const hoverIndex = ref<number | null>(null);

const indexFromEvent = (e: PointerEvent): number => {
  const svg = e.currentTarget as SVGSVGElement;
  const rect = svg.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * W; // 화면 픽셀 → viewBox 좌표
  const i = Math.round(((x - L) / (R - L)) * (n.value - 1));
  return Math.min(n.value - 1, Math.max(0, i));
};

const onMove = (e: PointerEvent) => { hoverIndex.value = indexFromEvent(e); };
const onLeave = () => { hoverIndex.value = null; };
const onClick = (e: PointerEvent) => { emit('select', indexFromEvent(e)); };

const hoverPoint = computed(() => (hoverIndex.value === null ? null : pointAt(hoverIndex.value)));
// 위쪽 글줄: 마우스를 올렸으면 그 날, 아니면 지금 선택된 날
const readout = computed(() => hoverPoint.value ?? currentPoint.value);

const fmt = (v: number) => v.toFixed(1);
</script>

<template>
  <div>
    <!-- 글줄: 제목 / 날짜와 값 -->
    <div class="flex items-baseline justify-between text-[10px]">
      <span class="font-medium uppercase tracking-[0.12em] text-slate-500">수온 추이</span>
      <span v-if="readout" class="tabular-nums text-slate-300">
        {{ readout.date }} · <span class="text-slate-100">{{ readout.value.toFixed(2) }}°C</span>
      </span>
    </div>

    <svg
      :viewBox="`0 0 ${W} ${H}`"
      class="mt-1.5 block w-full cursor-crosshair select-none touch-none"
      role="img"
      aria-label="선택한 지점의 날짜별 수온 그래프"
      @pointermove="onMove"
      @pointerleave="onLeave"
      @click="onClick"
    >
      <defs>
        <linearGradient id="series-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#67e8f9" stop-opacity="0.28" />
          <stop offset="1" stop-color="#67e8f9" stop-opacity="0" />
        </linearGradient>
      </defs>

      <!-- 가로 눈금선 + 오른쪽 글자 -->
      <g>
        <template v-for="t in yAxis.ticks" :key="t">
          <line :x1="L" :x2="R" :y1="yOf(t)" :y2="yOf(t)" stroke="white" stroke-opacity="0.08" />
          <text :x="W - 2" :y="yOf(t) + 3" text-anchor="end" font-size="9" fill="#94a3b8" class="tabular-nums">{{ t }}</text>
        </template>
      </g>

      <!-- 연도 눈금 -->
      <g>
        <template v-for="t in xTicks" :key="t.label">
          <line :x1="t.x" :x2="t.x" :y1="T" :y2="B" stroke="white" stroke-opacity="0.06" />
          <text :x="t.x + 3" :y="H - 5" font-size="9" fill="#64748b">{{ t.label }}</text>
        </template>
      </g>

      <!-- 곡선 -->
      <path :d="paths.area" fill="url(#series-fill)" />
      <path :d="paths.line" fill="none" stroke="#67e8f9" stroke-width="1.3" stroke-linejoin="round" />

      <!-- 지금 선택된 날짜 -->
      <g v-if="currentPoint">
        <line :x1="currentPoint.x" :x2="currentPoint.x" :y1="T" :y2="B" stroke="white" stroke-opacity="0.55" stroke-dasharray="2 2" />
        <circle :cx="currentPoint.x" :cy="currentPoint.y" r="3.2" fill="#0d1424" stroke="white" stroke-width="1.6" />
      </g>

      <!-- 마우스가 올라간 날짜 -->
      <g v-if="hoverPoint">
        <line :x1="hoverPoint.x" :x2="hoverPoint.x" :y1="T" :y2="B" stroke="#67e8f9" stroke-opacity="0.7" />
        <circle :cx="hoverPoint.x" :cy="hoverPoint.y" r="3" fill="#67e8f9" />
      </g>
    </svg>

    <!-- 통계 -->
    <div v-if="stats" class="mt-1 flex items-center gap-3 text-[10px] tabular-nums text-slate-400">
      <span>평균 <span class="text-slate-200">{{ fmt(stats.mean) }}</span></span>
      <span>최저 <span class="text-sky-300">{{ fmt(stats.min) }}</span></span>
      <span>최고 <span class="text-rose-300">{{ fmt(stats.max) }}</span></span>
      <span class="text-slate-500">°C</span>
    </div>
  </div>
</template>
