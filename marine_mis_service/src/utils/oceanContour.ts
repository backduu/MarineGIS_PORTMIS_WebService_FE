// 하루 사이 수온 변화량을 "윤곽 영역" 그림으로 만든다.
// 칸마다 색을 칠하는 대신, 변화량이 기준(threshold)을 넘는 곳만 부드러운 경계선으로 둘러싼 영역으로 그린다.
// 순수 함수만 둔다 (Vue/Cesium을 모름 → Node에서 바로 시험 가능).
import { toValue } from "@/services/oceanDataService";
import type { OceanManifest } from "@/services/oceanDataService";
import { deltaToColor, DELTA_RANGE } from "@/utils/oceanColor";

export interface ContourImage {
    data: Uint8ClampedArray<ArrayBuffer>;
    width: number;
    height: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * 한 축(가로 또는 세로)의 "출력 픽셀 → 원본 칸" 대응표.
 * 각 출력 픽셀마다: 주변 네 칸의 번호(idx)와 3차 보간 가중치(w), 그리고 두 칸 사이 비율(t)을 미리 구해 둔다.
 */
function buildAxis(n: number, scale: number) {
    const len = n * scale;
    const idx = new Int32Array(len * 4);
    const w = new Float32Array(len * 4);
    const t = new Float32Array(len);
    const i0s = new Int32Array(len);
    for (let P = 0; P < len; P++) {
        // 출력 픽셀 중심이 원본에서 어디인지 (칸 중심이 정수가 되도록 -0.5)
        const u = clamp((P + 0.5) / scale - 0.5, 0, n - 1);
        const i0 = Math.floor(u);
        const f = u - i0;
        // Catmull-Rom: 칸 값을 지나면서 매끈하게 이어지는 3차 곡선의 가중치
        const f2 = f * f, f3 = f2 * f;
        const ws = [
            -0.5 * f3 + f2 - 0.5 * f,
            1.5 * f3 - 2.5 * f2 + 1,
            -1.5 * f3 + 2 * f2 + 0.5 * f,
            0.5 * f3 - 0.5 * f2,
        ];
        for (let k = 0; k < 4; k++) {
            idx[P * 4 + k] = clamp(i0 - 1 + k, 0, n - 1);
            w[P * 4 + k] = ws[k]!;
        }
        t[P] = f;
        i0s[P] = i0;
    }
    return { idx, w, t, i0s };
}

/**
 * 변화량 frame 을 윤곽 영역 이미지로 바꾼다.
 *  - |변화| ≥ threshold 인 곳만 칠한다 (따뜻해짐 = 주황~빨강, 식음 = 연파랑~진파랑). 나머지는 투명.
 *  - 영역 경계는 부드러운 곡선이고, 가장자리에 얇은 흰 선이 그려진다.
 *  - 바다/육지 경계도 부드럽게 깎는다 (smoothUpscale 과 같은 방식).
 *
 * 방법: 칸 값(°C)을 3차 곡선으로 scale 배 촘촘하게 보간 → 픽셀마다 "경계선까지의 거리(픽셀)"를 구해
 *       경계를 1픽셀 안쪽에서 깎는다 (안티앨리어싱). 새 데이터를 만들어 내지는 않고, 같은 값을 매끈하게 그릴 뿐이다.
 *
 * @param delta     오늘 − 어제 (diffFrames 의 결과). 남→북 순서
 * @param threshold 영역으로 표시할 최소 변화량(°C, 양수)
 */
export function deltaContourImage(
    delta: Int16Array,
    grid: OceanManifest['grid'],
    enc: OceanManifest['encoding'],
    threshold: number,
    scale = 8,
): ContourImage {
    const { nx, ny } = grid;
    const cells = nx * ny;

    // 1) °C 값과 바다 여부. frame 은 남→북, 이미지는 위→아래이므로 줄 번호를 뒤집어 담는다.
    const sea = new Uint8Array(cells);
    let val = new Float32Array(cells);
    for (let row = 0; row < ny; row++) {
        for (let col = 0; col < nx; col++) {
            const raw = delta[row * nx + col];
            const c = raw === undefined ? null : toValue(raw, enc);
            const o = (ny - 1 - row) * nx + col;
            if (c !== null) { sea[o] = 1; val[o] = c; }
        }
    }

    // 2) 잡음을 조금 눌러 준다: 바다 칸끼리만 [1 2 1]×[1 2 1] 가중 평균 (육지 값은 섞지 않음)
    const smoothed = new Float32Array(cells);
    const K = [1, 2, 1];
    for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
            const i = y * nx + x;
            if (!sea[i]) continue;
            let sum = 0, wsum = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const xx = x + dx, yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= nx || yy >= ny) continue;
                    const j = yy * nx + xx;
                    if (!sea[j]) continue;
                    const wt = K[dx + 1]! * K[dy + 1]!;
                    sum += val[j]! * wt;
                    wsum += wt;
                }
            }
            smoothed[i] = sum / wsum;
        }
    }
    val = smoothed;

    // 3) 육지 칸을 이웃 바다 값으로 번져 채운다. (보간할 때 육지 쪽 0 이 섞여 경계가 흐려지는 것을 막는다)
    const known = Uint8Array.from(sea);
    for (let pass = 0; pass < 3; pass++) {
        const nextKnown = Uint8Array.from(known);
        const nextVal = Float32Array.from(val);
        for (let y = 0; y < ny; y++) {
            for (let x = 0; x < nx; x++) {
                const i = y * nx + x;
                if (known[i]) continue;
                let sum = 0, n = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const xx = x + dx, yy = y + dy;
                        if (xx < 0 || yy < 0 || xx >= nx || yy >= ny) continue;
                        const j = yy * nx + xx;
                        if (known[j]) { sum += val[j]!; n++; }
                    }
                }
                if (n > 0) { nextVal[i] = sum / n; nextKnown[i] = 1; }
            }
        }
        val = nextVal;
        known.set(nextKnown);
    }

    // 4) scale 배 촘촘하게: 값(3차 보간)과 "바다인 정도"(쌍선형)
    const W = nx * scale, H = ny * scale;
    const ax = buildAxis(nx, scale);
    const ay = buildAxis(ny, scale);
    const field = new Float32Array(W * H);
    const cover = new Float32Array(W * H);
    const smoothstep = (lo: number, hi: number, v: number) => {
        const t = clamp((v - lo) / (hi - lo), 0, 1);
        return t * t * (3 - 2 * t);
    };

    for (let Y = 0; Y < H; Y++) {
        const ty = ay.t[Y]!, y1 = ay.idx[Y * 4 + 1]!, y2 = ay.idx[Y * 4 + 2]!;
        for (let X = 0; X < W; X++) {
            let acc = 0;
            for (let ky = 0; ky < 4; ky++) {
                const rowBase = ay.idx[Y * 4 + ky]! * nx;
                let rs = 0;
                for (let kx = 0; kx < 4; kx++) rs += val[rowBase + ax.idx[X * 4 + kx]!]! * ax.w[X * 4 + kx]!;
                acc += rs * ay.w[Y * 4 + ky]!;
            }
            const p = Y * W + X;
            field[p] = acc;

            const tx = ax.t[X]!, x1 = ax.idx[X * 4 + 1]!, x2 = ax.idx[X * 4 + 2]!;
            const seaness = sea[y1 * nx + x1]! * (1 - tx) * (1 - ty) + sea[y1 * nx + x2]! * tx * (1 - ty)
                + sea[y2 * nx + x1]! * (1 - tx) * ty + sea[y2 * nx + x2]! * tx * ty;
            cover[p] = smoothstep(0.3, 0.7, seaness);
        }
    }

    // 5) 픽셀마다 색 정하기
    const out = new Uint8ClampedArray(W * H * 4);
    const span = Math.max(1e-6, DELTA_RANGE - threshold);
    for (let Y = 0; Y < H; Y++) {
        for (let X = 0; X < W; X++) {
            const p = Y * W + X;
            const cov = cover[p]!;
            if (cov <= 0.001) continue;

            const v = field[p]!;
            const a = Math.abs(v);

            // 경계선까지의 거리(픽셀) = (값 − 기준) ÷ 값이 변하는 속도(기울기). 양수 = 영역 안쪽
            const gx = (field[Y * W + Math.min(W - 1, X + 1)]! - field[Y * W + Math.max(0, X - 1)]!) / 2;
            const gy = (field[Math.min(H - 1, Y + 1) * W + X]! - field[Math.max(0, Y - 1) * W + X]!) / 2;
            const d = (a - threshold) / (Math.hypot(gx, gy) + 1e-6);

            const inside = clamp(d + 0.5, 0, 1);          // 경계 1픽셀 안에서 부드럽게 나타남
            const ring = clamp(1.2 - Math.abs(d), 0, 1);  // 경계 위의 얇은 선
            if (inside <= 0 && ring <= 0) continue;

            // 기준을 막 넘으면 연한 색, 많이 넘을수록 진한 색
            const m = clamp((a - threshold) / span, 0, 1);
            const [r, g, b] = deltaToColor(Math.sign(v) * (0.75 + 0.75 * m));
            const fillA = (110 + 100 * m) * inside;

            // 경계선은 흰색 쪽으로 밝게
            const k = ring * 0.7;
            const o = p * 4;
            out[o] = r + (255 - r) * k;
            out[o + 1] = g + (255 - g) * k;
            out[o + 2] = b + (255 - b) * k;
            out[o + 3] = Math.max(fillA, ring * 215) * cov;
        }
    }

    return { data: out, width: W, height: H };
}
