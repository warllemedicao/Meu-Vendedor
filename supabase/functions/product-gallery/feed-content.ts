import { approvedPhoto } from "./gallery.ts";

type RecordValue = Record<string, unknown>;
export type CatalogPhoto = { url: string; source: "affiliate-feed" | "description" };
export type FeedContent = {
  title?: string;
  description?: string;
  originalDescription?: string;
  photos?: CatalogPhoto[];
  attributes?: { id: string; value: string; name?: string }[];
  models?: { id: string; name: string }[];
  categories?: { id?: string; name?: string }[];
  originalPrice?: number;
  promotionalPrice?: number;
  discount?: number;
  rating?: number;
  shopRating?: number;
  shopName?: string;
  condition?: string;
  likes?: number;
};
export type FeedRow = { shop_id: string; item_id: string; operation: string; content: FeedContent };

function parse(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return undefined; }
}

function object(value: unknown): RecordValue | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : undefined;
}

function identifier(value: unknown): string | undefined {
  if (typeof value === "number" && !Number.isSafeInteger(value)) return;
  return (typeof value === "string" || typeof value === "number") && /^\d{1,20}$/.test(String(value)) ? String(value) : undefined;
}

function databaseText(value: string) {
  // PostgreSQL JSONB rejects NULs and isolated UTF-16 surrogate code units.
  return value.replace(/\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�");
}

function text(value: unknown, max = 500): string | undefined {
  return typeof value === "string" && value.trim() ? databaseText(value.trim().slice(0, max)) : undefined;
}

function decimal(value: unknown, max = 1e12): number | undefined {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+(?:[.,]\d+)?$/.test(value.trim()))) return;
  const number = Number(String(value).replace(",", "."));
  return Number.isFinite(number) && number >= 0 && number <= max ? number : undefined;
}

function identity(values: RecordValue) {
  const item = identifier(values.itemid ?? values.item_id);
  const shop = identifier(values.shopid ?? values.shop_id);
  if (typeof values.product_link !== "string") return shop && item ? { shop_id: shop, item_id: item } : undefined;
  try {
    const url = new URL(values.product_link);
    if (url.protocol !== "https:" || !["shopee.com.br", "www.shopee.com.br"].includes(url.hostname) || url.username || url.password || url.port) return;
    const match = url.pathname.match(/^\/(?:product|opaanlp)\/(\d{1,20})\/(\d{1,20})\/?$/) ??
      url.pathname.match(/-i\.(\d{1,20})\.(\d{1,20})\/?$/);
    if (match && (!item || item === match[2]) && (!shop || shop === match[1])) return { shop_id: match[1], item_id: match[2] };
  } catch { /* Entrada sem identidade inequívoca. */ }
}

