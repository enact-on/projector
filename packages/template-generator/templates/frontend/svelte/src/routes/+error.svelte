<script lang="ts">
	import { page } from '$app/state';

	// SvelteKit replaces unexpected errors' messages with "Internal Error" in production.
	const notFound = $derived(page.status === 404);
	const showDetails = import.meta.env.DEV;
</script>

<main role="alert" class="container mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10">
	<h1 class="text-2xl font-semibold">{notFound ? 'Page not found' : 'Something went wrong'}</h1>
	<p class="text-muted-foreground">
		{#if notFound}
			The page you are looking for does not exist.
		{:else if showDetails && page.error}
			{page.error.message}
		{:else}
			An unexpected error occurred. Please try again.
		{/if}
	</p>
	<div>
		<a href="/" class="underline underline-offset-4">Go home</a>
	</div>
</main>
