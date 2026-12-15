import { toValue, type OceanManifest } from "@/services/oceanDataService";

/** 격자 칸 번호. row = 남→북 (0이 가장 남쪽), col = 서→동 (0이 가장 서쪽) */
export interface CellIndex {
    row: number;
    col: number;
}

/**
 * 경도·위도가 격자의 어느 칸에 속하는지 구한다
 * "lon0 에서 몇 칸 떨어졌나"의 식은 (lon - lon0) / dLon
 */
export function lonLatToCell(
    lon: number,
    lat: number,
    grid: OceanManifest['grid'],
): CellIndex | null {
    const lon0 = grid.lon0;
    const lat0 = grid.lat0;
    const dLon = grid.dLon;
    const dLat = grid.dLat;
    const nx = grid.nx;
    const ny = grid.ny;

    // 0번 칸 중심에서 몇 칸 떨어졌나 를 구한 뒤 가장 가까운 정수 칸으로 반올림.
    // lon0/lat0 가 칸의 중심이므로 반올림 = 그 점이 속한 칸이 된다.
    const col = Math.round((lon - lon0) / dLon);
    const row = Math.round((lat - lat0) / dLat);

    // 가장자리 반 칸 안쪽은 격자 안으로 본다
    if (col < 0 || col >= nx || row < 0 || row >= ny) return null;

    return { row, col };
}

/** sampleAt 의 결과. 카드(팝업)에 그대로 보여 줄 값들. */
export interface SampleResult {
    celsius: number;   // 그 칸의 수온 (°C)
    lon: number;       // 값을 가져온 칸의 "중심" 경도
    lat: number;       // 값을 가져온 칸의 "중심" 위도
    row: number;
    col: number;
    moved: boolean;    // 클릭한 칸이 육지라서 가까운 바다 칸으로 옮겨 왔으면 true
}

/**
 * TODO 2. 클릭한 지점의 수온을 구한다. 클릭한 칸이 육지면 "가장 가까운 바다 칸"의 값을 쓴다.
 *
 * 쓸 수 있는 것
 *   - lonLatToCell(lon, lat, grid) : 위에서 만든 함수. 격자 밖이면 null.
 *   - frame[row * grid.nx + col]   : 그 칸의 정수 값 (°C × 100). 육지는 enc.nodata (-32768).
 *   - toValue(raw, enc)            : 정수 → °C. 육지(nodata)면 null 을 돌려준다.
 *                                    (import { toValue } from "@/services/oceanDataService")
 *
 * 순서 힌트
 *   1) lonLatToCell 로 칸을 구한다. null 이면 null 을 돌려준다 (격자 밖).
 *   2) 그 칸의 값이 바다(toValue 가 null 이 아님)면 moved: false 로 바로 돌려준다.
 *   3) 육지면 주변을 찾는다. 칸 번호가 (row ± 1, col ± 1) 인 곳부터 시작해서
 *      maxRing 칸 떨어진 곳까지 넓혀 가며 "바다인 칸" 중 가장 가까운 것을 고른다.
 *        - "가장 가까운" = 클릭 칸과의 거리. dRow² + dCol² 이 가장 작은 칸. (루트는 안 씌워도 비교 가능)
 *        - 처음 찾은 바다 칸이 아니라, 후보 중 거리가 최소인 칸을 골라야 한다. 왜일까?
 *        - 이웃 칸 번호가 격자 밖(음수, nx/ny 이상)으로 나가지 않게 조심.
 *   4) 끝까지 바다가 없으면 null.  (먼 육지 한가운데를 클릭하면 값을 만들어 내지 않는다.)
 *   5) 돌려줄 lon/lat 은 "클릭한 좌표"가 아니라 값을 가져온 칸의 중심:
 *        lon = grid.lon0 + col * grid.dLon,  lat = grid.lat0 + row * grid.dLat
 *
 * 손으로 확인해 볼 예: 3×3 격자에서 가운데 칸만 육지, 나머지는 바다라면?
 *   클릭이 가운데 칸 → 8개 이웃이 후보, 거리² 는 상하좌우 1, 대각선 2. (동률이면 먼저 찾은 쪽)
 */
export function sampleAt(
    frame: Int16Array,
    lon: number,
    lat: number,
    grid: OceanManifest['grid'],
    enc: OceanManifest['encoding'],
    maxRing = 2,
): SampleResult | null {
    const cell = lonLatToCell(lon, lat, grid);
    if (cell === null) return null;
    const { row, col } = cell;

    // (r, c) 칸의 섭씨 값. 격자 밖이거나 육지면 null.
    const valueAt = (r: number, c: number): number | null => {
        if (r < 0 || r >= grid.ny || c < 0 || c >= grid.nx) return null;
        return toValue(frame[r * grid.nx + c]!, enc);
    };

    const toResult = (r: number, c: number, celsius: number, moved: boolean): SampleResult => ({
        celsius,
        lon: grid.lon0 + c * grid.dLon,
        lat: grid.lat0 + r * grid.dLat,
        row: r,
        col: c,
        moved,
    });

    // 클릭한 칸이 바다면 바로 끝.
    const here = valueAt(row, col);

    if (here !== null) return toResult(row, col, here, false);

    // 육지면 maxRing 칸 안에서 가장 가까운 바다 칸을 찾는다.
    // 처음 찾은 칸이 아니라 거리가 가장 작은 칸을 골라야 하므로 끝까지 훑는다.
    let best: { row: number; col: number; celsius: number } | null = null;
    let bestDist = Infinity;
    for (let dRow = -maxRing; dRow <= maxRing; dRow++) {
        for (let dCol = -maxRing; dCol <= maxRing; dCol++) {
            const celsius = valueAt(row + dRow, col + dCol);
            if (celsius === null) continue; // 격자 밖이거나 육지

            const dist = dRow * dRow + dCol * dCol;
            if (dist < bestDist) { // 더 가까울 때만 갱신 → 동률이면 먼저 찾은 쪽 유지
                bestDist = dist;
                best = { row: row + dRow, col: col + dCol, celsius };
            }
        }
    }

    // 끝까지 바다가 없으면 값을 만들어 내지 않는다.
    if (best === null) return null;
    return toResult(best.row, best.col, best.celsius, true);
}
