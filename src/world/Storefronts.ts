// The string in places[][4] is tools/venues.py's translated OSM subcategory.
// Do not infer the trade from the name, the district, an adjoining shop or
// our seed. In particular, a bakery is not a café just because both live
// under the map's coffee filter. These are illustrations, not surveyed stock.
const trades = {
  coffee: ['Кафе', 'Магазин кофе'],
  produce: ['Фрукты и овощи'],
  grocery: ['Продукты', 'Супермаркет'],
  clothing: ['Одежда', 'Ателье'],
  shoes: ['Обувь'],
  books: ['Книжный магазин', 'Библиотека'],
  tech: ['Компьютеры', 'Мобильные телефоны', 'Электроника'],
  patisserie: ['Сладости', 'Кондитерская'],
  bakery: ['Пекарня'],
  gelato: ['Мороженое'],
  restaurant: ['Ресторан'],
  counter: ['Быстрое питание', 'Фуд-корт'],
  drinks: ['Паб', 'Бар', 'Винотека', 'Вино и напитки', 'Напитки', 'Пивной сад'],
  salon: ['Салон красоты', 'Парикмахерская'],
  flowers: ['Цветы'],
  pharmacy: ['Аптека'],
  art: ['Галерея', 'Арт-центр', 'Музей', 'Искусство'],
  reception: ['Гостиница', 'Мотель', 'Хостел', 'Банк', 'Офис', 'Компания', 'Обмен валюты'],
  cosmetics: ['Косметика', 'Парфюмерия'],
  neutral: [],
} as const

export type Interior = keyof typeof trades
export const interiors = Object.keys(trades) as Interior[]
const byKind = new Map<string, Interior>()
for (const key of interiors) for (const kind of trades[key]) byKind.set(kind, key)
export function interiorOf(kind: string): Interior {
  return byKind.get(kind) ?? 'neutral'
}
