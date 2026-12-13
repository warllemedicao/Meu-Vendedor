// Use only an ID verified by Supabase Auth. Request bodies and user metadata cannot grant review access.
const reviewerId = "428e481c-27a8-48d9-b680-758bd6eb7abf";

export function isShopeeReviewer(userId: string | undefined) {
  return userId === reviewerId;
}

export const reviewRestriction = {
  code: "review_restricted",
  message: "Nesta conta de avaliação, a navegação está disponível e esta operação é limitada.",
};

export interface ReviewConnection {
  review_connection_id: string;
  source_connection_id: string;
  source_user_id: string;
}
