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

let manifestPromise: Promise<OceanManifest> | null = null;

export async function fetchManifest(): Promise<OceanManifest> {
    const res = await fetch(BASE + 'manifest.json');

    if(!res.ok) {
        throw new Error(`manifest load failed: ${res.status} ${res.statusText}`);
    }
    return res.json() as Promise<OceanManifest>;
}

export function loadManifest(): Promise<OceanManifest> {
    if(!manifestPromise) {
        manifestPromise = fetchManifest()
            .catch(err => {
                manifestPromise = null;
                throw err;
            });
    }
    return manifestPromise;
}

export function toValue(raw: number, enc: OceanManifest['encoding']): number|null {
    if(raw === enc.nodata) {
        return null;
    } else return raw * enc.scale;
}