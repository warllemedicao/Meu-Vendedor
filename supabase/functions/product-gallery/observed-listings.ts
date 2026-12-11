// These reference images were observed on the named listing in the user's Chrome inspection.
// The CDN files were decoded and checked for distinct content and matching frames on 2026-12-11.
// This snapshot is a fallback for this identity only. It supplies no commercial data.
const london = {
  observedAt: "2026-12-11",
  urls: [
    "https://down-br.img.susercontent.com/file/br-11134207-820l9-mldwetnxecjoa3",
    "https://down-br.img.susercontent.com/file/br-11134207-820mg-mldx3chfjxmse7",
    "https://down-br.img.susercontent.com/file/br-11134207-820md-mldwetnxa4uc5d",
    "https://down-br.img.susercontent.com/file/br-11134207-820mc-mldwetnxbjescb",
  ],
};

export function observedListingPhotos(shopId: string, itemId: string) {
  return shopId === "1386775107" && itemId === "22793504264" ? london : undefined;
}
