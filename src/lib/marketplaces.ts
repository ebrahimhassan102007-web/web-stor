import { z } from "zod";
import { normalizeSecurityInput } from "./security/digits";

/**
 * National specialist marketplaces (Egypt).
 *
 * Single source of truth for:
 *  - bilingual hub identity, categories and seller guidance;
 *  - the 27 Egyptian governorates (+ `all` for nationwide/remote delivery);
 *  - per-vertical attribute specifications AND their strict Zod schemas.
 *
 * Every attribute declared here is either filterable in the hub search or
 * rendered in the listing specifications — there are no decorative-only fields.
 * Legacy PR #47 fields (`name`, `eyebrow`, `title`, `description`, `tags`,
 * `sellerPitch`, `listingTypes`, `howItWorks`) remain exported unchanged in
 * shape so existing consumers keep working.
 */

export const MARKETPLACE_SLUGS = [
  "gaming",
  "homes",
  "tech",
  "furniture",
  "vehicles",
  "services",
  "fashion",
  "digital",
] as const;

export type MarketplaceSlug = (typeof MARKETPLACE_SLUGS)[number];

export function isMarketplaceSlug(value: unknown): value is MarketplaceSlug {
  return typeof value === "string" && (MARKETPLACE_SLUGS as readonly string[]).includes(value);
}

export type LocalizedOption = { value: string; ar: string; en: string };

export type AttributeField = {
  key: string;
  ar: string;
  en: string;
  type: "select" | "text" | "int" | "boolean";
  required: boolean;
  options?: readonly LocalizedOption[];
  min?: number;
  max?: number;
  maxLength?: number;
  /** How the field participates in hub filtering (undefined = detail/specs + text search only). */
  filter?: "select" | "range" | "boolean" | "text";
  unitAr?: string;
  unitEn?: string;
};

export type Marketplace = {
  slug: MarketplaceSlug;
  name: string;
  nameEn: string;
  shortAr: string;
  shortEn: string;
  eyebrow: string;
  eyebrowEn: string;
  title: string;
  titleEn: string;
  description: string;
  descriptionEn: string;
  accent: string;
  image: string;
  tags: string[];
  tagsEn: string[];
  sellerPitch: string;
  sellerPitchEn: string;
  listingTypes: string[];
  howItWorks: string[];
  howItWorksEn: string[];
  categories: readonly LocalizedOption[];
  attributes: readonly AttributeField[];
  pricePeriods: readonly LocalizedOption[];
  allowNationwideLocation: boolean;
};

const opt = (value: string, ar: string, en: string): LocalizedOption => ({ value, ar, en });

export const ADVERTISER_ROLES = ["owner", "seller", "broker"] as const;
export type AdvertiserRole = (typeof ADVERTISER_ROLES)[number];

export const ADVERTISER_ROLE_OPTIONS: readonly LocalizedOption[] = [
  opt("owner", "مالك مباشر", "Direct owner"),
  opt("seller", "بائع / تاجر", "Seller / merchant"),
  opt("broker", "وسيط / سمسار", "Broker / intermediary"),
];

export const CONTACT_METHODS = ["platform-inbox", "phone", "whatsapp"] as const;
export type ContactMethod = (typeof CONTACT_METHODS)[number];

export const CONTACT_METHOD_OPTIONS: readonly LocalizedOption[] = [
  opt("whatsapp", "واتساب + هاتف", "WhatsApp + Phone"),
  opt("phone", "اتصال هاتفي مباشر", "Direct phone call"),
  opt("platform-inbox", "رسائل المنصة فقط", "Platform inbox only"),
];

export const PRICE_TYPES = ["fixed", "negotiable", "on-request"] as const;
export type PriceType = (typeof PRICE_TYPES)[number];

export const PRICE_TYPE_OPTIONS: readonly LocalizedOption[] = [
  opt("fixed", "سعر محدد", "Fixed price"),
  opt("negotiable", "قابل للتفاوض", "Negotiable"),
  opt("on-request", "السعر عند التواصل", "Price on request"),
];

