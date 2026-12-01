export default function SellerLoading() {
  return (
    <div className="shell py-6 space-y-5">
      <div className="skeleton h-28 w-full" />
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="skeleton h-20 w-full" />
        ))}
      </div>
      <div className="skeleton h-36 w-full" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="skeleton h-80 lg:col-span-3" />
        <div className="skeleton h-80 lg:col-span-9" />
      </div>
    </div>
  );
}
