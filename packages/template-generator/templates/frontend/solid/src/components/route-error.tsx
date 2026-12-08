import { Show } from "solid-js";

interface RouteErrorProps {
  /** The value that was thrown. It is not always an `Error` instance. */
  error: unknown;
  /** Clears the boundary and renders the route again. */
  onRetry: () => void;
}

/** Fallback UI rendered by the app's error boundary when a route throws. */
export default function RouteError(props: RouteErrorProps) {
  // Error details are only shown in development.
  const details = () =>
    import.meta.env.DEV && props.error instanceof Error ? props.error : undefined;

  return (
    <main role="alert" class="container mx-auto flex max-w-3xl flex-col gap-4 px-4 py-10">
      <h1 class="text-2xl font-semibold">Something went wrong</h1>
      <p class="text-muted-foreground">
        {details()?.message ?? "An unexpected error occurred. Please try again."}
      </p>
      <Show when={details()?.stack}>
        {(stack) => (
          <pre class="overflow-x-auto rounded-md border p-4 text-xs">
            <code>{stack()}</code>
          </pre>
        )}
      </Show>
      <div>
        <button type="button" class="rounded-md border px-3 py-1.5 text-sm" onClick={props.onRetry}>
          Try again
        </button>
      </div>
    </main>
  );
}
