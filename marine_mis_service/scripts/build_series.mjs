// 월별 파일([날짜][위도][경도])을 "지점별 시계열" 파일([지점][날짜])로 뒤집어 series.bin 을 만든다.
//
// 왜 필요한가
//   지도를 클릭했을 때 그 지점의 6년치 수온 곡선을 그리려면, 월별 파일 72개를 모두 받아야 한다. (약 39MB)
//   지점 기준으로 저장해 두면 한 지점의 값은 2192일 × 2바이트 = 약 4.3KB 가 한 덩어리로 붙어 있어서,
//   HTTP Range 요청으로 그 구간만 받을 수 있다.
//
// 파일 모양
//   series.bin : Int16Array (little endian), 길이 = 칸 수(nx*ny) × 날짜 수
//   index = (row * nx + col) * days + dayIndex     (row 는 남→북, dayIndex 는 manifest.dates 순서)
//   값 의미는 월별 파일과 같다. (°C × 100, 육지 = nodata)
//
// 사용법 (marine_mis_service 폴더에서)
//   node scripts/build_series.mjs
//   → public/data/ocean/sst/series.bin 을 만들고, manifest.json 에 "series" 항목을 추가한다.
//   preprocess_copernicus.py 를 다시 돌려 manifest.json 이 새로 써졌다면 이 스크립트도 다시 돌려야 한다.

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DIR = path.resolve('public/data/ocean/sst');
const manifestPath = path.join(DIR, 'manifest.json');

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const { nx, ny } = manifest.grid;
const cells = nx * ny;
const days = manifest.dates.length;

const dayIndexOf = new Map(manifest.dates.map((d, i) => [d, i]));
const series = new Int16Array(cells * days);

let filled = 0;
for (const month of manifest.months) {
  const buf = await readFile(path.join(DIR, month.file));
  if (buf.byteLength !== month.bytes) {
    throw new Error(`${month.file}: 크기가 manifest 와 다릅니다 (${buf.byteLength} / ${month.bytes})`);
  }
  // Buffer 는 풀(pool)의 일부를 가리킬 수 있어서, 복사해 정렬된 새 ArrayBuffer 로 만든다.
  const data = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const start = dayIndexOf.get(month.start);
  if (start === undefined) throw new Error(`${month.file}: 시작일 ${month.start} 이 dates 에 없습니다`);

  for (let d = 0; d < month.days; d++) {
    const day = start + d;
    const base = d * cells;
    for (let i = 0; i < cells; i++) {
      series[i * days + day] = data[base + i];
    }
    filled++;
  }
}

if (filled !== days) throw new Error(`채운 날짜 ${filled} 가 전체 ${days} 와 다릅니다`);

await writeFile(path.join(DIR, 'series.bin'), new Uint8Array(series.buffer));

manifest.series = {
  file: 'series.bin',
  layout: '[row*nx+col][day]',
  days,
  bytes: series.byteLength,
};
await writeFile(manifestPath, JSON.stringify(manifest, null, 2));

console.log(`series.bin: ${cells} 칸 × ${days} 일 = ${series.byteLength} bytes`);
