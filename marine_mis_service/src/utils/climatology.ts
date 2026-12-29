/**
 * 날짜마다 "최근 6년 평균 수온"을 만든다.
 *
 * 들어오는 것
 *   values : 한 지점의 날짜별 수온 (°C). 값이 없는 날은 null
 *   dates  : values 와 같은 길이, 같은 순서의 'YYYY-MM-DD'
 *
 * 돌려주는 것
 *   values 와 같은 길이의 배열. i 번째 = dates[i] 와 "월-일"이 같은 모든 해의 평균.
 *   평균 낼 값이 하나도 없으면 null.
 *
 * 손으로 확인할 예
 *   dates  = ['2023-08-15', '2023-08-16', '2024-08-15', '2024-08-16']
 *   values = [ 26,           27,           30,           null        ]
 *   결과   = [ 28,           27,           28,           27          ]
 */
export function dailyAverage(
    values: (number | null)[],
    dates: string[],  // 날짜
): (number | null)[] {
    // 월-일('08-15') → 지금까지 더한 값과 더한 개수
    const totals = new Map<string, { sum: number; count: number }>();

    // 모든 날을 한 번 돌면서 월-일별 합계와 개수를 모은다.
    for (let i = 0; i < dates.length; i++) {
        const value = values[i];
        if (value == null) continue; // 값이 없는 날은 합계에도 개수에도 넣지 않는다

        const key = dates[i]!.slice(5); // '2023-08-15' → '08-15'
        const total = totals.get(key);

        if (total) {
            total.sum += value;
            total.count += 1;
        } else {
            totals.set(key, { sum: value, count: 1 }); // 그 월-일이 처음 나온 경우
        }
    }

    // 2. 날짜마다 그 월-일의 평균을 꺼내 같은 길이의 배열을 만든다.
    return dates.map((date) => {
        const key = date.slice(5);
        const total = totals.get(key);

        // 6년 내내 값이 없던 월-일(육지 칸 등)은 totals 에 없다.
        return total ? total.sum / total.count : null;
    });
}
