<script setup lang="ts">
/**
 * Header.vue: 애플리케이션 상단 바를 담당하는 컴포넌트입니다.
 * 로그인 성공 시 Pinia 스토어에서 사용자 이름을 가져와 표시합니다.
 */
import { useUserStore } from '@/store/useUserStore';
import { useMapStore } from '@/store/useMapStore';
import { storeToRefs } from 'pinia'; // 스토어의 상태를 반응형으로 유지하며 구조 분해 할당하기 위한 함수
import { useRouter } from 'vue-router';
import { ref } from 'vue';
import LoginModal from '@/components/auth/LoginModal.vue';

const userStore = useUserStore();
const mapStore = useMapStore();
// storeToRefs를 사용하면 userStore.user가 변경될 때 컴포넌트도 자동으로 업데이트됩니다.
const { user, isLoading } = storeToRefs(userStore);
const router = useRouter();

const isLoginModalOpen = ref(false);

const openLoginModal = () => {
  isLoginModalOpen.value = true;
};

const closeLoginModal = () => {
  isLoginModalOpen.value = false;
};

// 로그아웃 처리 함수
const handleLogout = () => {
  /*로그아웃 시 사용자 정보와 지도 상태를 모두 초기화합니다.*/
  userStore.clearUser();
  mapStore.resetMapState();

  // 로그아웃 후 뒤로가기 방지를 위해 replace 사용합니다.
  router.replace('/');
}

</script>

<template>
  <header class="relative bg-cy-bg/90 backdrop-blur text-slate-200 font-mono-cyber h-12 flex items-center justify-between px-5 border-b border-white/10 z-20">
    <div class="flex items-center gap-2.5 cursor-pointer group" @click="router.push('/')">
      <div class="rounded-md border border-white/15 p-1.5 group-hover:border-neon-cyan/60 transition">
        <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 text-neon-cyan" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
        </svg>
      </div>
      <span class="font-cyber text-sm font-medium uppercase tracking-[0.16em] text-slate-100">BigWave GIS <span class="text-neon-pink/80">Service</span></span>
    </div>

    <div class="flex items-center gap-5 text-xs">
      <span v-if="isLoading" class="flex items-center gap-2">
        <svg class="animate-spin h-4 w-4 text-neon-cyan" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        연결 중...
      </span>

      <template v-else-if="user">
        <div class="flex items-center gap-4 border-r border-white/10 pr-5 mr-1">
          <button class="text-slate-400 hover:text-slate-100 transition relative">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-[18px] w-[18px]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
            </svg>
            <span class="absolute top-0 right-0 block h-1.5 w-1.5 rounded-full bg-neon-pink"></span>
          </button>

          <div
            class="flex items-center gap-2 cursor-pointer text-slate-300 hover:text-slate-100 transition"
            @click="router.push('/mypage')"
          >
            <div class="w-6 h-6 rounded-full bg-neon-cyan/10 flex items-center justify-center text-[10px] font-semibold border border-neon-cyan/40 text-neon-cyan">
              {{ user.name.charAt(0) }}
            </div>
            <span><span class="font-semibold text-slate-100">{{ user.name }}</span>님 환영합니다</span>
          </div>
        </div>

        <button
            @click="handleLogout"
            class="flex items-center gap-1.5 rounded-md border border-white/15 text-slate-300 px-3 py-1.5 transition duration-200 text-xs hover:bg-white/10 hover:text-slate-100"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          로그아웃
        </button>
      </template>

      <div v-else class="flex gap-2">
        <button
            @click="openLoginModal"
            class="rounded-md border border-white/15 text-slate-300 px-3.5 py-1.5 text-xs transition hover:bg-white/10 hover:text-slate-100"
        >
          로그인
        </button>
        <button
            @click="router.push('/signup')"
            class="rounded-md bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/40 font-medium px-3.5 py-1.5 text-xs transition hover:bg-neon-cyan/25"
        >
          회원가입
        </button>
      </div>
    </div>
  </header>

  <!-- 로그인 모달 컴포넌트 -->
  <LoginModal :isOpen="isLoginModalOpen" @close="closeLoginModal" />
</template>

<style scoped>
</style>
