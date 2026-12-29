/** Shown the moment a page is tapped, until its content arrives. */
export function PageLoading() {
  return (
    <div role="status" className="mx-auto w-full max-w-2xl space-y-4 px-4 py-6">
      <span className="sr-only">טוען…</span>
      <div className="h-7 w-32 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
      <div className="h-24 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />
      <div className="h-48 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />
    </div>
  );
}
