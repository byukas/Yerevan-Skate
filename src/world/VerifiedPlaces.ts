import type { Snapshot } from './Venues'

// First-party address supplements, not OSM edits. Reviewed 2026-12-14.
// The links are static; only an explicit click leaves the game. No automated
// "open / closed" status, website text, external map data or geocoding.
export const officialReview = '14.12.2026'
type Update = {
  expected: [number, number, string, string, string]
  street: string
  local: string
  number: string
  url: string
  extra: string
  name?: string
  sign?: string
}
const updates: Readonly<Record<string, Update>> = {
  n1957113285: {
    expected: [190.3, -491.3, 'art', 'Музей', 'Երվանդ Քոչար թանգարան'],
    street: 'проспект Месропа Маштоца',
    local: 'Մեսրոպ Մաշտոցի պողոտա',
    number: '39/12',
    url: 'https://www.kochar.am/en',
    extra: 'Mashtots Avenue',
    name: 'Музей Ерванда Кочара',
  },
  n10797057898: {
    expected: [-353.7, -292.9, 'coffee', 'Кафе', 'Letters and Numbers'],
    street: 'улица Туманяна',
    local: 'Թումանյան փողոց',
    number: '35Г',
    url: 'https://lancoworking.am/street-kitchen?lang=en',
    extra: 'Tumanyan 35G',
    name: 'LAN · Letters and Numbers',
    sign: 'LAN',
  },
  n628209322: {
    expected: [332.8, -14, 'art', 'Театр', 'Թումանյանի անվան տիկնիկային թատրոն'],
    street: 'проспект Саят-Нова',
    local: 'Սայաթ-Նովայի պողոտա',
    number: '4',
    url: 'https://armpuppet.am/en/contact',
    extra: 'Sayat-Nova',
  },
  n6544241286: {
    expected: [39.9, 245.9, 'coffee', 'Кафе', 'Սորրիզո'],
    street: 'Северный проспект',
    local: 'Հյուսիսային պողոտա',
    number: '10/5',
    url: 'https://www.sorriso.am/about',
    extra: 'Northern Avenue',
    name: 'Sorriso Café',
  },
  n12134277270: {
    expected: [-187.6, 472.8, 'stay', 'Гостиница', 'Ռամադա'],
    street: 'улица Павстоса Бузанда',
    local: 'Փավստոս Բուզանդի փողոց',
    number: '15',
    url: 'https://www.wyndhamhotels.com/ramada/yerevan-armenia/ramada-by-wyndham-hotel-and-suites-yerevan',
    extra: 'Pavstos Buzand',
    name: 'Ramada Hotel & Suites by Wyndham Yerevan',
  },
  r2983284: {
    expected: [53.1, 580, 'art', 'Музей', 'Ազգային պատկերասրահ'],
    street: 'улица Арама',
    local: 'Արամի փողոց',
    number: '1',
    url: 'https://www.gallery.am/hy/',
    extra: 'Aram Street National Gallery of Armenia',
    name: 'Национальная галерея Армении',
    sign: 'Հայաստանի ազգային պատկերասրահ',
  },
  n1437249373: {
    expected: [46.8, 566.9, 'art', 'Музей', 'Գրականության և արվեստի թանգարան'],
    street: 'улица Арама',
    local: 'Արամի փողոց',
    number: '1',
    url: 'https://www.gatmuseum.am/ru/visit',
    extra: 'Arami Street',
  },
  n4430774289: {
    expected: [-99, 873.7, 'stay', 'Гостиница', 'Երևան Փլեյս'],
    street: 'улица Вазгена Саргсяна',
    local: 'Վազգեն Սարգսյանի փողոց',
    number: '26/1',
    url: 'https://yerevanplace.com/contacts/',
    extra: 'Vazgen Sargsyan',
    name: 'Yerevan Place',
  },
  n9634089054: {
    expected: [-424.4, 247.4, 'shop', 'Электроника', 'Bork'],
    street: 'проспект Месропа Маштоца',
    local: 'Մեսրոպ Մաշտոցի պողոտա',
    number: '20/1',
    url: 'https://www.bork.am/support/pickup/',
    extra: 'Mashtots Avenue',
    name: 'BORK',
    sign: 'BORK',
  },
  n11382149740: {
    expected: [296.4, 955.1, 'art', 'Музей', 'Նորարար Փորձառական Արվեստի Կենտրոն'],
    street: 'улица Павстоса Бузанда',
    local: 'Փավստոս Բուզանդի փողոց',
    number: '1/3',
    url: 'https://accea.info/',
    extra: 'Pavstos Buzand NPAK ACCEA',
  },
  w1289266159: {
    expected: [406.1, -1481.4, 'stay', 'Гостиница', 'Radisson Blu'],
    street: 'проспект Азатутян',
    local: 'Ազատության պողոտա',
    number: '2/2',
    url: 'https://www.radissonhotels.com/en-us/hotels/radisson-blu-yerevan',
    extra: 'Azatutyan Avenue',
    name: 'Radisson Blu Hotel, Yerevan',
  },
  r15586629: {
    expected: [-2168, -166.4, 'art', 'Музей', 'Ցեղասպանության թանգարան'],
    street: 'шоссе Цицернакаберд',
    local: 'Ծիծեռնակաբերդի խճուղի',
    number: '8/8',
    url: 'https://www.genocide-museum.am/eng/contacts.php',
    extra: 'Tsitsernakaberd Highway',
  },
}

// Match the original coordinate, category and local name as well as the
// pinned snapshot. Never transfer a correction to a nearby branch or to a
// changed occupant. If OSM supplies an address on refresh, trust the new data.
export function officialFor(data: Snapshot, row: Snapshot['places'][number]): Update | undefined {
  if (data.timestamp !== '2026-12-11T21:21:20Z' || !Object.hasOwn(updates, row[0])) return
  const update = updates[row[0]]
  if (row[11] !== 'none' || row[10] || row[12] || data.streets[row[9]]?.some(Boolean)) return
  if (update.expected.every((v, i) => row[i + 1] === v)) return update
}