export const LISTING_STATUSES = [
  "draft",
  "pending",
  "published",
  "rejected",
  "paused",
  "archived",
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

/** All 27 Egyptian governorates. `all` is handled separately for remote/nationwide offers. */
export const EGYPT_GOVERNORATES: readonly LocalizedOption[] = [
  opt("cairo", "القاهرة", "Cairo"),
  opt("giza", "الجيزة", "Giza"),
  opt("alexandria", "الإسكندرية", "Alexandria"),
  opt("qalyubia", "القليوبية", "Qalyubia"),
  opt("sharqia", "الشرقية", "Sharqia"),
  opt("dakahlia", "الدقهلية", "Dakahlia"),
  opt("gharbia", "الغربية", "Gharbia"),
  opt("monufia", "المنوفية", "Monufia"),
  opt("beheira", "البحيرة", "Beheira"),
  opt("kafr-el-sheikh", "كفر الشيخ", "Kafr El Sheikh"),
  opt("damietta", "دمياط", "Damietta"),
  opt("port-said", "بورسعيد", "Port Said"),
  opt("ismailia", "الإسماعيلية", "Ismailia"),
  opt("suez", "السويس", "Suez"),
  opt("north-sinai", "شمال سيناء", "North Sinai"),
  opt("south-sinai", "جنوب سيناء", "South Sinai"),
  opt("fayoum", "الفيوم", "Fayoum"),
  opt("beni-suef", "بني سويف", "Beni Suef"),
  opt("minya", "المنيا", "Minya"),
  opt("asyut", "أسيوط", "Asyut"),
  opt("sohag", "سوهاج", "Sohag"),
  opt("qena", "قنا", "Qena"),
  opt("luxor", "الأقصر", "Luxor"),
  opt("aswan", "أسوان", "Aswan"),
  opt("red-sea", "البحر الأحمر", "Red Sea"),
  opt("new-valley", "الوادي الجديد", "New Valley"),
  opt("matrouh", "مطروح", "Matrouh"),
];

export const NATIONWIDE_OPTION: LocalizedOption = opt("all", "كل المحافظات / أونلاين", "Nationwide / online");

const GOVERNORATE_KEYS = new Set(EGYPT_GOVERNORATES.map((g) => g.value));

export function isGovernorateKey(value: unknown, allowNationwide = false): value is string {
  if (typeof value !== "string") return false;
  if (value === NATIONWIDE_OPTION.value) return allowNationwide;
  return GOVERNORATE_KEYS.has(value);
}

export function governorateLabel(key: string, locale: "ar" | "en"): string {
  if (key === NATIONWIDE_OPTION.value) return NATIONWIDE_OPTION[locale];
  const found = EGYPT_GOVERNORATES.find((g) => g.value === key);
  return found ? found[locale] : key;
}

const CONDITION_NEW_USED = [opt("new", "جديد", "New"), opt("used", "مستعمل", "Used")];
const TOTAL_ONLY = [opt("total", "سعر إجمالي", "Total price")];
const TOTAL_OR_UNIT = [opt("total", "سعر إجمالي", "Total price"), opt("per-unit", "للقطعة / الوحدة", "Per item / unit")];

export const marketplaces: Marketplace[] = [
  {
    slug: "gaming",
    name: "E-VORA Gaming",
    nameEn: "E-VORA Gaming",
    shortAr: "جيمينج",
    shortEn: "Gaming",
    eyebrow: "ألعاب وشحن رقمي",
    eyebrowEn: "Gaming & digital top-ups",
    title: "كل عالم الجيمينج في مكان واحد",
    titleEn: "Every corner of gaming in one place",
    description:
      "اعرض خدمات شحن الألعاب والاشتراكات الرقمية، أو اكتشف بائعين متخصصين في كل مصر. لا توجد أسعار أو بائعون وهميون؛ كل عرض يضيفه صاحبه.",
    descriptionEn:
      "Offer game top-ups and digital subscriptions, or find specialist sellers across Egypt. No fake prices or sellers — every offer is published by its owner after review.",
    accent: "#8b5cf6",
    image: "/marketplaces/gaming.svg",
    tags: ["PUBG Mobile", "Free Fire", "Roblox", "Steam", "PlayStation"],
    tagsEn: ["PUBG Mobile", "Free Fire", "Roblox", "Steam", "PlayStation"],
    sellerPitch: "لأصحاب خدمات الشحن والمتاجر الرقمية وموزعي الأكواد.",
    sellerPitchEn: "For top-up providers, digital stores and authorized code distributors.",
    listingTypes: ["شحن ألعاب", "بطاقات هدايا", "اشتراكات", "أكواد رقمية"],
    howItWorks: ["أنشئ حساب بائع", "أضف الخدمة والسعر ومدة التنفيذ", "استقبل طلبات العملاء من كل مصر"],
    howItWorksEn: ["Create a seller account", "Add service, price and delivery time", "Receive customer requests across Egypt"],
    categories: [
      opt("topup", "شحن شدات وجواهر", "In-game top-ups"),
      opt("gift-card", "بطاقات هدايا", "Gift cards"),
      opt("subscription", "اشتراكات ألعاب", "Game subscriptions"),
      opt("account-item", "حسابات وعناصر رقمية", "Accounts & digital items"),
    ],
    attributes: [
      {
        key: "game",
        ar: "اللعبة / المنصة",
        en: "Game / store",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("pubg-mobile", "PUBG Mobile", "PUBG Mobile"),
          opt("free-fire", "Free Fire", "Free Fire"),
          opt("roblox", "Roblox", "Roblox"),
          opt("fortnite", "Fortnite", "Fortnite"),
          opt("ea-fc", "EA Sports FC", "EA Sports FC"),
          opt("steam", "Steam", "Steam"),
          opt("playstation", "PlayStation", "PlayStation"),
          opt("xbox", "Xbox", "Xbox"),
          opt("other", "أخرى", "Other"),
        ],
      },
      {
        key: "region",
        ar: "دولة / منطقة الحساب",
        en: "Account country / region",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("global", "عالمي (Global)", "Global"),
          opt("eg", "مصر", "Egypt"),
          opt("mena", "الشرق الأوسط", "MENA"),
          opt("us", "أمريكي (US)", "US"),
          opt("eu", "أوروبي (EU)", "EU"),
          opt("tr", "تركي (TR)", "Türkiye"),
        ],
      },
      {
        key: "platform",
        ar: "منصة اللعب",
        en: "Gaming platform",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("mobile", "موبايل", "Mobile"),
          opt("pc", "كمبيوتر (PC)", "PC"),
          opt("playstation", "PlayStation", "PlayStation"),
          opt("xbox", "Xbox", "Xbox"),
          opt("nintendo", "Nintendo", "Nintendo"),
          opt("cross", "كل المنصات", "Cross-platform"),
        ],
      },
      {
        key: "topupType",
        ar: "نوع الشحن / العرض",
        en: "Top-up / offer type",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("uc", "شدات PUBG (UC)", "PUBG UC"),
          opt("diamonds", "جواهر Free Fire", "Free Fire Diamonds"),
          opt("robux", "روبوكس (Robux)", "Robux"),
          opt("v-bucks", "V-Bucks", "V-Bucks"),
          opt("wallet-credit", "رصيد متجر", "Store wallet credit"),
          opt("subscription", "اشتراك", "Subscription"),
          opt("other", "أخرى", "Other"),
        ],
      },
      {
        key: "deliveryMethod",
        ar: "طريقة التسليم",
        en: "Delivery method",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("player-id", "عبر ID اللاعب بدون كلمة مرور", "Player ID (no password)"),
          opt("code", "كود شحن رقمي", "Digital redeem code"),
          opt("gift", "إرسال كهدية داخل اللعبة", "In-game gift"),
          opt("account-activation", "تفعيل على الحساب", "Account activation"),
        ],
      },
      {
        key: "deliveryTime",
        ar: "مدة التنفيذ",
        en: "Delivery time",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("instant", "فوري", "Instant"),
          opt("under-1h", "خلال ساعة", "Under 1 hour"),
          opt("same-day", "في نفس اليوم", "Same day"),
          opt("scheduled", "بموعد متفق عليه", "Scheduled"),
        ],
      },
    ],
    pricePeriods: TOTAL_OR_UNIT,
    allowNationwideLocation: true,
  },
  {
    slug: "homes",
    name: "E-VORA Homes",
    nameEn: "E-VORA Homes",
    shortAr: "عقارات",
    shortEn: "Homes",
    eyebrow: "عقارات وسكن",
    eyebrowEn: "Real estate & housing",
    title: "بيتك أو عقارك يوصل للمهتمين",
    titleEn: "Put your property in front of real seekers",
    description:
      "منصة لإعلانات بيع وإيجار الشقق والمصايف والمحلات والمكاتب في المحافظات المصرية، مع تفاصيل واضحة وموقع وصور يرفعها المعلن.",
    descriptionEn:
      "Apartments, vacation homes, shops and offices for sale or rent across Egyptian governorates, with clear specs, location and owner-uploaded photos.",
    accent: "#0f9f83",
    image: "/marketplaces/homes.svg",
    tags: ["شقق إيجار", "شقق للبيع", "مصايف", "محلات", "مكاتب"],
    tagsEn: ["Rentals", "For sale", "Vacation homes", "Shops", "Offices"],
    sellerPitch: "للملاك والوسطاء والمكاتب العقارية مع توضيح صفة المعلن.",
    sellerPitchEn: "For owners, brokers and real-estate offices with clear advertiser disclosure.",
    listingTypes: ["إيجار جديد", "إيجار مفروش", "بيع", "تجاري وإداري"],
    howItWorks: ["سجّل كمعلن أو وسيط", "أضف صور العقار وموقعه وسعره", "تواصل مع المهتمين مباشرة"],
    howItWorksEn: ["Register as an owner or broker", "Add property photos, location and price", "Connect directly with interested buyers or tenants"],
    categories: [
      opt("sale", "بيع", "For sale"),
      opt("rent-long", "إيجار سكني / طويل", "Long-term rent"),
      opt("rent-furnished", "إيجار مفروش / مصيف", "Furnished / vacation rent"),
      opt("commercial", "تجاري وإداري وأراضٍ", "Commercial, office & land"),
    ],
    attributes: [
      {
        key: "dealType",
        ar: "نوع العرض",
        en: "Listing purpose",
        type: "select",
        required: true,
        filter: "select",
        options: [opt("sale", "بيع تمليك", "Sale"), opt("rent", "إيجار", "Rent")],
      },
      {
        key: "propertyType",
        ar: "نوع العقار",
        en: "Property type",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("apartment", "شقة", "Apartment"),
          opt("villa", "فيلا / تاون هاوس", "Villa / townhouse"),
          opt("duplex", "دوبلكس / بنتهاوس", "Duplex / penthouse"),
          opt("studio", "ستوديو / غرفة", "Studio / room"),
          opt("chalet", "شاليه / مصيف", "Chalet / vacation home"),
          opt("office", "مكتب إداري", "Office"),
          opt("shop", "محل تجاري", "Retail shop"),
          opt("land", "أرض", "Land"),
          opt("building", "عمارة كاملة", "Whole building"),
        ],
      },
      { key: "areaSqm", ar: "المساحة", en: "Area", type: "int", required: true, min: 5, max: 1_000_000, filter: "range", unitAr: "م²", unitEn: "sqm" },
      { key: "rooms", ar: "عدد الغرف", en: "Bedrooms", type: "int", required: true, min: 0, max: 40, filter: "select", unitAr: "غرف", unitEn: "rooms" },
      { key: "bathrooms", ar: "عدد الحمامات", en: "Bathrooms", type: "int", required: true, min: 0, max: 20, filter: "select", unitAr: "حمام", unitEn: "baths" },
      {
        key: "finishing",
        ar: "التشطيب",
        en: "Finishing",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("unfinished", "بدون تشطيب / طوب", "Unfinished"),
          opt("semi", "نصف تشطيب", "Semi-finished"),
          opt("finished", "تشطيب كامل", "Finished"),
          opt("super-lux", "سوبر لوكس / ألترا لوكس", "Super / ultra lux"),
          opt("furnished", "مفروش بالكامل", "Fully furnished"),
        ],
      },
      {
        key: "ownership",
        ar: "حالة الملكية / العقد",
        en: "Ownership / contract status",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("registered-contract", "عقد مسجل بالشهر العقاري", "Registered title deed"),
          opt("preliminary-contract", "عقد ابتدائي / حكم صحة توقيع", "Preliminary / signature-validity contract"),
          opt("assignment", "تنازل من الشركة المطورة", "Developer assignment"),
          opt("power-of-attorney", "توكيل رسمي", "Official power of attorney"),
          opt("shared-deed", "حصة على الشيوع", "Shared deed"),
          opt("other", "أخرى (توضح في الوصف)", "Other (explain in description)"),
        ],
      },
      { key: "floor", ar: "الدور", en: "Floor", type: "int", required: false, min: -2, max: 100, unitAr: "", unitEn: "" },
    ],
    pricePeriods: [
      opt("total", "سعر البيع الإجمالي", "Total sale price"),
      opt("monthly", "شهريًا", "Per month"),
      opt("yearly", "سنويًا", "Per year"),
      opt("daily", "يوميًا (مصيف / مفروش)", "Per day (vacation / furnished)"),
    ],
    allowNationwideLocation: false,
  },
  {
    slug: "tech",
    name: "E-VORA Tech",
    nameEn: "E-VORA Tech",
    shortAr: "إلكترونيات",
    shortEn: "Tech",
    eyebrow: "موبايلات وإلكترونيات",
    eyebrowEn: "Phones & electronics",
    title: "أجهزة جديدة ومستعملة بثقة أوضح",
    titleEn: "New and used devices with clearer details",
    description: "اعرض الموبايلات واللابتوبات والشاشات والإكسسوارات مع حالة الجهاز وصوره ومواصفاته والضمان إن وجد.",
    descriptionEn: "List phones, laptops, screens and accessories with real photos, condition, specs and warranty status.",
    accent: "#2874d0",
    image: "/marketplaces/tech.svg",
    tags: ["موبايلات", "لابتوبات", "شاشات", "إكسسوارات"],
    tagsEn: ["Phones", "Laptops", "Monitors & TVs", "Accessories"],
    sellerPitch: "لمتاجر الإلكترونيات ومحلات الصيانة والبائعين الأفراد.",
    sellerPitchEn: "For electronics stores, repair shops and individual sellers.",
    listingTypes: ["موبايلات", "كمبيوتر", "أجهزة منزلية", "إكسسوارات"],
    howItWorks: ["أنشئ ملف البائع", "صوّر المنتج واكتب حالته ومواصفاته", "تابع استفسارات وطلبات العملاء"],
    howItWorksEn: ["Create your seller profile", "Photograph the device and state its condition", "Follow up on buyer inquiries"],
    categories: [
      opt("phones-tablets", "موبايلات وتابلت", "Phones & tablets"),
      opt("computers", "لابتوب وكمبيوتر", "Laptops & desktops"),
      opt("screens-audio", "شاشات وصوتيات", "TVs & audio"),
      opt("accessories-parts", "إكسسوارات وقطع", "Accessories & parts"),
    ],
    attributes: [
      {
        key: "deviceType",
        ar: "نوع الجهاز",
        en: "Device type",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("phone", "موبايل", "Phone"),
          opt("tablet", "تابلت / آيباد", "Tablet / iPad"),
          opt("laptop", "لابتوب", "Laptop"),
          opt("desktop", "كمبيوتر مكتبي", "Desktop PC"),
          opt("tv", "شاشة / تلفزيون", "Monitor / TV"),
          opt("smartwatch", "ساعة ذكية / سماعات", "Smartwatch / audio"),
          opt("gaming-console", "جهاز ألعاب", "Gaming console"),
          opt("accessory", "إكسسوار / قطعة", "Accessory / part"),
        ],
      },
      { key: "brand", ar: "العلامة التجارية", en: "Brand", type: "text", required: true, maxLength: 48, filter: "text" },
      { key: "model", ar: "الموديل", en: "Model", type: "text", required: true, maxLength: 80, filter: "text" },
      {
        key: "condition",
        ar: "حالة الجهاز",
        en: "Condition",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("new", "جديد بالكرتونة", "Brand new sealed"),
          opt("open-box", "مفتوح / زيرو استعمال", "Open box / zero use"),
          opt("used", "مستعمل بحالة جيدة", "Used — working"),
          opt("for-parts", "لقطع الغيار / عطلان", "For parts / faulty"),
        ],
      },
      {
        key: "warranty",
        ar: "الضمان",
        en: "Warranty",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("official", "ضمان توكيل رسمي ساري", "Active official warranty"),
          opt("seller", "ضمان من البائع / المحل", "Seller / shop warranty"),
          opt("none", "بدون ضمان", "No warranty"),
        ],
      },
      { key: "storageGb", ar: "سعة التخزين / الذاكرة", en: "Storage / RAM (GB)", type: "int", required: false, min: 1, max: 16384, unitAr: "جيجا", unitEn: "GB" },
    ],
    pricePeriods: TOTAL_ONLY,
    allowNationwideLocation: false,
  },
  {
    slug: "furniture",
    name: "E-VORA Furniture",
    nameEn: "E-VORA Furniture",
    shortAr: "أثاث",
    shortEn: "Furniture",
    eyebrow: "أثاث وبيت",
    eyebrowEn: "Furniture & home",
    title: "أثاث يلاقي بيت جديد",
    titleEn: "Furniture that finds a new home",
    description: "سوق للأثاث الجديد والمستعمل والأجهزة المنزلية والديكور، مع صور حقيقية وتفاصيل الحالة والمقاسات.",
    descriptionEn: "New and used furniture, home appliances and decor with real photos, condition, dimensions and delivery options.",
    accent: "#b77932",
    image: "/marketplaces/furniture.svg",
    tags: ["غرف نوم", "انتريهات", "مطابخ", "أجهزة منزلية"],
    tagsEn: ["Bedrooms", "Living rooms", "Kitchens", "Home appliances"],
    sellerPitch: "لمعارض الأثاث وتجار المستعمل والأفراد.",
    sellerPitchEn: "For furniture showrooms, second-hand dealers and individuals.",
    listingTypes: ["أثاث جديد", "أثاث مستعمل", "أجهزة منزلية", "ديكور"],
    howItWorks: ["أضف صورًا أصلية للقطعة", "اكتب المقاسات والحالة والسعر", "حدّد المحافظة وطريقة الاستلام"],
    howItWorksEn: ["Upload original photos", "Enter dimensions, condition and price", "Set governorate and delivery option"],
    categories: [
      opt("rooms", "غرف كاملة", "Full room sets"),
      opt("living-seating", "انتريه وركنة وصالون", "Sofas & living seating"),
      opt("tables-storage", "سفرة ومطابخ ووحدات", "Dining, kitchens & storage"),
      opt("appliances", "أجهزة منزلية", "Home appliances"),
      opt("decor-outdoor", "ديكور ومفروشات وحدائق", "Decor, textiles & outdoor"),
    ],
    attributes: [
      {
        key: "itemType",
        ar: "نوع القطعة",
        en: "Item type",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("bedroom", "غرفة نوم / مرتبة / دولاب", "Bedroom / mattress / wardrobe"),
          opt("sofa", "انتريه / صالون / ركنة", "Sofa / sectional / salon"),
          opt("kitchen", "مطبخ / وحدة تخزين", "Kitchen / storage unit"),
          opt("dining", "سفرة / طاولة وكراسي", "Dining table & chairs"),
          opt("office", "أثاث مكتبي", "Office furniture"),
          opt("fridge", "ثلاجة / ديب فريزر", "Fridge / freezer"),
          opt("washer", "غسالة / بوتاجاز", "Washer / cooker"),
          opt("ac-heater", "تكييف / سخان", "AC / water heater"),
          opt("decor", "ديكور / سجاد / إضاءة", "Decor / rugs / lighting"),
        ],
      },
      { key: "condition", ar: "الحالة", en: "Condition", type: "select", required: true, filter: "select", options: CONDITION_NEW_USED },
      {
        key: "material",
        ar: "الخامة الأساسية",
        en: "Primary material",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("solid-wood", "خشب زان / موسكي طبيعي", "Solid natural wood"),
          opt("mdf-wood", "MDF / خشب صناعي", "MDF / engineered wood"),
          opt("metal", "معدن / استانلس", "Metal / stainless steel"),
          opt("fabric-leather", "قماش / جلد", "Fabric / leather"),
          opt("appliance-electric", "جهاز كهربائي", "Electric appliance"),
          opt("mixed", "خامات متعددة", "Mixed materials"),
        ],
      },
      { key: "widthCm", ar: "العرض", en: "Width", type: "int", required: false, min: 1, max: 2000, unitAr: "سم", unitEn: "cm" },
      { key: "depthCm", ar: "العمق", en: "Depth", type: "int", required: false, min: 1, max: 2000, unitAr: "سم", unitEn: "cm" },
      { key: "heightCm", ar: "الارتفاع", en: "Height", type: "int", required: false, min: 1, max: 2000, unitAr: "سم", unitEn: "cm" },
      {
        key: "deliveryAvailable",
        ar: "إمكانية التوصيل",
        en: "Delivery option",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("pickup", "استلام من موقع البائع فقط", "Buyer pickup only"),
          opt("seller-delivery", "التوصيل متاح من البائع", "Seller delivery available"),
          opt("both", "استلام أو توصيل بالاتفاق", "Pickup or delivery by agreement"),
        ],
      },
    ],
    pricePeriods: TOTAL_OR_UNIT,
    allowNationwideLocation: false,
  },
  {
    slug: "vehicles",
    name: "E-VORA Motors",
    nameEn: "E-VORA Motors",
    shortAr: "سيارات",
    shortEn: "Motors",
    eyebrow: "سيارات ومركبات",
    eyebrowEn: "Cars & vehicles",
    title: "اعرض مركبتك بتفاصيلها",
    titleEn: "List your vehicle with full details",
    description: "إعلانات سيارات وموتوسيكلات ومركبات تجارية مع بيانات الموديل والسنة والحالة والعداد والصور.",
    descriptionEn: "Cars, motorcycles and commercial vehicles with model year, condition, mileage, specs and real photos.",
    accent: "#d35b42",
    image: "/marketplaces/vehicles.svg",
    tags: ["سيارات", "موتوسيكلات", "قطع غيار", "مركبات تجارية"],
    tagsEn: ["Cars", "Motorcycles", "Spare parts", "Commercial vehicles"],
    sellerPitch: "لمعارض السيارات والموزعين والملاك.",
    sellerPitchEn: "For dealerships, distributors and private owners.",
    listingTypes: ["سيارات", "موتوسيكلات", "قطع غيار", "تجاري"],
    howItWorks: ["أدخل بيانات المركبة بدقة", "ارفع صورًا حديثة وواضحة", "استقبل استفسارات المشترين"],
    howItWorksEn: ["Enter accurate vehicle data", "Upload recent clear photos", "Receive buyer inquiries"],
    categories: [
      opt("cars", "سيارات ملاكي", "Passenger cars"),
      opt("motorcycles", "موتوسيكلات وسكوتر", "Motorcycles & scooters"),
      opt("commercial", "نقل وميكروباص وتجاري", "Commercial & transport"),
      opt("spare-parts", "قطع غيار وإطارات", "Spare parts & tires"),
    ],
    attributes: [
      {
        key: "vehicleType",
        ar: "نوع المركبة",
        en: "Vehicle type",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("car", "سيارة ملاكي", "Passenger car"),
          opt("suv", "SUV / كروس أوفر", "SUV / crossover"),
          opt("motorcycle", "موتوسيكل / سكوتر", "Motorcycle / scooter"),
          opt("commercial", "نقل / ميكروباص / تجاري", "Truck / van / commercial"),
          opt("spare-part", "قطعة غيار / إطارات / بطارية", "Spare part / tires / battery"),
        ],
      },
      { key: "make", ar: "الماركة", en: "Make", type: "text", required: true, maxLength: 48, filter: "text" },
      { key: "model", ar: "الموديل / الفئة", en: "Model / trim", type: "text", required: true, maxLength: 80, filter: "text" },
      { key: "year", ar: "سنة الصنع", en: "Model year", type: "int", required: true, min: 1950, max: 2027, filter: "range" },
      { key: "condition", ar: "الحالة", en: "Condition", type: "select", required: true, filter: "select", options: CONDITION_NEW_USED },
      {
        key: "transmission",
        ar: "ناقل الحركة",
        en: "Transmission",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("automatic", "أوتوماتيك", "Automatic"),
          opt("manual", "مانيوال", "Manual"),
          opt("cvt", "CVT / DSG", "CVT / DSG"),
          opt("na", "لا ينطبق (قطع غيار)", "N/A (spare parts)"),
        ],
      },
      {
        key: "fuel",
        ar: "نوع الوقود",
        en: "Fuel type",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("petrol", "بنزين", "Petrol"),
          opt("diesel", "ديزل", "Diesel"),
          opt("natural-gas", "غاز طبيعي / محول", "Natural gas / converted"),
          opt("hybrid", "هايبرد", "Hybrid"),
          opt("electric", "كهرباء", "Electric"),
          opt("na", "لا ينطبق", "N/A"),
        ],
      },
      { key: "mileageKm", ar: "العداد (كم)", en: "Mileage (km)", type: "int", required: true, min: 0, max: 2_000_000, filter: "range", unitAr: "كم", unitEn: "km" },
      { key: "engineCc", ar: "سعة المحرك (CC)", en: "Engine (CC)", type: "int", required: false, min: 50, max: 10000, unitAr: "سي سي", unitEn: "cc" },
      {
        key: "licenseStatus",
        ar: "حالة الرخصة والتسجيل",
        en: "Registration status",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("licensed", "رخصة سارية باسم المالك / توكيل", "Valid license / POA"),
          opt("renewal-needed", "الرخصة تحتاج تجديد", "License needs renewal"),
          opt("customs-new", "جديد / جمارك لم ترخص", "New / customs not yet plated"),
          opt("na", "لا ينطبق (قطع غيار)", "N/A (spare parts)"),
        ],
      },
    ],
    pricePeriods: TOTAL_ONLY,
    allowNationwideLocation: false,
  },
  {
    slug: "services",
    name: "E-VORA Services",
    nameEn: "E-VORA Services",
    shortAr: "خدمات",
    shortEn: "Services",
    eyebrow: "خدمات ومهنيون",
    eyebrowEn: "Services & trades",
    title: "الخدمة المناسبة أقرب لك",
    titleEn: "The right professional, closer to you",
    description:
      "مساحة لمقدمي خدمات الصيانة والنقل والتنظيف والتعليم والتصميم وغيرها، مع نطاق التغطية وطريقة التواصل.",
    descriptionEn:
      "Maintenance, moving, cleaning, tutoring, design and trade services with coverage area, price range and availability.",
    accent: "#c04d91",
    image: "/marketplaces/services.svg",
    tags: ["صيانة", "نقل", "تنظيف", "تعليم", "تصميم"],
    tagsEn: ["Maintenance", "Moving", "Cleaning", "Tutoring", "Design"],
    sellerPitch: "لأصحاب الأعمال الحرة ومقدمي الخدمات والشركات الصغيرة.",
    sellerPitchEn: "For freelancers, tradespeople and small service businesses.",
    listingTypes: ["صيانة منزلية", "نقل وشحن", "تعليم وتدريب", "خدمات رقمية"],
    howItWorks: ["عرّف بخدمتك ومناطق تغطيتك", "أضف صور أعمالك أو نماذجك", "استقبل طلبات واستفسارات"],
    howItWorksEn: ["Describe your service and coverage", "Add photos of past work", "Receive booking requests and inquiries"],
    categories: [
      opt("home-maintenance", "صيانة منزلية وسباكة وكهرباء", "Home maintenance, plumbing & electrical"),
      opt("ac-appliances", "تكييفات وأجهزة", "AC & appliance repair"),
      opt("moving-cleaning", "نقل عفش وتنظيف", "Moving & cleaning"),
      opt("crafts-finishing", "حرف وتشطيبات ونجارة", "Crafts, carpentry & finishing"),
      opt("education-business", "تعليم وتدريب وخدمات أعمال", "Tutoring, training & business services"),
    ],
    attributes: [
      {
        key: "serviceType",
        ar: "نوع الخدمة",
        en: "Service type",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("plumbing", "سباكة", "Plumbing"),
          opt("electrical", "كهرباء", "Electrical"),
          opt("ac-repair", "تكييف وتبريد", "AC & cooling"),
          opt("appliance-repair", "صيانة أجهزة منزلية", "Appliance repair"),
          opt("carpentry", "نجارة وفك وتركيب", "Carpentry & assembly"),
          opt("painting-finishing", "نقاشة وتشطيبات", "Painting & finishing"),
          opt("moving", "نقل عفش / ونش", "Moving / lifting"),
          opt("cleaning", "تنظيف منازل وشركات", "Home & office cleaning"),
          opt("pest-control", "مكافحة حشرات", "Pest control"),
          opt("tutoring", "دروس وتدريب", "Tutoring & training"),
          opt("other", "حرفة / خدمة أخرى", "Other trade / service"),
        ],
      },
      {
        key: "serviceArea",
        ar: "مكان تقديم الخدمة",
        en: "Where service is delivered",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("on-site", "في موقع العميل", "At customer location"),
          opt("workshop", "في ورشة / مقر مقدم الخدمة", "At provider workshop / office"),
          opt("remote", "أونلاين / عن بُعد", "Online / remote"),
          opt("both", "في الموقع أو أونلاين", "On-site or online"),
        ],
      },
      { key: "priceMaxEgp", ar: "نهاية نطاق السعر (اختياري)", en: "Upper price bound (optional)", type: "int", required: false, min: 1, max: 10_000_000, filter: "range", unitAr: "ج.م", unitEn: "EGP" },
      {
        key: "availability",
        ar: "مواعيد التوفر",
        en: "Availability",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("daily", "يوميًا", "Daily"),
          opt("weekdays", "أيام الأسبوع (السبت–الخميس)", "Weekdays (Sat–Thu)"),
          opt("weekends", "الخميس والجمعة والعطلات", "Weekends & holidays"),
          opt("by-appointment", "بموعد مسبق فقط", "By appointment"),
          opt("emergency-24-7", "طوارئ 24 ساعة", "24/7 emergency"),
        ],
      },
      {
        key: "responseTime",
        ar: "سرعة الاستجابة",
        en: "Typical response time",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("same-day", "نفس اليوم", "Same day"),
          opt("within-24h", "خلال 24 ساعة", "Within 24 hours"),
          opt("within-48h", "خلال يومين", "Within 48 hours"),
          opt("scheduled", "حسب الجدول المتفق عليه", "Scheduled"),
        ],
      },
      { key: "experienceYears", ar: "سنوات الخبرة", en: "Years of experience", type: "int", required: false, min: 0, max: 60, unitAr: "سنوات", unitEn: "years" },
    ],
    pricePeriods: [
      opt("total", "سعر الخدمة / يبدأ من", "Service price / starting at"),
      opt("per-visit", "للزيارة / المعاينة", "Per visit / inspection"),
      opt("per-hour", "بالساعة", "Per hour"),
      opt("monthly", "عقد شهري", "Monthly contract"),
    ],
    allowNationwideLocation: true,
  },
  {
    slug: "fashion",
    name: "E-VORA Style",
    nameEn: "E-VORA Style",
    shortAr: "أزياء",
    shortEn: "Style",
    eyebrow: "موضة وملابس",
    eyebrowEn: "Fashion & apparel",
    title: "ستايل يناسب كل يوم",
    titleEn: "Everyday style from Egyptian sellers",
    description: "متاجر ملابس وأحذية وحقائب وإكسسوارات من بائعين في جميع المحافظات، مع المقاسات والخامات وسياسة الاستبدال.",
    descriptionEn: "Clothing, shoes, bags and accessories from sellers across Egypt with sizes, colors, condition and exchange notes.",
    accent: "#d05c78",
    image: "/marketplaces/fashion.svg",
    tags: ["ملابس", "أحذية", "حقائب", "إكسسوارات"],
    tagsEn: ["Clothing", "Shoes", "Bags", "Accessories"],
    sellerPitch: "للماركات المحلية ومحلات الملابس والبائعين المستقلين.",
    sellerPitchEn: "For local brands, clothing shops and independent sellers.",
    listingTypes: ["رجالي", "حريمي", "أطفال", "أحذية وحقائب"],
    howItWorks: ["افتح واجهة متجرك", "أضف صور المنتجات والمقاسات", "تابع الطلبات والتواصل"],
    howItWorksEn: ["Open your storefront", "Add product photos and sizes", "Manage orders and inquiries"],
    categories: [
      opt("women", "حريمي", "Women"),
      opt("men", "رجالي", "Men"),
      opt("kids", "أطفال وبيبي", "Kids & baby"),
      opt("shoes-bags-accessories", "أحذية وحقائب وإكسسوارات", "Shoes, bags & accessories"),
    ],
    attributes: [
      {
        key: "department",
        ar: "القسم",
        en: "Department",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("women", "حريمي", "Women"),
          opt("men", "رجالي", "Men"),
          opt("girls", "بناتي", "Girls"),
          opt("boys", "ولادي", "Boys"),
          opt("baby", "بيبي", "Baby"),
          opt("unisex", "Unisex / للجنسين", "Unisex"),
        ],
      },
      {
        key: "itemType",
        ar: "نوع القطعة",
        en: "Item type",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("clothing", "ملابس", "Clothing"),
          opt("abaya-modest", "عبايات ومحجبات", "Abayas & modest wear"),
          opt("shoes", "أحذية", "Shoes"),
          opt("bags", "حقائب", "Bags"),
          opt("accessories", "إكسسوارات وساعات", "Accessories & watches"),
          opt("sportswear", "ملابس رياضية", "Sportswear"),
        ],
      },
      {
        key: "sizeGroup",
        ar: "مجموعة المقاس",
        en: "Size group",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("xs", "XS", "XS"),
          opt("s", "S", "S"),
          opt("m", "M", "M"),
          opt("l", "L", "L"),
          opt("xl", "XL", "XL"),
          opt("xxl-plus", "XXL وأكبر / مقاسات خاصة", "XXL & plus sizes"),
          opt("numeric", "مقاس رقمي (أحذية / أطفال / بناطيل)", "Numeric size (shoes / kids / trousers)"),
          opt("free-size", "مقاس واحد (Free size)", "One size / free size"),
        ],
      },
      { key: "sizeLabel", ar: "المقاس بالتفصيل", en: "Exact size label", type: "text", required: true, maxLength: 40, filter: "text" },
      {
        key: "color",
        ar: "اللون الأساسي",
        en: "Primary color",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("black", "أسود", "Black"),
          opt("white", "أبيض / أوف وايت", "White / off-white"),
          opt("beige", "بيج / بني / كاميل", "Beige / brown / camel"),
          opt("blue", "أزرق / كحلي / جينز", "Blue / navy / denim"),
          opt("grey", "رمادي", "Grey"),
          opt("green", "أخضر / زيتي", "Green / olive"),
          opt("red", "أحمر / نبيتي / وردي", "Red / burgundy / pink"),
          opt("yellow", "أصفر / برتقالي / ذهبي", "Yellow / orange / gold"),
          opt("purple", "موف / بنفسجي", "Purple / lilac"),
          opt("silver", "فضي", "Silver"),
          opt("multi", "ألوان متعددة", "Multicolor"),
        ],
      },
      {
        key: "condition",
        ar: "الحالة",
        en: "Condition",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("new-with-tags", "جديد بالتيكت", "New with tags"),
          opt("new", "جديد بدون تيكت", "New without tags"),
          opt("used", "مستعمل / استوك شخصي", "Pre-owned"),
        ],
      },
      {
        key: "exchangeAvailable",
        ar: "الاستبدال متاح",
        en: "Exchange offered by seller",
        type: "boolean",
        required: true,
        filter: "boolean",
      },
    ],
    pricePeriods: TOTAL_OR_UNIT,
    allowNationwideLocation: false,
  },
  {
    slug: "digital",
    name: "E-VORA Digital",
    nameEn: "E-VORA Digital",
    shortAr: "رقمي",
    shortEn: "Digital",
    eyebrow: "منتجات رقمية",
    eyebrowEn: "Digital products & services",
    title: "منتجات رقمية وخدمات أونلاين",
    titleEn: "Digital products and online services",
    description:
      "اعرض قوالب التصميم والملفات التعليمية والخدمات الرقمية والبرمجيات المسموح ببيعها مع وصف واضح لما سيستلمه العميل.",
    descriptionEn:
      "Design templates, educational files, digital services and legitimately licensed software with clear deliverables and usage rights.",
    accent: "#398b9d",
    image: "/marketplaces/digital.svg",
    tags: ["قوالب", "ملفات تعليمية", "تصميم", "برمجيات"],
    tagsEn: ["Templates", "Educational files", "Design", "Software"],
    sellerPitch: "للمصممين وصناع المحتوى ومقدمي الخدمات الرقمية.",
    sellerPitchEn: "For designers, creators and digital service providers.",
    listingTypes: ["قوالب وملفات", "تعليم", "تصميم", "خدمات رقمية"],
    howItWorks: ["أنشئ صفحة البائع", "اشرح محتوى المنتج وحقوق استخدامه", "حدّد طريقة التسليم والدعم"],
    howItWorksEn: ["Create your seller page", "Explain deliverables and usage rights", "Set delivery method and support terms"],
    categories: [
      opt("templates-assets", "قوالب وملفات تصميم", "Templates & design assets"),
      opt("education", "كورسات وكتب وملفات تعليمية", "Courses, ebooks & study files"),
      opt("licenses", "تراخيص وبرمجيات أصلية", "Legitimate software & licenses"),
      opt("digital-services", "خدمات تصميم وبرمجة وتسويق", "Design, dev & marketing services"),
    ],
    attributes: [
      {
        key: "productType",
        ar: "نوع المنتج / الخدمة",
        en: "Product / service type",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("template", "قالب تصميم / موقع / عرض", "Design / website / slide template"),
          opt("asset-pack", "حزمة أيقونات / خطوط / صور مرخصة", "Icon / font / licensed asset pack"),
          opt("course", "كورس مسجل / ورشة", "Recorded course / workshop"),
          opt("ebook", "كتاب / ملزمة / ملف تعليمي", "Ebook / study guide"),
          opt("software-license", "ترخيص برنامج أصلي", "Genuine software license"),
          opt("design-service", "خدمة تصميم / مونتاج", "Design / video editing service"),
          opt("dev-service", "خدمة برمجة / مواقع", "Development / website service"),
          opt("marketing-service", "خدمة تسويق / كتابة محتوى", "Marketing / copywriting service"),
        ],
      },
      {
        key: "deliveryFormat",
        ar: "صيغة التسليم",
        en: "Delivery format",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("download-link", "رابط تحميل رقمي", "Digital download link"),
          opt("email-delivery", "إرسال عبر البريد الإلكتروني", "Email delivery"),
          opt("license-key", "مفتاح ترخيص رسمي", "Official license key"),
          opt("remote-session", "جلسة أونلاين / تسليم ملفات بالاتفاق", "Online session / agreed handoff"),
        ],
      },
      {
        key: "licenseType",
        ar: "الترخيص وحقوق الاستخدام",
        en: "License & usage rights",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("personal", "استخدام شخصي فقط", "Personal use only"),
          opt("commercial", "استخدام تجاري لمشروع واحد", "Commercial — single project"),
          opt("extended-commercial", "استخدام تجاري ممتد لعملاء متعددين", "Extended commercial — multiple clients"),
          opt("official-vendor", "ترخيص رسمي من الناشر للمشتري", "Official publisher license to buyer"),
          opt("custom-agreement", "حقوق متفق عليها في عقد الخدمة", "Custom service agreement"),
        ],
      },
      {
        key: "deliveryTime",
        ar: "مدة التسليم",
        en: "Delivery time",
        type: "select",
        required: true,
        filter: "select",
        options: [
          opt("instant", "فوري بعد الاتفاق", "Immediate"),
          opt("under-24h", "خلال 24 ساعة", "Within 24 hours"),
          opt("1-3-days", "من 1 إلى 3 أيام", "1–3 days"),
          opt("scheduled", "حسب نطاق العمل المتفق عليه", "Scheduled by scope"),
        ],
      },
      { key: "sourceFilesIncluded", ar: "تسليم الملفات المفتوحة (Source files)", en: "Source / editable files included", type: "boolean", required: true, filter: "boolean" },
      { key: "revisionsIncluded", ar: "عدد التعديلات المشمولة", en: "Revisions included", type: "int", required: false, min: 0, max: 99 },
    ],
    pricePeriods: [opt("total", "سعر المنتج / الحزمة", "Product / package price"), opt("per-unit", "لكل ترخيص / ساعة", "Per license / hour")],
    allowNationwideLocation: true,
  },
];

