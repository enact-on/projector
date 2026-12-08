<script setup lang="ts">
import type { NuxtError } from "#app";

// Replaces app.vue when a page or plugin throws, or a route does not exist.
const props = defineProps<{ error: NuxtError }>();

const notFound = computed(() => props.error.status === 404);
const message = computed(() => {
  if (notFound.value) return "The page you are looking for does not exist.";
  if (import.meta.dev) return props.error.message;
  return "An unexpected error occurred. Please try again.";
});

function goHome() {
  clearError({ redirect: "/" });
}
</script>

<template>
  <main role="alert" class="container mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10">
    <h1 class="text-2xl font-semibold">
      {{ notFound ? "Page not found" : "Something went wrong" }}
    </h1>
    <p class="text-muted">{{ message }}</p>
    <div>
      <button type="button" class="underline underline-offset-4" @click="goHome">Go home</button>
    </div>
  </main>
</template>
