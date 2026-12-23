import type { Kentron } from '../world/Kentron'
import type { Place } from '../world/Venues'

// https://yandex.ru/dev/yandex-apps-launch-maps/doc/ru/concepts/yandexmaps-web
// A plain web search, not a provider ID. Only the displayed public POI supplies
// the query and search center (X east / Z south), never the rider or map cursor.
export function yandexMapsUrl(
  place: Pick<Place, 'x' | 'z' | 'name' | 'address'>,
  frame: Pick<Kentron, 'origin' | 'scale'>,
) {
  const lon = frame.origin[0] + place.x / frame.scale[0]
  const lat = frame.origin[1] - place.z / frame.scale[1]
  const query = [place.name, 'Ереван', place.address].filter(Boolean).join(', ')
  return (
    'https://yandex.ru/maps/?ll=' +
    lon.toFixed(6) +
    ',' +
    lat.toFixed(6) +
    '&z=16&text=' +
    encodeURIComponent(query)
  )
}
