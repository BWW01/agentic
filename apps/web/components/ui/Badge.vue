<script setup lang="ts">
import { computed } from 'vue';
import { badgeClasses, type BadgeTone } from '~/utils/variants';

const props = withDefaults(defineProps<{ tone?: BadgeTone }>(), { tone: 'neutral' });

const classes = computed(() => badgeClasses(props.tone));
</script>

<template>
  <span :class="classes"><slot /></span>
</template>
