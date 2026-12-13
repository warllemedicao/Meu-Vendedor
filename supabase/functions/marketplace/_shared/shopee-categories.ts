// Categorias do shopeeOfferV2 no Explorer BR, com o matchId 102187 comprovado no productOfferV2.
export const shopeeCategories = {
  todos: [],
  moda: [100011, 100017, 100012, 100532, 100009, 100533, 100016, 100633, 100534],
  casa: [100636, 100010],
  construcao: [100636],
  veiculos: [102187, 100640, 100641],
  eletronicos: [100013, 100535, 100644, 100635, 100634],
  beleza: [100630],
  ferramentas: [100636],
  esportes: [100637],
  pets: [100631],
} as const;

export type ShopeeCategory = keyof typeof shopeeCategories;
