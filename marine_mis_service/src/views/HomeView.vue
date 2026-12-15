<script setup lang="ts">
import MapBody from '@/components/map/MapBody.vue';
// 좌측 사이드바(Sidebar.vue)는 화면을 넓게 쓰기 위해 뺐다.
// 메뉴 대신 지도 위의 작은 패널(OceanPanel)로 조작한다. (docs/map-first-interaction-design.md 7장 참고)
</script>

<template>
  <div class="relative flex flex-1 overflow-hidden">
    <!-- 메인 바디 영역: 3D 지구본이 화면 전체를 쓴다. -->
    <MapBody />
  </div>
</template>

<style scoped>
</style>
