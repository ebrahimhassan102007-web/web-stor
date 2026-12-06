"use client";

import { useState } from "react";
import type { ListingImageMeta } from "@/lib/marketplace/listing-store";

export function ListingGallery({
  images,
  title,
  ar,
}: {
  images: ListingImageMeta[];
  title: string;
  ar: boolean;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const active = images[activeIndex] ?? images[0];

  if (!active) {
    return (
      <div className="mp-card grid aspect-[4/3] w-full place-items-center bg-raised text-sm text-muted">
        {ar ? "لا توجد صور مرفوعة لهذا الإعلان" : "No photos uploaded for this listing"}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="mp-card relative aspect-[4/3] w-full overflow-hidden bg-raised">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`/api/marketplaces/images/${active.id}`}
          alt={`${title} (${activeIndex + 1}/${images.length})`}
          className="h-full w-full object-contain bg-raised"
        />
        {images.length > 1 && (
          <span
            className="absolute bottom-3 rounded-full bg-black/70 px-3 py-1 text-xs font-bold text-white ltr:right-3 rtl:left-3"
            dir="ltr"
          >
            {activeIndex + 1} / {images.length}
          </span>
        )}
      </div>

      {images.length > 1 && (
        <div className="grid grid-cols-6 gap-2">
          {images.map((img, idx) => (
            <button
              key={img.id}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={ar ? `عرض الصورة ${idx + 1}` : `View photo ${idx + 1}`}
              aria-pressed={idx === activeIndex}
              className={`relative aspect-square overflow-hidden rounded-lg border-2 transition ${
                idx === activeIndex
                  ? "border-primary ring-2 ring-primary/30"
                  : "border-edge opacity-80 hover:opacity-100"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/marketplaces/images/${img.id}`}
                alt=""
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
