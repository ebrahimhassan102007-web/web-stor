export default function AccountLoading() {
  return (
    <div className="shell py-6 space-y-5">
      <div className="skeleton h-24 w-full" />
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="skeleton h-24 w-full" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="skeleton h-52 lg:col-span-6" />
        <div className="skeleton h-52 lg:col-span-3" />
        <div className="skeleton h-52 lg:col-span-3" />
      </div>
    </div>
  );
}
