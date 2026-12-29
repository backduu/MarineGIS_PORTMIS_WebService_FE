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

/**
 * "min 도 이상 max 도 이하인 바다만 칠하는" 색 함수를 만들어 돌려준다.
 * 돌려준 함수는 frameToPixels 의 colorOf 자리에 그대로 넣을 수 있다.
 *
 * 손으로 확인할 예: const colorOf = sstToColorInRange(10, 15)
 *   colorOf(8)    → [0, 0, 0, 0]     (구간보다 차가움 → 투명)
 *   colorOf(12)   → sstToColor(12)   (구간 안 → 원래 색)
 *   colorOf(17)   → [0, 0, 0, 0]     (구간보다 따뜻함 → 투명)
 *   colorOf(null) → [0, 0, 0, 0]     (육지)
 */
export function sstToColorInRange(min: number, max: number) {
    return (celsius: number | null): RGBA => {
        // 값이 없거나 구간 밖이면 투명. null 을 먼저 걸러야 뒤에서 숫자끼리 비교할 수 있다.
        if (celsius === null || celsius < min || celsius > max) return [0, 0, 0, 0];

        return sstToColor(celsius);
    };
}

/** 변화량 색 기준 구간(°C). 이 밖의 값은 양 끝 색으로 고정(clamp). */
export const DELTA_RANGE = 1.5;

/**
 * 변화량 팔레트: 식음 → 변화 없음 → 따뜻해짐. 5색이 같은 간격(t = 0, 0.25, 0.5, 0.75, 1)에 놓인다.
 * 네 번째 숫자는 불투명도. 가운데(변화 없음)는 양 끝보다 투명하게 해서,
 * 변화가 없는 바다는 아래 지도가 비치고 "변한 곳"이 더 눈에 띄게 한다.
 */
const DELTA_STOPS: RGBA[] = [
    [30, 60, 220, 220],    // -1.5 이하: 진한 파랑
    [110, 170, 255, 190],  // -0.75    : 연한 파랑
    [225, 232, 242, 130],  //  0       : 밝은 회색, 반투명 (너무 투명하면 밑의 위성 사진 타일 경계가 비침)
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
 * 픽셀 버퍼(frameToPixels 의 결과)를 scale 배로 키우되, 바다/육지 경계를 매끈하게 만든다.
 * 한 칸이 약 9km 라서 그대로 늘리면 해안선이 계단처럼 보이고, 육지 쪽 "검정+투명" 이 바다 색과 섞여
 * 해안에 어두운 테두리가 생긴다. 이를 두 가지로 막는다.
 *   1) 육지 칸에 이웃한 바다 색을 번져 채운다 (불투명도는 그대로 0). → 섞여도 어두워지지 않음
 *   2) 색은 부드럽게 늘리고, "바다인 정도"(0~1)를 따로 늘려서 0.5 근처를 경계로 깎는다. → 해안선이 둥글어짐
 * 새로 만들어 내는 데이터는 없다. 같은 값을 보기 좋게 그리는 것뿐이다.
 *
 * @param pixels  [R,G,B,A,...] 길이 nx*ny*4, 불투명도 0 인 칸 = 육지
 */
