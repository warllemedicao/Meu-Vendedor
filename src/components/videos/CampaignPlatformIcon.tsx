import Image from "next/image";
import type { CampaignGenerator } from "@/lib/campaign-generator-prompts";

// App icons from the platforms' own pages or, for YouTube Create, Google Play.
export function CampaignPlatformIcon({ platform }: { platform: CampaignGenerator | "chatgpt" }) {
  return <Image unoptimized src={`/products/platforms/${platform}.png`} alt="" width={24} height={24} className="shrink-0 rounded-md bg-white object-contain" />;
}