const MARKETPLACE_MAP = new Map<MarketplaceSlug, Marketplace>(marketplaces.map((m) => [m.slug, m]));

export function getMarketplace(slug?: string): Marketplace | undefined {
  if (!slug) return undefined;
  return MARKETPLACE_MAP.get(slug as MarketplaceSlug);
}

/* ------------------------------------------------------------------ */
/* Strict per-vertical attribute schemas                               */
/* ------------------------------------------------------------------ */

const cleanAttrText = (max: number) =>
  z
    .string()
    .transform((v) => normalizeSecurityInput(v))
    .pipe(z.string().min(1).max(max).regex(/^[^\u0000-\u001f\u007f]*$/));

function enumFromOptions(options: readonly LocalizedOption[]) {
  const values = options.map((o) => o.value) as [string, ...string[]];
  return z.enum(values);
}

function buildAttributesSchema(fields: readonly AttributeField[]) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of fields) {
    let validator: z.ZodTypeAny;
    if (field.type === "select") {
      validator = enumFromOptions(field.options ?? []);
    } else if (field.type === "int") {
      const upper = field.key === "year" ? currentModelYearMax() : (field.max ?? 1_000_000_000);
      validator = z.number().int().min(field.min ?? 0).max(upper);
    } else if (field.type === "boolean") {
      validator = z.boolean();
    } else {
      validator = cleanAttrText(field.maxLength ?? 80);
    }
    shape[field.key] = field.required ? validator : validator.optional();
  }
  return z.object(shape).strict();
}

