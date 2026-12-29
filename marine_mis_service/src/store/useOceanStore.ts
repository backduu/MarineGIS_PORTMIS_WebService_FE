import {defineStore} from "pinia";
import {computed, ref, shallowRef, watch} from "vue";
import {getFrame, loadManifest} from "@/services/oceanDataService";
import {useToastStore} from "@/store/useToastStore";
import {diffFrames} from "@/utils/oceanDelta";
import type {OceanManifest} from "@/services/oceanDataService";


export const useOceanStore = defineStore('ocean', () => {
    const manifest = ref<OceanManifest | undefined>(undefined);
    // 선택된 날의 번호 (manifest.dates 의 index). 날짜 문자열은 manifest.dates[selectedIndex] 로 얻는다
    const selectedIndex = ref<number | undefined>(undefined);
    // 문자열 형태의 날짜
    const selectedDate = computed<string | undefined>(() => {
        if(selectedIndex.value === undefined) return undefined;

        return manifest.value?.dates[selectedIndex.value];
    });
    // 그 날의 수온 배열
    const frame = shallowRef<Int16Array | undefined>(undefined);

    // 어제 대비 변화량을 담는 배열
    const deltaFrame = shallowRef<Int16Array | undefined>(undefined);

    // 지도에 보여줄 내용
    const mode = ref<'sst' | 'delta'>('sst');

    // 전일 대비에서 "변한 곳"으로 칠할 최소 변화량(°C). 이보다 작은 변화는 칠하지 않는다.
    const deltaThreshold = ref(0.5);

    const previousDate = computed(() => {
        if(selectedIndex.value === undefined || selectedIndex.value === 0) return undefined;

        return manifest.value?.dates[selectedIndex.value - 1];
    });

    const sstMin = ref(-2);
    const sstMax = ref(35);

    const init = async () => {
        try {
            const manifestData = await loadManifest();

            // manifest의 값은 ref의 값은 .value로 넣음.
            manifest.value = manifestData;
            selectedIndex.value = manifestData.dates.length - 1;
        } catch (e) {
            useToastStore().addToast('Failed to load manifest', 'error');
            console.error(e);
        }
    }


    // 데이터를 받아오고 있는 로딩바 여부
    const isLoadingFrame = ref(false);

    // onCleanup: 이 감시 함수가 다음에 다시 실행되기 직전에 불러 주는 정리 함수를 등록한다.
    // 날짜가 또 바뀌면 이전 요청은 필요 없으므로 여기서 취소한다.
    watch(selectedDate, async (date, _oldDate, onCleanup) => {
        if(date === undefined) {
            isLoadingFrame.value = false;
            return;
        }

        const controller = new AbortController();
        onCleanup(() => controller.abort());

        isLoadingFrame.value = true;
        try {
            // 오늘 frame 과 "어제 frame" 을 동시에 받는다.
            //   - previousDate.value가 없으면 어제 쪽은 받지 않고 undefined
            //   - 취소가 함께 먹히도록 둘 다 같은 controller.signal 을 넘긴다.
            // await 하는 동안 previousDate 가 바뀔 수 있으니, 시작 시점의 값을 변수에 담아 둔다.
            const prevDate = previousDate.value;
            const [frameData, prevFrameData] = await Promise.all([
                getFrame(date, controller.signal),
                // Promise.all 은 약속이 아닌 undefined 값도 그대로 결과 칸에 넣어 준다.
                prevDate === undefined ? undefined : getFrame(prevDate, controller.signal),
            ]);

            // 지난 날짜의 결과는 버린다.
            if(date !== selectedDate.value) return;

            // frame 과 deltaFrame 은 같은 순간에 함께 바꾼다.
            const nodata = manifest.value?.encoding.nodata;
            frame.value = frameData;
            deltaFrame.value = (prevFrameData !== undefined && nodata !== undefined)
                ? diffFrames(frameData, prevFrameData, nodata)
                : undefined;

        } catch (e) {
            // 일부러 취소한 것, 또는 이미 지나간 날짜의 실패는 에러가 아님.
            if(controller.signal.aborted || date !== selectedDate.value) return;

            useToastStore().addToast('Failed to load frame', 'error');
            console.error(e);
        } finally {
            // 취소된 요청은 로딩 표시를 끄지 않는다. 뒤이어 시작된 새 요청이 이어서 로딩 중이기 때문이다.
            if(!controller.signal.aborted) {
                isLoadingFrame.value = false;
            }
        }
    })

    return {
        manifest,
        selectedIndex,
        selectedDate,
        frame,
        deltaFrame,
        mode,
        deltaThreshold,
        isLoadingFrame,
        sstMin,
        sstMax,
        init
    };
});