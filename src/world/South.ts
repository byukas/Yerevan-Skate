// Drop-ins for free skating, not new quests. Coordinates are metres in the
// very same local projection as the rest of the game. Place the first drop
// before the former boundary so the player can cross it without a loading screen.
export const station = { id: 'r17797379', x: -458.18, z: 3185.97, angle: Math.atan2(1, 0.03425) }
export const south = {
  avenue: { x: -47, z: 1572, a: -Math.PI + 0.065, name: 'Проспект Тиграна Меца' },
  square: {
    x: -372.5,
    z: 3170.8,
    a: Math.atan2(station.x + 372.5, 3170.8 - station.z),
    name: 'Ереванский вокзал',
  },
}
export type SouthDrop = keyof typeof south

// IDs of the southbound Tigran Mets carriageway, not a straight synthetic
// line connecting the two stops. Also used for the ribbon in the map.
export const avenueWays = new Set([
  'w349244308',
  'w482594541',
  'w138007446',
  'w224320938',
  'w1547300896',
  'w571073622',
  'w684986438',
  'w571073624',
  'w119028151',
  'w1347759260',
  'w133360330',
  'w571273624',
  'w133360325',
  'w574560295',
  'w187640272',
  'w537777047',
  'w847899026',
  'w847899025',
  'w574562209',
  'w187645413',
])
export const atStation = (x: number, z: number) => x > -469 && x < -330 && Math.abs(z - 3191) < 46
