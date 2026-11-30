<script setup lang="ts">
const firefoxAndroid = ref(false)
onMounted(() => {
  firefoxAndroid.value = /Android/.test(navigator.userAgent) && /Firefox\//.test(navigator.userAgent)
})
</script>

<template>
  <details v-if="firefoxAndroid" class="install-help text-sm text-slate-700">
    <summary class="w-fit cursor-pointer py-3 font-semibold">Cómo instalar la app</summary>
    <p>Abre el menú ⋮ de Firefox y pulsa «Añadir app a la pantalla de inicio» o «Instalar», según la versión. Confirma y abre Mis Shorts desde el nuevo icono.</p>
  </details>
</template>

<style scoped>
@media not all and (display-mode: browser) {
  .install-help {
    display: none;
  }
}
</style>
