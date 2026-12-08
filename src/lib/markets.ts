/**
 * Storefront market directory. These are static presentation routes only:
 * they do not read or write the database, imply live inventory, or fabricate
 * listing counts and prices. Each market's facets are staged and disabled
 * until real listings are connected.
 */
export const MARKETS = [
  {
    slug: "gaming",
    name: "Gaming",
    nameAr: "الجيمينج",
    icon: "🎮",
    image: "/markets/gaming.webp",
    description: "Explore games, consoles and gaming gear from one focused destination.",
    descriptionAr: "تصفّح الألعاب وأجهزة اللعب وملحقاتها من وجهة واحدة واضحة.",
    filters: [
      {
        name: "Category",
        nameAr: "الفئة",
        options: [
          { value: "games", label: "Games", labelAr: "ألعاب" },
          { value: "consoles", label: "Consoles", labelAr: "أجهزة اللعب" },
          { value: "accessories", label: "Accessories", labelAr: "ملحقات" },
        ],
      },
      {
        name: "Platform",
        nameAr: "المنصة",
        options: [
          { value: "pc", label: "PC", labelAr: "كمبيوتر" },
          { value: "console", label: "Console", labelAr: "كونسول" },
          { value: "mobile", label: "Mobile", labelAr: "موبايل" },
        ],
      },
    ],
  },
  {
    slug: "homes",
    name: "Homes",
    nameAr: "العقارات والمنازل",
    icon: "🏡",
    image: "/markets/homes.webp",
    description: "Discover homes, apartments and property opportunities.",
    descriptionAr: "اكتشف المنازل والشقق والفرص العقارية.",
    filters: [
      {
        name: "Listing type",
        nameAr: "نوع الإعلان",
        options: [
          { value: "sale", label: "For sale", labelAr: "للبيع" },
          { value: "rent", label: "For rent", labelAr: "للإيجار" },
        ],
      },
      {
        name: "Property type",
        nameAr: "نوع العقار",
        options: [
          { value: "apartment", label: "Apartment", labelAr: "شقة" },
          { value: "house", label: "House", labelAr: "منزل" },
          { value: "villa", label: "Villa", labelAr: "فيلا" },
          { value: "land", label: "Land", labelAr: "أرض" },
        ],
      },
    ],
  },
  {
    slug: "tech",
    name: "Tech",
    nameAr: "التقنية والإلكترونيات",
    icon: "💻",
    image: "/markets/tech.webp",
    description: "Browse computers, phones and everyday technology.",
    descriptionAr: "تصفّح أجهزة الكمبيوتر والهواتف وتقنياتك اليومية.",
    filters: [
      {
        name: "Category",
        nameAr: "الفئة",
        options: [
          { value: "computers", label: "Computers", labelAr: "كمبيوتر" },
          { value: "phones", label: "Phones", labelAr: "هواتف" },
          { value: "audio", label: "Audio", labelAr: "صوتيات" },
          { value: "smart-home", label: "Smart home", labelAr: "منزل ذكي" },
        ],
      },
      {
        name: "Condition",
        nameAr: "الحالة",
        options: [
          { value: "new", label: "New", labelAr: "جديد" },
          { value: "preowned", label: "Pre-owned", labelAr: "مستعمل" },
        ],
      },
    ],
  },
  {
    slug: "furniture",
    name: "Furniture",
    nameAr: "الأثاث",
    icon: "🛋️",
    image: "/markets/furniture.webp",
    description: "Find considered furniture for living, working and resting.",
    descriptionAr: "اعثر على أثاث مناسب للمعيشة والعمل والاسترخاء.",
    filters: [
      {
        name: "Room",
        nameAr: "الغرفة",
        options: [
          { value: "living", label: "Living room", labelAr: "غرفة المعيشة" },
          { value: "bedroom", label: "Bedroom", labelAr: "غرفة النوم" },
          { value: "office", label: "Home office", labelAr: "مكتب منزلي" },
        ],
      },
      {
        name: "Condition",
        nameAr: "الحالة",
        options: [
          { value: "new", label: "New", labelAr: "جديد" },
          { value: "preowned", label: "Pre-owned", labelAr: "مستعمل" },
        ],
      },
    ],
  },
  {
    slug: "vehicles",
    name: "Vehicles",
    nameAr: "السيارات والمركبات",
    icon: "🚗",
    image: "/markets/vehicles.webp",
    description: "Explore cars and other vehicles with room for clear details.",
    descriptionAr: "استكشف السيارات والمركبات مع مساحة لتفاصيل واضحة.",
    filters: [
      {
        name: "Vehicle type",
        nameAr: "نوع المركبة",
        options: [
          { value: "cars", label: "Cars", labelAr: "سيارات" },
          { value: "motorcycles", label: "Motorcycles", labelAr: "دراجات نارية" },
          { value: "commercial", label: "Commercial", labelAr: "مركبات تجارية" },
        ],
      },
      {
        name: "Condition",
        nameAr: "الحالة",
        options: [
          { value: "new", label: "New", labelAr: "جديد" },
          { value: "used", label: "Used", labelAr: "مستعمل" },
        ],
      },
    ],
  },
  {
    slug: "services",
    name: "Services",
    nameAr: "الخدمات",
    icon: "🧰",
    image: "/markets/services.webp",
    description: "Connect with local professionals and helpful services.",
    descriptionAr: "تواصل مع المتخصصين المحليين ومقدمي الخدمات.",
    filters: [
      {
        name: "Service type",
        nameAr: "نوع الخدمة",
        options: [
          { value: "home", label: "Home services", labelAr: "خدمات منزلية" },
          { value: "professional", label: "Professional", labelAr: "خدمات مهنية" },
          { value: "lessons", label: "Lessons", labelAr: "دروس وتعليم" },
        ],
      },
      {
        name: "Delivery",
        nameAr: "طريقة تقديم الخدمة",
        options: [
          { value: "in-person", label: "In person", labelAr: "حضوري" },
          { value: "remote", label: "Remote", labelAr: "عن بُعد" },
        ],
      },
    ],
  },
  {
    slug: "fashion",
    name: "Fashion",
    nameAr: "الأزياء",
    icon: "👗",
    image: "/markets/fashion.webp",
    description: "Explore clothing, accessories and personal style.",
    descriptionAr: "تصفّح الملابس والإكسسوارات واختيارات تعبر عن أسلوبك.",
    filters: [
      {
        name: "Department",
        nameAr: "القسم",
        options: [
          { value: "women", label: "Women", labelAr: "نساء" },
          { value: "men", label: "Men", labelAr: "رجال" },
          { value: "kids", label: "Kids", labelAr: "أطفال" },
          { value: "accessories", label: "Accessories", labelAr: "إكسسوارات" },
        ],
      },
      {
        name: "Condition",
        nameAr: "الحالة",
        options: [
          { value: "new", label: "New", labelAr: "جديد" },
          { value: "preowned", label: "Pre-owned", labelAr: "مستعمل" },
        ],
      },
    ],
  },
  {
    slug: "digital",
    name: "Digital",
    nameAr: "المنتجات الرقمية",
    icon: "✨",
    image: "/markets/digital.webp",
    description: "Explore the digital catalogue: game top-ups, gift cards, plans and keys.",
    descriptionAr: "استكشف الكتالوج الرقمي: شحن الألعاب وبطاقات الهدايا والاشتراكات والمفاتيح.",
    filters: [
      {
        name: "Category",
        nameAr: "الفئة",
        options: [
          { value: "topups", label: "Game top-ups", labelAr: "شحن ألعاب" },
          { value: "gift-cards", label: "Gift cards", labelAr: "بطاقات هدايا" },
          { value: "subscriptions", label: "Subscriptions", labelAr: "اشتراكات" },
          { value: "software-keys", label: "Software & game keys", labelAr: "مفاتيح برامج وألعاب" },
        ],
      },
      {
        name: "Platform",
        nameAr: "المنصة",
        options: [
          { value: "pc", label: "PC", labelAr: "كمبيوتر" },
          { value: "console", label: "Console", labelAr: "كونسول" },
          { value: "mobile", label: "Mobile", labelAr: "موبايل" },
        ],
      },
    ],
  },
] as const;

export type Market = (typeof MARKETS)[number];
export type MarketSlug = Market["slug"];

export function getMarketBySlug(slug: string): Market | undefined {
  return MARKETS.find((market) => market.slug === slug);
}
