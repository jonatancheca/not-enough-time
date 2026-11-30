<script setup lang="ts">
definePageMeta({
  middleware: (to) => navigateTo({ path: '/shorts/', query: to.query, hash: to.hash }, { replace: true, redirectCode: 301 })
})
</script>

<template>
  <NuxtLink to="/shorts/">Ver mis Shorts</NuxtLink>
</template>
