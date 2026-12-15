export interface OceanManifest {
    grid: {
        lon0: number;
        lat0: number;
        dLon: number;
        dLat: number;
        nx : number;
        ny : number;
    };
    bounds: {
        west: number;
        east: number;
        south: number;
        north: number;
    };
    encoding: {
        scale: number;
        nodata: number;
    };
    dates: string[];
    months: {
        id: string;
        file: string;
        start: string;
        days: number;
        bytes: number;
    }[];
    // 지점별 시계열 파일 (scripts/build_series.mjs 가 만든다). 없으면 시계열 그래프를 그릴 수 없다.
    series?: {
        file: string;
        days: number;   // 한 지점의 값 개수 (= dates.length)
        bytes: number;
    };
}
type MonthInfo = OceanManifest['months'][number];

// 모듈 변수 (캐싱 전용)
const BASE  = `${import.meta.env.BASE_URL}data/ocean/sst/`;
const MAX_CACHED_MONTHS = 6;
// manifest.dates를 받는 Map타입 변수
const mapManiDates = new Map<string, number>();

let manifestPromise: Promise<OceanManifest> | null = null;

// 월 파일 1개의 캐시 항목
interface MonthEntry {
    promise: Promise<Int16Array>;   // 영수증: 받아오는 중이든 다 받았든 같은 Promise를 나눠 쓴다 (중복 요청 방지)
    controller: AbortController;    // 이 다운로드를 멈추는 장치
    waiters: number;                // 이 결과를 기다리는 호출자 수. 0이 되면 다운로드를 멈춰도 아무도 손해 보지 않는다
}

// 월 id(예: '202007') → 캐시 항목
// Map은 넣은 순서를 기억하므로 "맨 앞 = 가장 오래 사용 안 한 것", "맨 뒤 = 가장 최근 사용"
const monthCache = new Map<string, MonthEntry>();

async function fetchManifest(): Promise<OceanManifest> {
    const res = await fetch(BASE + 'manifest.json');

    if(!res.ok) {
        throw new Error(`manifest load failed: ${res.status} ${res.statusText}`);
    }
    return res.json() as Promise<OceanManifest>;
}

// manifest를 로드하고, mapManiDates를 채운다
export function loadManifest(): Promise<OceanManifest> {
    if(!manifestPromise) {
        manifestPromise = fetchManifest()
            .then((data) => {
                data.dates
                    .forEach((day, i)=> mapManiDates.set(day, i));

                return data;
            })
            .catch(err => {
                manifestPromise = null;
                throw err;
            });
    }
    return manifestPromise;
}

// 월 파일 1개를 한 번 받아오는 일만 담당 (캐시와 무관, 에러는 위로 던진다)
async function fetchMonth(month: MonthInfo, signal: AbortSignal): Promise<Int16Array> {
    // signal 이 abort() 되면 fetch(와 아래 arrayBuffer 읽기)가 AbortError 로 중단된다
    const res = await fetch(BASE + month.file, { signal });

    // 1차 방어 - 서버 응답이 정상적인지 확인
    if(!res.ok) {
        throw new Error(`${month.file} load failed: ${res.status} ${res.statusText}`);
    }

    const buf = await res.arrayBuffer();

    // manifest 가 알려준 크기와 비교해서 걸러내기
    if(buf.byteLength !== month.bytes) {
        throw new Error(`${month.file} size mismatch: expected ${month.bytes} bytes, got ${buf.byteLength}`);
    }

    return new Int16Array(buf);
}