export const marketplaceAttributeSchemas = Object.fromEntries(
  marketplaces.map((m) => [
    m.slug,
    buildAttributesSchema(m.attributes) as unknown as z.ZodType<Record<string, unknown>>,
  ]),
) as Record<MarketplaceSlug, z.ZodType<Record<string, unknown>>>;

const SUBCATEGORY_MAP = new Map<MarketplaceSlug, Set<string>>(
  marketplaces.map((m) => [m.slug, new Set(m.categories.map((c) => c.value))]),
);

const PERIOD_MAP = new Map<MarketplaceSlug, Set<string>>(
  marketplaces.map((m) => [m.slug, new Set(m.pricePeriods.map((p) => p.value))]),
);

export function isValidSubcategory(slug: MarketplaceSlug, category: string): boolean {
  return SUBCATEGORY_MAP.get(slug)?.has(category) ?? false;
}

export function isValidPricePeriod(slug: MarketplaceSlug, period: string): boolean {
  return PERIOD_MAP.get(slug)?.has(period) ?? false;
}

export function optionLabel(options: readonly LocalizedOption[], value: unknown, locale: "ar" | "en"): string {
  if (typeof value !== "string") return "";
  return options.find((o) => o.value === value)?.[locale] ?? value;
}

export function subcategoryLabel(slug: MarketplaceSlug, value: string, locale: "ar" | "en"): string {
  const market = getMarketplace(slug);
  return market ? optionLabel(market.categories, value, locale) : value;
}

/** Current year bound for vehicle model year so it cannot drift into the past. */
export function currentModelYearMax(now = new Date()): number {
  return Math.min(2100, now.getUTCFullYear() + 1);
}