export function smoothUpscale(
    pixels: Uint8ClampedArray,
    nx: number,
    ny: number,
    scale = 4,
): { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } {
    const cells = nx * ny;

    // 1) 바다 여부(0/1)와, 육지 칸의 색을 이웃 바다 색으로 채운 복사본
    const sea = new Float32Array(cells);
    const filled = new Float32Array(cells * 4);
    for (let i = 0; i < cells; i++) {
        const isSea = (pixels[i * 4 + 3] ?? 0) > 0;
        sea[i] = isSea ? 1 : 0;
        for (let c = 0; c < 4; c++) filled[i * 4 + c] = pixels[i * 4 + c] ?? 0;
    }
    for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
            const i = y * nx + x;
            if (sea[i] === 1) continue;
            // 이웃 8칸 중 바다인 칸의 색을 평균 낸다.
            let r = 0, g = 0, b = 0, a = 0, n = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx, yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= nx || yy >= ny) continue;
                    const j = yy * nx + xx;
                    if (sea[j] !== 1) continue;
                    r += pixels[j * 4] ?? 0; g += pixels[j * 4 + 1] ?? 0;
                    b += pixels[j * 4 + 2] ?? 0; a += pixels[j * 4 + 3] ?? 0;
                    n++;
                }
            }
            if (n > 0) {
                filled[i * 4] = r / n; filled[i * 4 + 1] = g / n;
                filled[i * 4 + 2] = b / n; filled[i * 4 + 3] = a / n;
            }
        }
    }

    // 2) scale 배로 키우며 두 칸 사이를 부드럽게 섞는다 (쌍선형 보간)
    const width = nx * scale;
    const height = ny * scale;
    const out = new Uint8ClampedArray(width * height * 4);
    const smoothstep = (lo: number, hi: number, v: number) => {
        const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
        return t * t * (3 - 2 * t);
    };

    for (let Y = 0; Y < height; Y++) {
        // 출력 픽셀 중심이 원본에서 어디인지 (칸 중심이 정수가 되도록 -0.5)
        const v = Math.min(ny - 1, Math.max(0, (Y + 0.5) / scale - 0.5));
        const y0 = Math.floor(v), y1 = Math.min(ny - 1, y0 + 1), fy = v - y0;

        for (let X = 0; X < width; X++) {
            const u = Math.min(nx - 1, Math.max(0, (X + 0.5) / scale - 0.5));
            const x0 = Math.floor(u), x1 = Math.min(nx - 1, x0 + 1), fx = u - x0;

            // 네 이웃 칸과 가중치
            const i00 = y0 * nx + x0, i10 = y0 * nx + x1, i01 = y1 * nx + x0, i11 = y1 * nx + x1;
            const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;

            // "바다인 정도" 를 같은 방식으로 섞은 뒤, 0.5 근처에서 경계를 깎는다.
            const seaness = sea[i00]! * w00 + sea[i10]! * w10 + sea[i01]! * w01 + sea[i11]! * w11;
            const coverage = smoothstep(0.3, 0.7, seaness);

            const o = (Y * width + X) * 4;
            for (let c = 0; c < 3; c++) {
                out[o + c] = filled[i00 * 4 + c]! * w00 + filled[i10 * 4 + c]! * w10
                    + filled[i01 * 4 + c]! * w01 + filled[i11 * 4 + c]! * w11;
            }
            const alpha = filled[i00 * 4 + 3]! * w00 + filled[i10 * 4 + 3]! * w10
                + filled[i01 * 4 + 3]! * w01 + filled[i11 * 4 + 3]! * w11;
            out[o + 3] = alpha * coverage;
        }
    }

    return { data: out, width, height };
}

/**
 * 그림의 바깥 테두리를 서서히 투명하게 만든다. (image 를 직접 고친다)
 *
 * 데이터는 직사각형 격자라서 그대로 올리면 격자가 끝나는 곳에서 색이 뚝 끊겨 네모 틀이 보인다.
 * 가장자리에서 알파 0 → 안쪽 featherPx 지점에서 원래 값이 되도록 알파를 줄인다.
 *
 * 예: featherPx = 32 일 때 거리 0 → 0배, 16 → 0.5배, 32 이상 → 1배.
 *     모서리 부근에서 가로·세로 거리가 모두 16 이면 0.5 × 0.5 = 0.25배.
 */
export function fadeEdges(
    image: { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number },
    featherPx: number,
): void {
    const { data, width, height } = image;

    for (let Y = 0; Y < height; Y++) {
        for (let X = 0; X < width; X++) {
            // 픽셀(X, Y)에서 가장 가까운 가장자리까지의 거리. 픽셀마다 달라지는 값이다.
            const dx = Math.min(X, width - 1 - X);
            const dy = Math.min(Y, height - 1 - Y);

            // 거리를 0~1 로 바꾼다. (featherPx 이상 떨어지면 1)
            const tx = Math.min(1, dx / featherPx);
            const ty = Math.min(1, dy / featherPx);

            // smoothstep: 시작과 끝이 부드럽게 휘는 0~1 곡선
            const fadeX = tx * tx * (3 - 2 * tx);
            const fadeY = ty * ty * (3 - 2 * ty);

            // 이 픽셀의 알파(R,G,B 다음 칸)를 두 비율만큼 줄인다. 모서리는 두 번 줄어 둥글게 사라진다.
            const o = (Y * width + X) * 4;
            data[o + 3] = data[o + 3]! * fadeX * fadeY;
        }
    }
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