// 캐시에서 월 항목을 찾아 돌려주고, 없으면 새로 받기 시작한다. 최대 MAX_CACHED_MONTHS 개까지만 보관(LRU 알고리즘 사용)
function getOrStartEntry(month: MonthInfo): MonthEntry {
    const cached = monthCache.get(month.id);

    if(cached) {
        // monthCache에서 방금 사용했으니 지웠다가 다시 넣어서 가장 최근 사용한 노드(맨 뒤)로 옮긴다
        monthCache.delete(month.id);
        monthCache.set(month.id, cached);
        return cached;
    }

    const controller = new AbortController();
    const entry: MonthEntry = {
        controller,
        waiters: 0,
        promise: fetchMonth(month, controller.signal).catch(err => {
            // 실패(또는 취소)한 Promise 를 남기면 재시도가 안 된다. (그 사이 같은 키가 새로 들어갔다면 건드리지 않는다)
            if(monthCache.get(month.id) === entry) {
                monthCache.delete(month.id);
            }
            throw err;
        }),
    };
    monthCache.set(month.id, entry);

    // 개수 초과 시 가장 오래 사용 안 한 것(맨 앞)을 지운다
    if(monthCache.size > MAX_CACHED_MONTHS) {
        const oldestKey = monthCache.keys().next().value;
        if(oldestKey !== undefined) {
            monthCache.delete(oldestKey);
        }
    }

    return entry;
}

// 월 파일 1개를 돌려준다.
// signal 을 주면 호출자가 "이제 필요 없다"고 취소할 수 있다.
//  - 취소하면 이 호출자의 Promise 는 AbortError 로 바로 실패한다.
//  - 같은 달을 기다리는 다른 호출자가 아직 있으면 다운로드는 계속된다. (캐시를 나눠 쓰기 때문)
//  - 기다리는 사람이 아무도 안 남았을 때만 실제 네트워크 요청을 멈춘다.
export function loadMonth(month: MonthInfo, signal?: AbortSignal): Promise<Int16Array> {
    // 이미 취소된 요청이면 새로 받기 시작하지도 않는다
    if(signal?.aborted) {
        return Promise.reject(signal.reason);
    }

    const entry = getOrStartEntry(month);
    entry.waiters++;

    // 취소 못 하는 호출자(signal 없음)는 기다리는 사람 수에 영원히 남긴다 → 그 달은 다른 사람이 취소해도 멈추지 않는다
    if(!signal) {
        return entry.promise;
    }

    return new Promise<Int16Array>((resolve, reject) => {
        let finished = false;

        const finish = () => {
            finished = true;
            entry.waiters--;
            signal.removeEventListener('abort', onAbort);
        };

        const onAbort = () => {
            if(finished) return;
            finish();

            if(entry.waiters === 0) {
                // 기다리는 사람이 아무도 없다: 캐시에서 먼저 치워 새 호출자가 취소된 요청에 붙지 않게 한 뒤 다운로드를 멈춘다
                if(monthCache.get(month.id) === entry) {
                    monthCache.delete(month.id);
                }
                entry.controller.abort();
            }
            reject(signal.reason);
        };

        // 결과가 도착하면 전달한다. (취소 뒤에 도착한 결과는 무시)
        // 취소 확인보다 먼저 붙여 둬야 abort 로 실패하는 entry.promise 가 "처리 안 된 에러"가 되지 않는다
        entry.promise.then(
            data => { if(!finished) { finish(); resolve(data); } },
            err => { if(!finished) { finish(); reject(err); } },
        );

        signal.addEventListener('abort', onAbort);
    });
}

export function toValue(raw: number, enc: OceanManifest['encoding']): number|null {
    if(raw === enc.nodata) {
        return null;
    } else return raw * enc.scale;
}

// 지점별 시계열 캐시. 한 지점이 약 4KB 라서 넉넉히 보관한다. (맨 앞 = 가장 오래 사용 안 한 것)
const MAX_CACHED_SERIES = 100;
const seriesCache = new Map<string, Int16Array>();

