<script setup lang="ts">
import { computed } from 'vue'
import type { Journey } from '../shared/screen'
import Train from './Train.vue'
const props = defineProps<{ journey: Journey; rider?: string }>()
const stops = [{ name: 'Discord', at: 33 }, { name: 'Minecraft', at: 54 }, { name: 'Installation', at: 75 }, { name: 'Fixed SMP', at: 95 }]
const arrived = computed(() => props.journey.passed === stops.length)
const broken = computed(() => arrived.value && props.journey.problem)
const banner = (index: number) => index < props.journey.passed ? 'passed' : index === props.journey.passed && props.journey.problem ? 'problem' : 'ahead'
const position = computed(() => ({ '--train': props.journey.train, '--polished': arrived.value ? 100 : props.journey.train }))
</script>

<template>
  <div class="track" :style="position">
    <template v-if="!arrived">
      <img v-for="(stop, index) in stops" :key="stop.name" class="banner" :src="`./station/banner-${banner(index)}.webp`" alt="" :style="{ left: stop.at + '%' }">
    </template>
    <template v-if="broken"><div class="rail before-gap"></div><div class="rail torn"></div><div class="rail after-gap"></div></template>
    <template v-else><div class="rail oxidized"></div><div class="rail polished"></div></template>
    <Train :rider="rider" />
    <ol v-if="!arrived" class="stops" aria-label="Étapes jusqu’au serveur">
      <li v-for="(stop, index) in stops" :key="stop.name" :class="banner(index)" :aria-current="index === journey.passed ? 'step' : undefined" :style="{ left: stop.at + '%' }">{{ stop.name }}</li>
    </ol>
  </div>
</template>
