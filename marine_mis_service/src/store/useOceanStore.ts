import {defineStore} from "pinia";
import {ref} from "vue";
import {loadManifest} from "@/services/oceanDataService";
import {useToastStore} from "@/store/useToastStore";
import type {OceanManifest} from "@/services/oceanDataService";

export const useOceanStore = defineStore('ocean', () => {
    const manifest = ref<OceanManifest | null>(null);
    // 선택된 날의 번호 (manifest.dates 의 index). 날짜 문자열은 manifest.dates[selectedIndex] 로 얻는다
    const selectedIndex = ref<number | undefined>(undefined);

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

    return {
        manifest,
        selectedIndex,
        init
    };
});