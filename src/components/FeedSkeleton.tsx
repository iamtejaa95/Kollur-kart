export function FeedSkeleton() {
  return (
    <div
      className="space-y-5 sm:space-y-8 kk-page-enter"
      aria-busy="true"
      aria-label="Loading neighborhood stores and fresh items"
      data-testid="feed-skeleton"
    >
      {/* Address Bar Skeleton */}
      <section
        className="p-4 rounded-2xl flex flex-col gap-3"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1px solid var(--kk-border)',
          boxShadow: 'var(--kk-shadow-card-rest)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="h-3.5 w-32 rounded-full kk-shimmer" />
          <div className="h-7 w-28 rounded-xl kk-shimmer" />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className="h-11 rounded-xl kk-shimmer" />
          <div className="h-11 rounded-xl kk-shimmer" />
          <div className="h-11 rounded-xl kk-shimmer" />
        </div>
        <div className="h-3 w-3/5 rounded-full kk-shimmer" />
      </section>

      {/* Hero Skeleton Card */}
      <section
        className="rounded-3xl overflow-hidden flex flex-row sm:grid sm:grid-cols-12 items-center sm:items-stretch p-3.5 sm:p-0 gap-3 sm:gap-0"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1px solid var(--kk-border)',
          boxShadow: 'var(--kk-shadow)',
        }}
      >
        <div className="flex-1 min-w-0 sm:col-span-7 sm:p-7 flex flex-col justify-center gap-2.5 sm:gap-3">
          <div className="h-3 w-28 rounded-full kk-shimmer" />
          <div className="h-5 sm:h-8 w-4/5 rounded-xl kk-shimmer" />
          <div className="hidden sm:block h-4 w-3/5 rounded-lg kk-shimmer" />
          <div className="flex items-center gap-2 pt-1">
            <div className="h-8 sm:h-10 w-24 sm:w-32 rounded-xl kk-shimmer" />
            <div className="h-8 sm:h-10 w-20 sm:w-28 rounded-xl kk-shimmer" />
          </div>
        </div>
        <div className="w-24 h-24 sm:w-auto sm:h-auto sm:col-span-5 sm:min-h-[210px] rounded-2xl sm:rounded-none kk-shimmer shrink-0" />
      </section>

      {/* Search Bar Skeleton */}
      <section
        className="p-3.5 rounded-2xl flex items-center gap-2"
        style={{
          backgroundColor: 'var(--kk-surface)',
          border: '1px solid var(--kk-border)',
          boxShadow: 'var(--kk-shadow-card-rest)',
        }}
      >
        <div className="h-10 flex-1 rounded-xl kk-shimmer" />
        <div className="h-10 w-10 rounded-xl kk-shimmer shrink-0" />
      </section>

      {/* Quick Category Grid Skeleton */}
      <section className="space-y-2.5">
        <div className="h-5 w-36 rounded-lg kk-shimmer" />
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[4/3.6] rounded-2xl kk-shimmer"
              style={{ border: '1px solid var(--kk-border)' }}
            />
          ))}
        </div>
      </section>

      {/* Popular Shelf Strip Skeleton */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="h-5 w-36 rounded-lg kk-shimmer" />
          <div className="h-3 w-20 rounded-full kk-shimmer" />
        </div>
        <div className="flex gap-3 overflow-hidden -mx-4 sm:mx-0 px-4 sm:px-0">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="shrink-0 w-[156px] sm:w-[178px] rounded-[22px] overflow-hidden"
              style={{
                backgroundColor: 'var(--kk-surface)',
                border: '1px solid var(--kk-border)',
                boxShadow: 'var(--kk-shadow-card-rest)',
              }}
            >
              <div className="aspect-[4/3] w-full kk-shimmer" />
              <div className="p-2.5 space-y-2">
                <div className="h-2.5 w-20 rounded-full kk-shimmer" />
                <div className="h-3.5 w-4/5 rounded-md kk-shimmer" />
                <div className="flex items-center justify-between pt-1">
                  <div className="h-4 w-10 rounded-md kk-shimmer" />
                  <div className="h-7 w-14 rounded-lg kk-shimmer" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Main Catalog Grid Skeleton */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="h-6 w-40 rounded-lg kk-shimmer" />
          <div className="h-3.5 w-16 rounded-full kk-shimmer" />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-5">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-[22px] overflow-hidden flex flex-col"
              style={{
                backgroundColor: 'var(--kk-surface)',
                border: '1px solid var(--kk-border)',
                boxShadow: 'var(--kk-shadow-card-rest)',
              }}
            >
              <div className="aspect-[4/3] w-full kk-shimmer" />
              <div className="p-3 sm:p-3.5 space-y-2">
                <div className="h-2.5 w-24 rounded-full kk-shimmer" />
                <div className="h-4 w-11/12 rounded-md kk-shimmer" />
                <div className="h-3 w-1/2 rounded-md kk-shimmer" />
                <div className="flex items-center justify-between pt-2">
                  <div className="h-5 w-12 rounded-md kk-shimmer" />
                  <div className="h-8 w-16 rounded-xl kk-shimmer" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
