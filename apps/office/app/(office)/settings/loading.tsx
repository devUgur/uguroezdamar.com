import { Skeleton } from "@ugur/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Lädt" className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <div className="grid gap-3 sm:grid-cols-2">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-24" />
        ))}
      </div>
    </div>
  );
}
