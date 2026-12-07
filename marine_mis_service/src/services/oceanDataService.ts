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
}
type MonthInfo = OceanManifest['months'][number];

// 모듈 변수 (캐싱 전용)
const BASE  = `${import.meta.env.BASE_URL}data/ocean/sst/`;
const MAX_CACHED_MONTHS = 6;
// manifest.dates를 받는 Map타입 변수
const mapManiDates = new Map<string, number>();

let manifestPromise: Promise<OceanManifest> | null = null;

// 월 id(예: '202007') → 그 달 배열의 Promise (영수증을 저장해서 중복 요청을 막는다)
// Map은 넣은 순서를 기억하므로 "맨 앞 = 가장 오래 사용 안 한 것", "맨 뒤 = 가장 최근 사용"
const monthCache = new Map<string, Promise<Int16Array>>();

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
async function fetchMonth(month: MonthInfo): Promise<Int16Array> {
    const res = await fetch(BASE + month.file);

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

// 월 파일 1개를 돌려준다. 캐시에 있으면 재사용하고, 최대 MAX_CACHED_MONTHS 개까지만 보관(LRU 알고리즘 사용)
export function loadMonth(month: MonthInfo): Promise<Int16Array> {
    const cached = monthCache.get(month.id);

    if(cached) {
        // monthCache에서 방금 사용했으니 지웠다가 다시 넣어서 가장 최근 사용한 노드(맨 뒤)로 옮긴다
        monthCache.delete(month.id);
        monthCache.set(month.id, cached);
        return cached;
    }

    const promise = fetchMonth(month).catch(err => {
        // 실패한 Promise 를 남기면 재시도가 안 된다. (그 사이 같은 키가 새로 들어갔다면 건드리지 않는다)
        if(monthCache.get(month.id) === promise) {
            monthCache.delete(month.id);
        }
        throw err;
    });
    monthCache.set(month.id, promise);

    // 개수 초과 시 가장 오래 사용 안 한 것(맨 앞)을 지운다
    if(monthCache.size > MAX_CACHED_MONTHS) {
        const oldestKey = monthCache.keys().next().value;
        if(oldestKey !== undefined) {
            monthCache.delete(oldestKey);
        }
    }

    return promise;
}

export function toValue(raw: number, enc: OceanManifest['encoding']): number|null {
    if(raw === enc.nodata) {
        return null;
    } else return raw * enc.scale;
}

export async function getFrame(date: string): Promise<Int16Array> {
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
    const data = await loadMonth(month);
    const start = offset * cellsPerDay; // 시작위치

    return data.subarray(start, start + cellsPerDay); // 끝 = 시작 + 하루 칸 수
}
