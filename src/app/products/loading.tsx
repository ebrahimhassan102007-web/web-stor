export default function ProductsLoading() {
  return (
    <div className="shell py-5 sm:py-7">
      <div className="skeleton mb-3 h-4 w-40" />
      <div className="skeleton mb-5 h-7 w-64" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="mp-card hidden space-y-4 p-4 lg:col-span-3 lg:block">
          <div className="skeleton h-5 w-28" />
          <div className="skeleton h-32 w-full" />
          <div className="skeleton h-5 w-24" />
          <div className="skeleton h-28 w-full" />
        </div>
        <div className="lg:col-span-9">
          <div className="skeleton mb-4 h-12 w-full" />
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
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
    </div>
  );
}
