<script setup lang="ts">
/**
 * ClickCard.vue: 지도를 클릭했을 때 그 지점에 연결선으로 이어져 뜨는 정보 카드.
 *  - 머리글: 이름(또는 좌표) / 접기 / 닫기
 *  - 그날 수온, 평소(6년 평균)와 비교, 전일 대비
 *  - 최근 14일의 작은 그래프 (전체 기간 그래프는 아래 도크에 있다)
 * 어디에 둘지(x, y 화면 픽셀)와 무엇을 보여줄지는 모두 부모(MapBody)가 정해서 내려 준다.
 * 지도 폭이 좁으면(휴대폰) 점 옆 대신 지도 아래쪽에 붙인다.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { SampleResult } from '@/utils/oceanSample';

const props = defineProps<{
  lon: number;                 // 클릭한 곳의 경도 (도)
  lat: number;                 // 클릭한 곳의 위도 (도)
  name?: string;               // 항만을 눌렀으면 그 이름
  sample: SampleResult | null; // 수온을 구한 결과. null 이면 값 없음 (먼 육지, 격자 밖)
  delta: number | null;        // 전날 대비 변화량 (°C). 첫날이거나 값이 없으면 null
  average: number | null;      // 선택한 날짜의 6년 평균 (°C). 아직 못 받았으면 null
  x: number;                  // 카드를 이을 화면 위치 (지도 영역 안의 픽셀)
  y: number;
  bounds: { w: number; h: number }; // 지도 영역 크기 (카드가 화면 밖으로 잘리지 않게 방향을 고르려고)
  values: (number | null)[] | null; // 이 지점의 날짜별 수온. 없으면 null
  date: string;                // 지금 선택된 날짜
  current: number;             // 지금 선택된 날짜의 번호
}>();

defineEmits<{ close: [] }>();

const collapsed = ref(false);

// 124.676 → "124.676°E", -10.5 → "10.500°W"
const lonText = computed(() => `${Math.abs(props.lon).toFixed(2)}°${props.lon >= 0 ? 'E' : 'W'}`);
const latText = computed(() => `${Math.abs(props.lat).toFixed(2)}°${props.lat >= 0 ? 'N' : 'S'}`);
const coordText = computed(() => `${latText.value} ${lonText.value}`);
const title = computed(() => props.name ?? coordText.value);

const celsiusText = computed(() => (props.sample ? props.sample.celsius.toFixed(1) : '—'));
// 평소(6년 평균)와의 차이
const diff = computed(() =>
  props.sample && props.average !== null ? props.sample.celsius - props.average : null,
);

// 범례와 같은 약속: 따뜻함 = 빨강, 참 = 파랑
const signText = (v: number | null, digits: number) =>
  v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(digits)}°`;
const signClass = (v: number | null) => {
  if (v === null || v === 0) return 'text-muted';
  return v > 0 ? 'text-hot' : 'text-cold';
};

// 차이를 말로: 1.5° 이상이면 높음/낮음, 3° 이상이면 매우 높음/낮음
const status = computed(() => {
  const d = diff.value;
  if (d === null) return null;
  if (Math.abs(d) < 1.5) return { text: '평소 수준', class: 'border-white/20 text-muted' };
  const much = Math.abs(d) >= 3 ? '매우 ' : '';
  return d > 0
    ? { text: `평소보다 ${much}높음`, class: 'border-hot/60 bg-hot/10 text-hot' }
    : { text: `평소보다 ${much}낮음`, class: 'border-cold/60 bg-cold/10 text-cold' };
});

// ── 최근 14일 작은 그래프
const SPARK_W = 248;
const SPARK_H = 40;
const spark = computed(() => {
  if (!props.values) return null;
  const recent = props.values
    .slice(Math.max(0, props.current - 13), props.current + 1)
    .filter((v): v is number => v !== null);
  if (recent.length < 2) return null;

  const min = Math.min(...recent);
  const max = Math.max(...recent);
  const pad = Math.max(0.3, (max - min) * 0.15);
  const xOf = (i: number) => 4 + (i / (recent.length - 1)) * (SPARK_W - 8);
  const yOf = (v: number) => SPARK_H - 3 - ((v - min + pad) / (max - min + pad * 2)) * (SPARK_H - 6);
  const points = recent.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

  return {
    points,
    area: `M${xOf(0)},${SPARK_H} L${points.replaceAll(' ', ' L')} L${xOf(recent.length - 1)},${SPARK_H} Z`,
    end: { x: xOf(recent.length - 1), y: yOf(recent[recent.length - 1]!) },
    min,
    max,
    days: recent.length,
  };
});

// ── 배치
const CARD_W = 276;
const GAP = 100;      // 점에서 카드 옆면까지 가로 거리 (항만 이름이 카드에 가리지 않을 만큼)
const RISE = 30;      // 연결선이 항만 이름 위로 지나가도록 올라가는 높이
const DOT_R = 12;     // 점 중심에서 이만큼 떨어진 곳에서 선을 시작한다 (마커에 선이 겹치지 않게)
const EDGE = 12;      // 지도 가장자리에 남기는 여백

const compact = computed(() => props.bounds.w < 640);

// 카드 높이는 내용에 따라 달라지므로 실제 크기를 잰다
const cardEl = ref<HTMLElement | null>(null);
const cardH = ref(220);
let observer: ResizeObserver | undefined;
watch(cardEl, (el) => {
  observer?.disconnect();
  if (!el) return;
  observer = new ResizeObserver(() => { cardH.value = el.offsetHeight; });
  observer.observe(el);
});
onBeforeUnmount(() => observer?.disconnect());

// 점(0,0) 기준 카드의 위치. 기본은 오른쪽, 오른쪽 자리가 모자라면 왼쪽.
const place = computed(() => {
  const right = props.x + GAP + CARD_W < props.bounds.w - EDGE;
  const left = right ? GAP : -GAP - CARD_W;
  const topOnMap = Math.max(EDGE, Math.min(props.y - 60, props.bounds.h - cardH.value - EDGE));
  const top = topOnMap - props.y;
  return { right, left, top };
});

// 연결선: 점 → 꺾이는 곳 → 카드 옆면
const leader = computed(() => {
  const { right, top } = place.value;
  const dir = right ? 1 : -1;
  const edgeX = dir * GAP;
  const kneeX = dir * 26;
  const endY = Math.max(top + 24, Math.min(-RISE, top + cardH.value - 24));
  const len = Math.hypot(kneeX, endY) || 1;
  return `${(kneeX / len) * DOT_R},${(endY / len) * DOT_R} ${kneeX},${endY} ${edgeX},${endY}`;
});

const frameStyle = computed(() => (compact.value ? {} : { transform: `translate(${props.x}px, ${props.y}px)` }));
const cardStyle = computed(() =>
  compact.value
    ? { left: '8px', right: '8px', bottom: '8px' }
    : { left: `${place.value.left}px`, top: `${place.value.top}px`, width: `${CARD_W}px` },
);
</script>

<template>
  <div class="pointer-events-none absolute z-10" :class="compact ? 'inset-0' : 'top-0 left-0 h-0 w-0'" :style="frameStyle">
    <!-- 점과 카드를 잇는 선 -->
    <svg v-if="!compact" class="absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden="true">
      <polyline :points="leader" fill="none" stroke="#060a13" stroke-opacity="0.75" stroke-width="4.5" stroke-linejoin="round" />
      <polyline :points="leader" fill="none" stroke="#5ee0f0" stroke-width="1.6" stroke-linejoin="round" />
    </svg>

    <section ref="cardEl" class="click-card glass pointer-events-auto absolute select-none px-3 py-2.5" :style="cardStyle">
      <!-- 머리글: 이름 / 접기 / 닫기 -->
      <header class="flex items-start gap-1">
        <h3 class="min-w-0 flex-1 self-center truncate text-[13px] font-bold text-slate-50">{{ title }}</h3>
        <!-- 접었을 때는 핵심 값만 머리글에 남긴다 -->
        <span v-if="collapsed && sample" class="self-center font-data text-xs text-neon-cyan">{{ celsiusText }}°C</span>
        <button
          type="button"
          :aria-label="collapsed ? '펼치기' : '접기'"
          :aria-expanded="!collapsed"
          class="grid h-6 w-6 place-items-center rounded-md text-muted transition hover:bg-white/10 hover:text-white"
          @click="collapsed = !collapsed"
        >
          <svg class="h-3.5 w-3.5 transition-transform" :class="collapsed ? 'rotate-180' : ''" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 15l6-6 6 6" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="닫기"
          class="grid h-6 w-6 place-items-center rounded-md text-muted transition hover:bg-white/10 hover:text-white"
          @click="$emit('close')"
        >
          <svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      <template v-if="!collapsed">
        <p class="truncate font-data text-[11px] text-muted">
          {{ date }}<template v-if="sample"> · 격자 {{ sample.lat.toFixed(2) }}°N {{ sample.lon.toFixed(2) }}°E</template>
        </p>

        <template v-if="sample">
          <!-- 큰 수온 + 평소와 비교한 한마디 -->
          <div class="mt-2 flex items-end justify-between gap-2">
            <div class="font-data text-[34px] font-medium leading-none tabular-nums tracking-tight text-slate-50">
              {{ celsiusText }}<span class="ml-0.5 text-base text-muted">°C</span>
            </div>
            <span v-if="status" class="whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium" :class="status.class">
              {{ status.text }}
            </span>
          </div>

          <!-- 차이 값 두 칸 -->
          <dl class="mt-2.5 grid grid-cols-2 gap-2">
            <div class="rounded-lg bg-white/5 px-2 py-1.5">
              <dt class="text-[10.5px] text-muted">전일 대비</dt>
              <dd class="font-data text-sm font-medium tabular-nums" :class="signClass(delta)">{{ signText(delta, 2) }}</dd>
            </div>
            <div class="rounded-lg bg-white/5 px-2 py-1.5">
              <dt class="text-[10.5px] text-muted">6년 평균 대비</dt>
              <dd class="font-data text-sm font-medium tabular-nums" :class="signClass(diff)">{{ signText(diff, 1) }}</dd>
            </div>
          </dl>

          <!-- 최근 흐름 (좁은 화면에서는 지도를 가리지 않게 뺀다. 아래 도크에 전체 그래프가 있다) -->
          <template v-if="spark && !compact">
            <svg class="mt-2.5 block w-full" :viewBox="`0 0 ${SPARK_W} ${SPARK_H}`" role="img" :aria-label="`최근 ${spark.days}일 수온`">
              <path :d="spark.area" fill="#5ee0f0" opacity="0.14" />
              <polyline :points="spark.points" fill="none" stroke="#5ee0f0" stroke-width="1.6" stroke-linejoin="round" />
              <circle :cx="spark.end.x" :cy="spark.end.y" r="3" fill="#5ee0f0" />
            </svg>
            <div class="flex justify-between text-[10.5px] text-muted">
              <span>최근 {{ spark.days }}일</span>
              <span class="font-data">{{ spark.min.toFixed(1) }}° ~ {{ spark.max.toFixed(1) }}°</span>
            </div>
          </template>

          <!-- 누른 칸이 육지라서 옆 바다 칸의 값을 대신 보여 줄 때 -->
          <p v-if="sample.moved" class="mt-2 text-[10.5px] leading-snug text-amber-300/80">
            {{ name ? '항만 자리는 격자에서 육지라' : '누른 곳이 육지라' }} 가장 가까운 바다의 값을 보여 줍니다.
          </p>
        </template>

        <!-- 값을 못 구했을 때 -->
        <p v-else class="mt-2 text-[11px] leading-snug text-muted">이 위치는 바다에서 멀어 수온 값이 없습니다.</p>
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
