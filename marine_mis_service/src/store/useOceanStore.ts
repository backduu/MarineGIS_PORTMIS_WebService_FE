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


    watch(selectedDate, async (date) => {
        if(date === undefined) return;
        try {
            const frameData = await getFrame(date);

            // await 하는 동안 사용자가 다른 날짜로 옮겼다면, 이 결과는 지난 날짜의 것이므로 버린다.
            // 느린 요청이 빠른 요청 뒤에 도착해서 최신 값을 덮어쓰는 것을 막음.
            if(date !== selectedDate.value) return;

            frame.value = frameData;
        } catch (e) {
            // 이미 지나간 날짜의 실패는 사용자에게 알릴 필요가 없다
            if(date !== selectedDate.value) return;

            useToastStore().addToast('Failed to load frame', 'error');
            console.error(e);
        }
    })

    return {
        manifest,
        selectedIndex,
        selectedDate,
        frame,
        init
    };
});