// 한 칸(row, col)의 전체 기간 값을 돌려준다. 길이 = manifest.dates.length, 순서 = dates 순서.
// 값은 월별 파일과 같은 정수(°C × 100, 육지 = nodata). 시계열 파일이 없으면 null.
//
// series.bin 은 [칸][날짜] 순서라서 한 칸의 값이 연속된 4KB 덩어리다.
// 그래서 파일 전체(약 40MB)를 받지 않고 HTTP Range 요청으로 그 구간만 받는다.
export async function getCellSeries(row: number, col: number, signal?: AbortSignal): Promise<Int16Array | null> {
    const manifest = await loadManifest();
    const info = manifest.series;
    if(!info) return null;

    const { nx, ny } = manifest.grid;
    if(row < 0 || row >= ny || col < 0 || col >= nx) {
        throw new RangeError(`cell (${row}, ${col}) is outside the grid`);
    }

    const key = `${row},${col}`;
    const hit = seriesCache.get(key);
    if(hit) {
        seriesCache.delete(key);
        seriesCache.set(key, hit); // 방금 사용했으니 맨 뒤로
        return hit;
    }

    const bytesPerCell = info.days * 2;
    const start = (row * nx + col) * bytesPerCell;
    const end = start + bytesPerCell - 1; // Range 의 끝은 "포함"이라 -1

    const res = await fetch(BASE + info.file, { signal, headers: { Range: `bytes=${start}-${end}` } });

    let buf: ArrayBuffer;
    if(res.status === 206) {
        buf = await res.arrayBuffer(); // 요청한 구간만 왔다
    } else if(res.status === 200) {
        // Range 를 지원하지 않는 서버: 파일 전체가 왔으니 필요한 구간만 잘라 쓴다
        buf = (await res.arrayBuffer()).slice(start, end + 1);
    } else {
        throw new Error(`${info.file} load failed: ${res.status} ${res.statusText}`);
    }

    if(buf.byteLength !== bytesPerCell) {
        throw new Error(`${info.file} size mismatch: expected ${bytesPerCell} bytes, got ${buf.byteLength}`);
    }

    const data = new Int16Array(buf);
    seriesCache.set(key, data);
    if(seriesCache.size > MAX_CACHED_SERIES) {
        const oldestKey = seriesCache.keys().next().value;
        if(oldestKey !== undefined) seriesCache.delete(oldestKey);
    }
    return data;
}

// signal 을 주면 호출자가 요청을 취소할 수 있다 (loadMonth 참고)
export async function getFrame(date: string, signal?: AbortSignal): Promise<Int16Array> {
    // mapManiDates에 값이 채워질 때까지 기다린다.
    const manifest = await loadManifest();

    const dayIndex = mapManiDates.get(date);

    if(dayIndex === undefined) {
        throw new Error(`dayIndex of ${date} is undefined`);
    }

    const monthId = date.replaceAll('-', '').slice(0, 6);  // '2020-08-03' -> '202008'

    // 해당하는 월 ID 값을 찾는다.
    const month = manifest.months.find(m => m.id === monthId);

    // find가 찾아준 객체라 !month가 걸리는건 undefined 뿐임
    if(!month) {
        throw new Error(`month ${monthId} not found in manifest`);
    }

    // 그 달 첫날이 전체에서 몇 번째 날인지 찾는다.
    const monthStartIndex = mapManiDates.get(month.start);

    // !monthStartIndex가 undefined인 경우는 없음
    if(monthStartIndex === undefined) {
        throw new Error(`start date ${month.start} of month ${monthId} is not in dates`);
    }

    const offset = dayIndex - monthStartIndex;

    // 하루 칸 수를 manifest에서 꺼내서 계산
    // 한 날의 배열에는 칸이 9265개 있다.
    //// 칸(cell) 하나는 바다의 작은 사각형 한 곳ㅡ 약 9km 크기이고, 수온 값 하나가 들어 있음
    //// 격자(grid) 는 그런 칸을 가로세로로 깔아 놓은 판 전체
    ///// 파일 상태를 보는 게 젤 중요중요
    const cellsPerDay = manifest.grid.nx * manifest.grid.ny;
    const data = await loadMonth(month, signal);
    const start = offset * cellsPerDay; // 시작위치

    return data.subarray(start, start + cellsPerDay); // 끝 = 시작 + 하루 칸 수
}
