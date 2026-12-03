export default function OffersLoading() {
  return (
    <div className="shell py-5 sm:py-7 space-y-8" aria-hidden="true">
      <div className="skeleton h-32 w-full rounded-2xl sm:h-36" />
      <div>
        <div className="skeleton mb-4 h-6 w-56" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="mp-card space-y-2.5 p-4">
              <div className="skeleton h-5 w-32" />
              <div className="skeleton h-8 w-24" />
              <div className="skeleton h-4 w-full" />
              <div className="skeleton h-9 w-28" />
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="skeleton mb-4 h-6 w-64" />
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="mp-card overflow-hidden">
              <div className="skeleton aspect-[16/11] w-full rounded-none" />
              <div className="space-y-2.5 p-3.5">
                <div className="skeleton h-3 w-20" />
                <div className="skeleton h-4 w-full" />
                <div className="skeleton h-5 w-24" />
                <div className="skeleton h-9 w-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
