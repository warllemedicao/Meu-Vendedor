export interface MarketplaceConnection {
  id: string; platform_id: string; status: "connected" | "error" | "disconnected";
  last_sync_at: string | null; last_error_code: string | null; sync_scope: string;
}
export interface MarketplaceConnectionStatus {
  connected: boolean;
  credentialsStored: boolean;
  status: "not_configured" | "connected" | "error" | "disconnected";
  lastSyncAt: string | null;
  lastErrorCode: string | null;
  syncScope: string | null;
}
export interface ShopeeCardContent {
  external_id: string; images: number; additional: boolean; description: boolean; technical: boolean;
  original_price: number | null; promotional_price: number | null;
}
export interface MarketplaceProduct {
  id: string; connection_id: string; platform_id: string; external_id: string; title: string; shop_name: string | null;
  image_url: string | null; product_url: string; price_min: number | null; price_max: number | null;
  commission_rate: number | null; commission_estimate: number | null; sales: number | null;
  content?: ShopeeCardContent; from_catalog?: boolean;
  rating: number | null; discount_percent: number | null; offer_ends_at: string | null; synced_at: string;
}

export interface ShopeeOffer {
  name: string;
  link: string;
  image: string | null;
  rate: number | null;
  start: number | null;
  end: number | null;
}
export interface ShopeePerformanceReport {
  orders: number;
  confirmed: number;
  cancelled: number;
  sales: number | null;
  estimated: number | null;
  validated: number | null;
  daily: Array<{ day: string; confirmed: number; sales: number | null; estimated: number | null }>;
  partial: boolean;
}
