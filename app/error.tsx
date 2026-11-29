"use client";

// Shown when a page or a save fails (for example the database is unreachable), instead of a blank screen.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card p-6 max-w-xl">
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="text-sm text-muted mt-2">
        The last action did not complete. Check the database connection and try again.
        {error.digest ? ` (reference ${error.digest})` : ""}
      </p>
      <button className="btn-solid mt-4" onClick={reset}>Try again</button>
    </div>
  );
}
