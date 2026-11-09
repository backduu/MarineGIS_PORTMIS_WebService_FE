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
    }
    encoding: {
        scale: number;
        nodata: number;
    }
    dates: string[];
    months: {
        id: string;
        file: string;
        start: number;
        days: number;
        bytes: number;
    }[]
}


export function toValue(raw: number, enc: OceanManifest['encoding']): number|null {
    if(raw === enc.nodata) {
        return null;
    } else return raw * enc.scale;
}