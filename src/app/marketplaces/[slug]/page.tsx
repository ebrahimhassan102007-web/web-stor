import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getMarketplace, marketplaces } from "@/lib/marketplaces";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return marketplaces.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const market = getMarketplace(slug);
  return { title: market?.name ?? "المتجر", description: market?.description };
}

export default async function MarketplaceDetailPage({ params }: Props) {
  const { slug } = await params;
  const market = getMarketplace(slug);
  if (!market) notFound();

  return (
    <div dir="rtl" className="min-h-screen bg-[#f7f8fb] text-[#182238]">
      <section className="bg-[#101a31] text-white">
        <div className="mx-auto max-w-7xl px-5 py-6 md:px-8">
          <Link href="/marketplaces" className="text-sm text-slate-300 hover:text-white">← كل المتاجر</Link>
          <div className="grid gap-8 py-10 md:grid-cols-2 md:items-center md:py-16">
            <div>
              <p className="font-bold" style={{color:market.accent}}>{market.eyebrow}</p>
              <h1 className="mt-3 text-4xl font-black leading-tight md:text-5xl">{market.title}</h1>
              <p className="mt-5 text-lg leading-8 text-slate-300">{market.description}</p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link href="/seller" className="rounded-xl px-6 py-3 font-bold text-white" style={{backgroundColor:market.accent}}>اعرض منتجك أو خدمتك</Link>
                <Link href="/register" className="rounded-xl border border-white/25 px-6 py-3 font-bold text-white hover:bg-white/10">إنشاء حساب</Link>
              </div>
            </div>
            <div className="relative mx-auto aspect-[5/4] w-full max-w-xl overflow-hidden rounded-[2rem] border border-white/10 bg-white shadow-2xl">
              <Image src={market.image} alt={market.eyebrow} fill priority sizes="(max-width: 768px) 90vw, 560px" className="object-cover" />
            </div>
          </div>
        </div>
      </section>
      <section className="mx-auto grid max-w-7xl gap-8 px-5 py-14 md:grid-cols-[1.1fr_.9fr] md:px-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-7 shadow-sm">
          <h2 className="text-2xl font-black">إيه اللي ممكن تعرضه؟</h2>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">{market.listingTypes.map((type) => <div key={type} className="rounded-2xl bg-slate-50 p-4 font-bold"><span className="ml-2" style={{color:market.accent}}>✦</span>{type}</div>)}</div>
          <h3 className="mt-8 text-lg font-black">كلمات يبحث عنها العملاء</h3>
          <div className="mt-3 flex flex-wrap gap-2">{market.tags.map(tag => <span key={tag} className="rounded-full px-4 py-2 text-sm font-semibold" style={{backgroundColor:market.accent+"18",color:market.accent}}>{tag}</span>)}</div>
        </div>
        <div className="rounded-3xl bg-[#e9f4f1] p-7">
          <p className="font-bold text-[#0b806b]">للبائعين والوسطاء</p>
          <h2 className="mt-2 text-2xl font-black">ابدأ عرضك على E-VORA</h2>
          <p className="mt-3 leading-7 text-slate-700">{market.sellerPitch}</p>
          <ol className="mt-6 space-y-4">{market.howItWorks.map((step,index) => <li key={step} className="flex gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0b806b] font-bold text-white">{index+1}</span><span className="pt-1 text-sm leading-6 text-slate-700">{step}</span></li>)}</ol>
          <Link href="/seller" className="mt-7 block rounded-xl bg-[#0b806b] px-5 py-4 text-center font-bold text-white hover:bg-[#086b59]">انتقل إلى لوحة البائع</Link>
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-5 pb-14 md:px-8"><p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-900">الأسعار والعروض والتوافر يحددها البائع الفعلي. لا تعرض هذه الصفحة مخزونًا تجريبيًا على أنه حقيقي، ولا تعتبر E-VORA وسيطًا عقاريًا أو ضامنًا للصفقة.</p></div>
    </div>
  );
}
