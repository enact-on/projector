import { Title } from "@solidjs/meta";
import type { RouteDefinition } from "@solidjs/router";
import { httpStatus } from "@solidjs/web";

export const route = {
  preload: () => httpStatus(404),
} satisfies RouteDefinition;

export default function NotFound() {
  return (
    <main class="container mx-auto max-w-3xl px-4 py-10">
      <Title>Not Found</Title>
      <h1 class="text-3xl font-bold">Page not found</h1>
      <p class="mt-2 text-muted-foreground">The page you are looking for does not exist.</p>
      <a href="/" class="mt-4 inline-block rounded-md border px-3 py-1.5 text-sm">
        Go home
      </a>
    </main>
  );
}