function descriptionParts(raw: string | undefined) {
  if (!raw) return { images: [] };
  if (!/^[\[{]/.test(raw.trimStart())) return { description: raw, images: [] };
  const extended = object(object(parse(raw))?.extended_description)?.field_list;
  if (!Array.isArray(extended)) return { images: [] };
  const blocks = extended.map(object);
  return {
    description: blocks.filter(block => block?.field_type === "text").map(block => text(block?.text, 60_000)).filter(Boolean).join("\n\n") || undefined,
    images: blocks.filter(block => block?.field_type === "image").map(block => object(block?.image_info)?.image_url),
  };
}

function attributesFrom(raw: unknown) {
  const parsed = parse(raw);
  const list = Array.isArray(parsed) ? parsed : object(parsed)?.attributes;
  if (!Array.isArray(list)) return;
  const attributes = list.flatMap(entry => {
    const row = object(entry);
    const id = identifier(row?.attr_id);
    const value = text(row?.formatted_value);
    return id && value ? [{ id, value, name: text(row?.attr_name) }] : [];
  });
  return attributes.length ? attributes : undefined;
}

function modelsFrom(values: RecordValue) {
  const ids = text(values.model_ids, 30_000)?.split("|") ?? [];
  const names = text(values.model_names, 30_000)?.split("|") ?? [];
  if (!ids.length || ids.length !== names.length) return;
  const models = ids.map((id, index) => ({ id: identifier(id.trim()), name: text(names[index]) }));
  if (!models.every(model => model.id && model.name)) return;
  return models as NonNullable<FeedContent["models"]>;
}

export function parseFeedRow(value: unknown, mode: "FULL" | "DELTA"): FeedRow | undefined {
  const row = object(value);
  if (typeof row?.columns !== "string" || row.columns.length > 350_000) return;
  const columns = row.columns.replace(/"(itemid|item_id|shopid|shop_id|attr_id|global_catid[123])"\s*:\s*(\d+)(?=\s*[,}])/g, '"$1":"$2"');
  const values = object(parse(columns));
  if (!values) return;
  const ids = identity(values);
  const operation = mode === "FULL" ? "FULL" : row.updateType;
  if (!ids || typeof operation !== "string" || !["FULL", "NEW", "UPDATE", "DELETE"].includes(operation) || (mode === "DELTA" && operation === "FULL")) return;
  if (operation === "DELETE") return { ...ids, operation, content: {} };
  const originalDescription = typeof values.description === "string" && values.description.trim()
    ? databaseText(values.description.slice(0, 300_000)) : undefined;
  const { description, images } = descriptionParts(originalDescription);
  const photos = new Map<string, CatalogPhoto>();
  const add = (value: unknown, source: CatalogPhoto["source"]) => {
    const url = approvedPhoto(value);
    if (url && !photos.has(url)) photos.set(url, { url, source });
  };
  const fields = Object.keys(values).filter(key => /^image_link(?:_\d+)?$/.test(key))
    .sort((a, b) => Number(a.slice(11) || 1) - Number(b.slice(11) || 1));
  for (const key of fields) add(values[key], "affiliate-feed");
  for (const url of images) add(url, "description");
  const categories = [1, 2, 3].flatMap(level => {
    const id = identifier(values[`global_catid${level}`]);
    const name = text(values[`global_category${level}`]);
    return id || name ? [{ id, name }] : [];
  });
  return { ...ids, operation, content: {
    title: text(values.title), originalDescription, description, photos: photos.size ? [...photos.values()] : undefined,
    attributes: attributesFrom(values.global_item_attributes), models: modelsFrom(values),
    categories: categories.length ? categories : undefined,
    originalPrice: decimal(values.price), promotionalPrice: decimal(values.sale_price),
    discount: decimal(values.discount_percentage, 100), rating: decimal(values.item_rating, 5),
    shopRating: decimal(values.shop_rating, 5), shopName: text(values.shop_name),
    condition: text(values.condition), likes: decimal(values.like),
  } };
}

const approvedVoltages = /\b(\d{2,3})\s*V\b/giu;

export function mergeFeedContent(sources: FeedContent[]) {
  const fields: FeedContent = {};
  // A consulta ordena da fonte mais nova à mais antiga.
  for (const source of [...sources].reverse()) Object.assign(fields, source);
  const photos = new Map<string, CatalogPhoto>();
  for (const source of sources) {
    for (const photo of source.photos ?? []) {
      if (!photos.has(photo.url) || photo.source === "affiliate-feed") photos.set(photo.url, photo);
    }
  }
  const commercial = { ...fields };
  delete commercial.originalDescription;
  delete commercial.title;
  delete commercial.photos;
  const variations = fields.models?.map(model => model.name);
  const specifications = fields.attributes?.map(attribute => attribute.name ? `${attribute.name} • ${attribute.value}` : attribute.value);
  const declared = new Set(variations?.flatMap(model => [...model.matchAll(approvedVoltages)].map(match => match[1])));
  const conflictingVoltage = declared.size > 0 && [...(fields.description ?? "").matchAll(approvedVoltages)].some(match => !declared.has(match[1]));
  const hasCompatibleVoltage = (line: string) => !declared.size ||
    [...line.matchAll(approvedVoltages)].every(match => declared.has(match[1]));
  const advertisingSpecifications = specifications?.filter(hasCompatibleVoltage);
  const advertisingDescription = fields.description?.split(/\n+|(?<=[.!?])\s+/)
    .filter(hasCompatibleVoltage)
    .join(" ").slice(0, 1000);
  return { photos: [...photos.values()].sort((a, b) => Number(a.source === "description") - Number(b.source === "description")),
    details: sources.length ? { ...commercial, variations, specifications, conflictingVoltage, advertisingDescription, advertisingSpecifications } : undefined };
}
