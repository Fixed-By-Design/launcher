<script setup lang="ts">
defineProps<{ rider?: string }>()
</script>

<template>
  <div class="train">
    <img :src="rider ? './station/train-empty.webp' : './station/train.webp'" alt="">
    <img v-if="rider" class="rider" :src="rider" alt="">
  </div>
</template>
