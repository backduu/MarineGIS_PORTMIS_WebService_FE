// 수온(°C) → 지도에 칠할 색 변환.
// 순수 함수만 둔다 (Vue/Cesium을 모름 → Node에서 바로 시험 가능).
import {toValue} from "@/services/oceanDataService";
import type {OceanManifest} from "@/services/oceanDataService";

/** [빨강, 초록, 파랑, 불투명도] 각각 0~255 */
export type RGBA = [number, number, number, number];
type RGB = [number, number, number];

/** 색 기준 구간. 이 밖의 값은 양 끝 색으로 고정(clamp). */
export const SST_MIN = 4;
export const SST_MAX = 30;

/** 바다 칸의 불투명도 (0=투명, 255=불투명). 아래 지도가 살짝 비치게 한다. */
const WATER_ALPHA = 200;

/**
 * 팔레트: 차가움 → 따뜻함. 같은 간격(t = 0, 0.25, 0.5, 0.75, 1)에 놓인 5색.
 * 파랑 → 청록 → 초록 → 노랑 → 빨강
 */
const STOPS: RGB[] = [
    [38, 70, 200],
    [0, 190, 230],
    [80, 210, 120],
    [250, 220, 60],
    [235, 60, 50],
];

/**
 * 수온 한 값을 색으로 바꾼다.
 * @param celsius 섭씨 온도. 육지(값 없음)는 null
 */
export function sstToColor(celsius: number | null): RGBA {
    // 육지인지 아닌 지 체크.
    if (celsius === null) return [0, 0, 0, 0];

    // (celsius - SST_MIN) / (SST_MAX - SST_MIN) 를 구하고 0~1로 자르기 (Math.min / Math.max)
    const t = Math.min(1, Math.max(0, (celsius - SST_MIN) / (SST_MAX - SST_MIN)));

    // t 를 0~4 눈금으로 늘려서, 어느 두 색 사이(i ~ i+1)인지(i)와 그 안의 비율(f)을 구한다.
    const scaled = t * (STOPS.length - 1);
    const i = Math.min(Math.floor(scaled), STOPS.length - 2); // t=1 일 때 i 가 구간 밖으로 나가지 않게
    const f = scaled - i;

    // 두 색 사이를 비율 f 로 섞는다.
    const from = STOPS[i];
    const to = STOPS[i + 1];
    if (!from || !to) return [0, 0, 0, WATER_ALPHA]; // 도달할 수 없지만 TS 가 undefined 를 걱정하므로

    const mix = (a: number, b: number) => Math.round(a + (b - a) * f);
    return [mix(from[0], to[0]), mix(from[1], to[1]), mix(from[2], to[2]), WATER_ALPHA];
}

/** 변화량 색 기준 구간(°C). 이 밖의 값은 양 끝 색으로 고정(clamp). */
export const DELTA_RANGE = 1.5;

/**
 * 변화량 팔레트: 식음 → 변화 없음 → 따뜻해짐. 5색이 같은 간격(t = 0, 0.25, 0.5, 0.75, 1)에 놓인다.
 * 네 번째 숫자는 불투명도. 가운데(변화 없음)는 거의 투명하게 해서,
 * 변화가 없는 바다는 아래 지도가 비치고 "변한 곳"만 눈에 띄게 한다.
 */
const DELTA_STOPS: RGBA[] = [
    [30, 60, 220, 220],    // -1.5 이하: 진한 파랑
    [110, 170, 255, 190],  // -0.75    : 연한 파랑
    [235, 235, 235, 60],   //  0       : 밝은 회색, 거의 투명
    [255, 170, 110, 190],  // +0.75    : 연한 주황
    [220, 40, 40, 220],    // +1.5 이상: 진한 빨강
];

/**
 * 하루 사이 수온 변화량(°C)을 색으로 바꾼다. (오늘 − 어제)
 * @param delta 변화량(°C). 양수 = 따뜻해짐. 육지(값 없음)는 null
 */
