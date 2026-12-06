import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { marketplaces } from "@/lib/marketplaces";

export const metadata: Metadata = {
  title: "متاجر E-VORA المتخصصة",
  description: "اكتشف متاجر الألعاب والعقارات والإلكترونيات والأثاث والسيارات والخدمات والموضة والمنتجات الرقمية في مصر."
};

export default function MarketplacesPage() {
  return (
    <div dir="rtl" className="min-h-screen bg-[#f7f8fb] text-[#182238]">
      <section className="relative overflow-hidden bg-[#101a31] text-white">
        <div className="absolute -left-24 -top-32 h-96 w-96 rounded-full bg-[#8b5cf6]/25 blur-3xl" />
        <div className="absolute -bottom-40 right-1/3 h-96 w-96 rounded-full bg-[#0f9f83]/20 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl gap-10 px-5 py-16 md:grid-cols-[1.1fr_.9fr] md:items-center md:px-8 md:py-24">
          <div>
            <p className="mb-4 inline-flex rounded-full border border-white/20 bg-white/10 px-4 py-2 text-sm text-cyan-100">سوق واحد • متاجر متخصصة • كل مصر</p>
            <h1 className="max-w-3xl text-4xl font-black leading-tight md:text-6xl">كل سوق له مكانه.<br /><span className="text-cyan-300">وكل بائع له فرصته.</span></h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-300">اكتشف أسواق E-VORA المتخصصة، أو ابدأ عرض منتجاتك وخدماتك لجمهور من مختلف محافظات مصر.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#all-markets" className="rounded-xl bg-white px-6 py-3 font-bold text-[#101a31] transition hover:bg-cyan-100">اكتشف المتاجر</a>
              <Link href="/seller" className="rounded-xl border border-white/30 px-6 py-3 font-bold text-white transition hover:bg-white/10">ابدأ كبائع أو وسيط</Link>
            </div>
            <div className="mt-10 flex flex-wrap gap-6 text-sm text-slate-300">
              <span>◈ 8 أسواق متخصصة</span><span>◈ تغطية كل المحافظات</span><span>◈ انضمام مفتوح للبائعين</span>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-xl">
            <div className="grid grid-cols-2 gap-3">
              {marketplaces.slice(0,4).map((market, index) => (
                <Link key={market.slug} href={`/marketplaces/${market.slug}`} className={`group relative overflow-hidden rounded-3xl border border-white/10 bg-white/10 p-3 backdrop-blur transition hover:-translate-y-1 hover:bg-white/15 ${index % 2 ? "mt-7" : ""}`}>
                  <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-white">
                    <Image src={market.image} alt={market.eyebrow} fill sizes="(max-width: 768px) 45vw, 240px" className="object-cover transition duration-500 group-hover:scale-105" />
                  </div>
                  <p className="px-1 pb-1 pt-3 font-bold">{market.name}</p>
                </Link>
              ))}
            </div>
            <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-[#1c2a45] px-5 py-3 text-sm font-bold shadow-xl">من القاهرة لأسوان وسيناء والساحل</div>
          </div>
        </div>
      </section>

      <section id="all-markets" className="mx-auto max-w-7xl px-5 py-16 md:px-8 md:py-20">
        <div className="mb-9 flex flex-wrap items-end justify-between gap-4">
          <div><p className="text-sm font-bold text-[#0f9f83]">اختار عالمك</p><h2 className="mt-2 text-3xl font-black md:text-4xl">متاجر E-VORA</h2><p className="mt-3 text-slate-600">كل متجر له تصنيفه وتجربة تناسب نوع العرض.</p></div>
          <span className="rounded-full bg-white px-4 py-2 text-sm font-bold text-slate-600 shadow-sm">مصر كلها</span>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {marketplaces.map((market) => (
            <Link key={market.slug} href={`/marketplaces/${market.slug}`} className="group overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl">
              <div className="relative aspect-[5/4] overflow-hidden bg-slate-100">
                <Image src={market.image} alt={market.eyebrow} fill sizes="(max-width: 768px) 90vw, (max-width: 1200px) 45vw, 280px" className="object-cover transition duration-500 group-hover:scale-105" />
                <span className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-xs font-bold text-slate-800">{market.eyebrow}</span>
              </div>
              <div className="p-5">
                <h3 className="text-xl font-black">{market.name}</h3>
                <p className="mt-2 min-h-14 text-sm leading-7 text-slate-600">{market.description}</p>
                <div className="mt-4 flex flex-wrap gap-2">{market.tags.slice(0,3).map(tag => <span key={tag} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{tag}</span>)}</div>
                <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-sm font-bold" style={{color:market.accent}}>ادخل المتجر <span aria-hidden="true">←</span></div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-16 md:px-8">
        <div className="overflow-hidden rounded-[2rem] bg-[#e9f4f1] p-7 md:p-12">
          <div className="grid gap-8 md:grid-cols-[1fr_auto] md:items-center">
            <div><p className="font-bold text-[#0b806b]">مساحة لأصحاب الأعمال</p><h2 className="mt-2 text-3xl font-black">عندك منتج أو خدمة أو عقار؟ مكانك هنا.</h2><p className="mt-4 max-w-2xl leading-8 text-slate-700">البائعون والملاك والوسطاء ومقدمو الخدمات مرحب بهم. جهّز صورك الأصلية وتفاصيل عرضك، وابدأ من لوحة البائع الحالية.</p></div>
            <Link href="/seller" className="inline-flex justify-center rounded-xl bg-[#0b806b] px-7 py-4 font-bold text-white shadow-lg transition hover:bg-[#086b59]">افتح لوحة البائع</Link>
          </div>
          <p className="mt-6 border-t border-[#c9e2db] pt-4 text-xs leading-6 text-slate-600">تنبيه: صفحات المتاجر تعرض مجالات البيع فقط. لا توجد إعلانات أو بائعون معتمدون تلقائيًا؛ يجب أن يضيف البائع عرضه بنفسه، وتخضع الخدمات والمنتجات للمراجعة والسياسات.</p>
        </div>
      </section>
    </div>
  );
}
