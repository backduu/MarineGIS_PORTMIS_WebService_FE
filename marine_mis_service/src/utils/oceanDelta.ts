// 두 날의 수온 배열을 비교해서 "하루 사이 변화량"을 만든다.
// 순수 함수만 둔다 (Vue/Cesium을 모름 → Node에서 바로 시험 가능).

/**
 * 오늘 − 어제 (단위: °C × 100, frame 과 같은 정수 단위).
 * 양수 = 어제보다 따뜻해짐, 음수 = 어제보다 차가워짐.
 *
 * @param cur    오늘 frame
 * @param prev   어제 frame (길이는 cur 와 같아야 함)
 * @param nodata 값 없음(육지)을 뜻하는 정수 (manifest.encoding.nodata = -32768)
 * @returns      같은 길이의 Int16Array. 오늘이나 어제 중 하나라도 육지인 칸은 nodata.
 */
export function diffFrames(cur: Int16Array, prev: Int16Array, nodata: number): Int16Array {
    const delta = new Int16Array(cur.length);

    for(let i = 0; i < cur.length; i++) {
        const curValue = cur[i];
        const prevValue = prev[i];

        // prev가 짧아서 읽지 못한 칸은 값 없음으로 둔다.
        if (curValue === undefined || prevValue === undefined) {
            delta[i] = nodata;
            continue;
        }

        if(curValue === nodata || prevValue === nodata) {
            delta[i] = nodata;
        } else  {
            delta[i] = curValue - prevValue;
        }
    }


    return delta;
}
