import {defineStore} from "pinia";
import {computed, ref, shallowRef, watch} from "vue";
import {getFrame, loadManifest} from "@/services/oceanDataService";
import {useToastStore} from "@/store/useToastStore";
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
            const frameData = await getFrame(date, controller.signal);

            // 지난 날짜의 결과는 버린다.
            if(date !== selectedDate.value) return;

            frame.value = frameData;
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
        isLoadingFrame,
        init
    };
});