export function deltaToColor(delta: number | null): RGBA {
    if (delta === null) return [0, 0, 0, 0];

    // -DELTA_RANGE ~ +DELTA_RANGE 를 0 ~ 1 로 바꾸고 범위 밖은 잘라낸다. (0 → 0.5)
    const t = Math.min(1, Math.max(0, (delta + DELTA_RANGE) / (2 * DELTA_RANGE)));

    // 어느 두 색 사이(i ~ i+1)인지, 그 구간 안에서 얼마나 갔는지(f)
    const scaled = t * (DELTA_STOPS.length - 1);
    const i = Math.min(Math.floor(scaled), DELTA_STOPS.length - 2);
    const f = scaled - i;

    const from = DELTA_STOPS[i];
    const to = DELTA_STOPS[i + 1];
    if (!from || !to) return [0, 0, 0, 0];

    // 네 채널(R, G, B, 불투명도)을 모두 같은 비율로 섞는다.
    const mix = (a: number, b: number) => Math.round(a + (b - a) * f);
    return [mix(from[0], to[0]), mix(from[1], to[1]), mix(from[2], to[2]), mix(from[3], to[3])];
}

/**
 * 범례 막대에 쓸 CSS 그라데이션 문자열을 만든다. (왼쪽 = min, 오른쪽 = max)
 * 지도에 칠하는 것과 같은 색 함수를 써서, 범례와 지도 색이 어긋나지 않게 한다.
 * 범례는 어두운 패널 위에 그리므로 불투명도는 무시하고 색만 쓴다.
 */
export function legendGradient(
    colorOf: (value: number | null) => RGBA,
    min: number,
    max: number,
    steps = 16,
): string {
    const stops: string[] = [];
    for (let i = 0; i <= steps; i++) {
        const ratio = i / steps;
        const [r, g, b] = colorOf(min + (max - min) * ratio);
        stops.push(`rgb(${r} ${g} ${b}) ${(ratio * 100).toFixed(1)}%`);
    }
    return `linear-gradient(to right, ${stops.join(', ')})`;
}

/**
 * 하루치 수온 배열(frame)을 캔버스용 픽셀 버퍼로 바꾼다.
 * 결과는 [R,G,B,A, R,G,B,A, ...] 한 줄이고 길이는 nx * ny * 4.
 *
 * 주의: frame 은 "남→북" 순서(0번째 줄 = 가장 남쪽),
 *       캔버스는 "위→아래" 순서(0번째 줄 = 맨 위 = 북쪽 이어야 함)
 *
 * Uint8ClampedArray란 0 ~ 255를 넘는 값을 자동으로 0 ~ 255에 맞춰 주는 배열이다.
 */
export function frameToPixels(
    frame: Int16Array,
    grid: OceanManifest['grid'],
    enc: OceanManifest['encoding'],
    colorOf: (celsius: number | null) => RGBA = sstToColor, // 수온이면 sstToColor, 변화량이면 deltaToColor
): Uint8ClampedArray<ArrayBuffer> {
    const {nx, ny} = grid;
    const pixels = new Uint8ClampedArray(nx * ny * 4);

    for (let row = 0; row < ny; row++) {
        // frame 은 남→북, 캔버스는 위→아래 이므로 줄 번호를 뒤집는다.
        const canvasRow = (ny - 1) - row;

        for (let col = 0; col < nx; col++) {
            // frame 에서 읽을 칸: 한 칸당 숫자 1개
            const raw = frame[row * nx + col];
            if (raw === undefined) continue; // frame 이 짧을 때

            // 정수(°C×100) → °C 또는 null(육지) → 색
            const [r, g, b, a] = colorOf(toValue(raw, enc));

            // pixels 에 쓸 칸: 한 픽셀당 숫자 4개 (한 칸의 크기가 4임)
            const p = (canvasRow * nx + col) * 4;
            pixels[p] = r;
            pixels[p + 1] = g;
            pixels[p + 2] = b;
            pixels[p + 3] = a;
        }
    }

    return pixels;
}
