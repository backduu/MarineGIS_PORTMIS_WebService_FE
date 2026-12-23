<script setup lang="ts">
/**
 * SeriesChart.vue: 한 지점의 날짜별 수온 곡선
 * 놓인 자리의 크기를 재서 그 픽셀 크기 그대로 그린다. (늘려 그리면 글자가 일그러진다)
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = defineProps<{
  values: (number | null)[]; // °C, 날짜 순서. 값이 없는 날은 null
  dates: string[];           // values 와 같은 길이의 'YYYY-MM-DD'
  current: number;           // 지금 선택된 날짜의 번호
  range: number;             // 한 번에 보여 줄 날 수. 0 이면 전체 기간
}>();

const emit = defineEmits<{ select: [index: number] }>();

// ── 그림 크기: 감싸는 상자의 실제 크기를 따라간다
const box = ref<HTMLElement | null>(null);
const W = ref(600);
const H = ref(150);
let observer: ResizeObserver | undefined;

onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (!entry) return;
    W.value = Math.max(entry.contentRect.width, 100);
    H.value = Math.max(entry.contentRect.height, 60);
  });
  if (box.value) observer.observe(box.value);
});
onBeforeUnmount(() => observer?.disconnect());

const PAD = { left: 36, right: 12, top: 8, bottom: 18 };
const L = PAD.left;
const R = computed(() => W.value - PAD.right);
const T = PAD.top;
const B = computed(() => H.value - PAD.bottom);

// ── 보이는 구간 [first, last]
const n = computed(() => props.values.length);
const viewStart = ref(0);
const len = computed(() => (props.range === 0 ? n.value : Math.min(props.range, n.value)));

// 선택한 날짜가 창 밖으로 나가면 그 날짜가 가운데 오도록 창을 옮긴다.
// 창 안에서 움직이는 동안에는 그대로 둬야 끌어서 고를 때 그래프가 흔들리지 않는다.
watch(
  [() => props.current, () => props.range, n],
  ([current, range], old) => {
    const rangeChanged = !old || old[1] !== range;
    const outside = current < viewStart.value || current >= viewStart.value + len.value;
    if (rangeChanged || outside) viewStart.value = Math.round(current - len.value / 2);
    viewStart.value = Math.max(0, Math.min(viewStart.value, n.value - len.value));
  },
  { immediate: true },
);

const first = computed(() => viewStart.value);
const last = computed(() => viewStart.value + len.value - 1);

const stats = computed(() => {
  let min = Infinity, max = -Infinity, sum = 0, count = 0;
  for (let i = first.value; i <= last.value; i++) {
    const v = props.values[i];
    if (v === null || v === undefined) continue;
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

const xOf = (i: number) => L + (len.value <= 1 ? 0 : ((i - first.value) / (len.value - 1)) * (R.value - L));
const yOf = (v: number) => B.value - ((v - yAxis.value.min) / (yAxis.value.max - yAxis.value.min)) * (B.value - T);

// 값이 있는 구간(연속된 날들)마다 선과 영역을 만든다. 빈 날(null)에서는 선을 끊는다.
const paths = computed(() => {
  const lines: string[] = [];
  const areas: string[] = [];
  let seg: string[] = [];
  let firstX = 0, lastX = 0;

  const flush = () => {
    if (seg.length > 0) {
      lines.push('M' + seg.join('L'));
      areas.push(`M${firstX},${B.value}L${seg.join('L')}L${lastX},${B.value}Z`);
    }
    seg = [];
  };

  for (let i = first.value; i <= last.value; i++) {
    const v = props.values[i];
    if (v === null || v === undefined) { flush(); continue; }
    const x = xOf(i);
    if (seg.length === 0) firstX = x;
    lastX = x;
    seg.push(`${x.toFixed(1)},${yOf(v).toFixed(1)}`);
  }
  flush();
  return { line: lines.join(''), area: areas.join('') };
});

// 가로축 눈금: 전체는 해마다, 1년은 달마다, 그보다 좁으면 2주마다
const xTicks = computed(() => {
  const ticks: { x: number; label: string }[] = [];
  let prevX = -Infinity;
  for (let i = first.value; i <= last.value; i++) {
    const [year = '', month = '', day = ''] = (props.dates[i] ?? '').split('-');
    let label = '';
    if (props.range === 0) {
      if (month === '01' && day === '01') label = year;
    } else if (props.range > 120) {
      if (day === '01') label = month === '01' ? year : `${Number(month)}월`;
    } else if ((i - first.value) % 14 === 0) {
      label = `${Number(month)}/${Number(day)}`;
    }
    const x = xOf(i);
    if (label && x - prevX > 34) {
      ticks.push({ x, label });
      prevX = x;
    }
  }
  return ticks;
});

function pointAt(i: number) {
  const v = props.values[i];
  if (v === undefined || v === null || i < first.value || i > last.value) return null;
  return { x: xOf(i), y: yOf(v), value: v, date: props.dates[i] ?? '' };
}

// 지금 선택된 날짜의 점
const currentPoint = computed(() => pointAt(props.current));

// ── 마우스: 올리면 그 날짜의 값, 누른 채 끌면 날짜가 따라 움직인다
const hoverIndex = ref<number | null>(null);
let dragging = false;

const indexFromEvent = (e: PointerEvent): number => {
  const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
  const x = e.clientX - rect.left;
  const i = first.value + Math.round(((x - L) / (R.value - L)) * (len.value - 1));
  return Math.min(last.value, Math.max(first.value, i));
};

const select = (i: number) => {
  if (i !== props.current) emit('select', i);
};

const onDown = (e: PointerEvent) => {
  dragging = true;
  (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
  select(indexFromEvent(e));
};
const onMove = (e: PointerEvent) => {
  hoverIndex.value = indexFromEvent(e);
  if (dragging) select(hoverIndex.value);
};
const onUp = () => { dragging = false; };
const onLeave = () => { hoverIndex.value = null; };
const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  e.preventDefault();
  const step = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 7 : 1);
  select(Math.min(n.value - 1, Math.max(0, props.current + step)));
};

const hoverPoint = computed(() => (hoverIndex.value === null ? null : pointAt(hoverIndex.value)));
// 위쪽 글줄: 마우스를 올렸으면 그 날, 아니면 지금 선택된 날
const readout = computed(() => hoverPoint.value ?? currentPoint.value);

const fmt = (v: number) => v.toFixed(1);
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <!-- 글줄: 통계 / 날짜와 값 -->
    <div class="flex items-baseline justify-between gap-3 text-[11px] text-muted">
      <div v-if="stats" class="flex gap-3 whitespace-nowrap">
        <span>평균 <span class="font-data text-slate-200">{{ fmt(stats.mean) }}°</span></span>
        <span>최저 <span class="font-data text-cold">{{ fmt(stats.min) }}°</span></span>
        <span>최고 <span class="font-data text-hot">{{ fmt(stats.max) }}°</span></span>
      </div>
      <span v-if="readout" class="ml-auto whitespace-nowrap font-data tabular-nums">
        {{ readout.date }} · <span class="text-slate-100">{{ readout.value.toFixed(2) }}°C</span>
      </span>
    </div>

    <div ref="box" class="relative min-h-0 flex-1">
      <svg
        :viewBox="`0 0 ${W} ${H}`"
        class="absolute inset-0 h-full w-full cursor-ew-resize select-none touch-none outline-none focus-visible:outline-2 focus-visible:outline-neon-cyan"
        tabindex="0"
        role="img"
        aria-label="선택한 지점의 날짜별 수온 그래프. 좌우 방향키로 날짜 이동"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointercancel="onUp"
        @pointerleave="onLeave"
        @keydown="onKey"
      >
        <defs>
          <linearGradient id="series-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#5ee0f0" stop-opacity="0.22" />
            <stop offset="1" stop-color="#5ee0f0" stop-opacity="0" />
          </linearGradient>
        </defs>

        <!-- 가로 눈금선 + 왼쪽 글자 -->
        <g class="font-data">
          <template v-for="t in yAxis.ticks" :key="t">
            <line :x1="L" :x2="R" :y1="yOf(t)" :y2="yOf(t)" stroke="white" stroke-opacity="0.07" />
            <text :x="L - 6" :y="yOf(t) + 3.5" text-anchor="end" font-size="10.5" fill="#8794ab">{{ t }}°</text>
          </template>
        </g>

        <!-- 가로축 눈금 -->
        <g class="font-data">
          <template v-for="t in xTicks" :key="t.label + t.x">
            <line :x1="t.x" :x2="t.x" :y1="T" :y2="B" stroke="white" stroke-opacity="0.06" />
            <text :x="t.x + 3" :y="H - 5" font-size="10.5" fill="#8794ab">{{ t.label }}</text>
          </template>
        </g>

        <!-- 곡선 -->
        <path :d="paths.area" fill="url(#series-fill)" />
        <path :d="paths.line" fill="none" stroke="#5ee0f0" stroke-width="1.6" stroke-linejoin="round" />

        <!-- 지금 선택된 날짜 -->
        <g v-if="currentPoint">
          <line :x1="currentPoint.x" :x2="currentPoint.x" :y1="T" :y2="B" stroke="white" stroke-width="1.2" />
          <circle :cx="currentPoint.x" :cy="currentPoint.y" r="4" fill="#5ee0f0" stroke="#060a13" stroke-width="2" />
        </g>

        <!-- 마우스가 올라간 날짜 -->
        <g v-if="hoverPoint && hoverIndex !== current">
          <line :x1="hoverPoint.x" :x2="hoverPoint.x" :y1="T" :y2="B" stroke="white" stroke-opacity="0.35" stroke-dasharray="3 3" />
          <circle :cx="hoverPoint.x" :cy="hoverPoint.y" r="3" fill="white" />
        </g>
      </svg>
    </div>
  </div>
</template>
