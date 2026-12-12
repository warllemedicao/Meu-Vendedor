// IDs e ramos conferidos nos campos global_catid1/2/3 do feed oficial brasileiro.
export const shopeeCategories = {
  todos: [],
  moda: [100011, 100017, 100012, 100532, 100009, 100533, 100016, 100633, 100534],
  casa: [100636, 100010],
  construcao: [101197],
  veiculos: [100640, 100641, 102187],
  eletronicos: [100013, 100535, 100644, 100635, 100634],
  beleza: [100630],
  ferramentas: [101191],
  esportes: [100637],
} as const;

export type ShopeeCategory = keyof typeof shopeeCategories;
