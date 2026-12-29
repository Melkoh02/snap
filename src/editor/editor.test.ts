import { describe, expect, it } from 'vitest'
import { hexToHsv, hsvToHex, parseHex } from './color'
import { FILTERS, startValues, type FilterId, type Pixels } from './filters'
import { flood } from './flood'
import { boundsOf, boxBetween, placeAt, pointOn, resize, resizeBox, turnedAt } from './geometry'
import { heal } from './heal'
import { easeOut, elastic, settleIn } from './motion'
import { traceOutline } from './outline'

/** One letter per pixel: # is black, . is white and a space is clear. */
function picture(...rows: string[]): Pixels {
  const data = rows.join('').split('').flatMap((p) => (p === '#' ? [0, 0, 0, 255] : p === '.' ? [255, 255, 255, 255] : [9, 9, 9, 0]))
  return { data: new Uint8ClampedArray(data), width: rows[0].length, height: rows.length }
}
const show = (mask: Uint8Array, width: number) => Array.from({ length: mask.length / width }, (_, y) => [...mask.slice(y * width, (y + 1) * width)].map((m) => (m ? 'x' : '-')).join(''))

describe('flood', () => {
  const rooms = picture('..#..', '..#..', '.##..', '...#.')
  it('stays inside the area it starts in', () => expect(show(flood(rooms, 0, 0, 0, true), 5)).toEqual(['xx---', 'xx---', 'x----', 'xxx--']))
  it('finds the same colour everywhere when not connected', () => expect(show(flood(rooms, 0, 0, 0, false), 5)).toEqual(['xx-xx', 'xx-xx', 'x--xx', 'xxx-x']))
  it('takes everything at full tolerance', () => expect(flood(rooms, 0, 0, 1, true).every(Boolean)).toBe(true))
  it('goes around corners in both directions', () => expect(show(flood(picture('...', '.#.', '.#.', '...'), 0, 1, 0, true), 3)).toEqual(['xxx', 'x-x', 'x-x', 'xxx']))
  it('finds nothing from outside the picture', () => expect(flood(rooms, 9, 0, 0, true).some(Boolean)).toBe(false))
})

describe('traceOutline', () => {
  const trace = (...rows: string[]) => traceOutline((x, y) => rows[y][x] === '#', 0, 0, rows[0].length, rows.length)
  it('keeps only the corners of a box', () => expect(trace('###', '###')).toEqual([[0, 0, 3, 0, 3, 2, 0, 2]]))
  it('goes around a hole too', () => expect(trace('###', '# #', '###')).toHaveLength(2))
  it('uses every edge where two pieces touch at a corner', () => {
    const corners = trace('# ', ' #').reduce((sum, loop) => sum + loop.length / 2, 0)
    expect(corners).toBe(8)
  })
})

describe('geometry', () => {
  const box = { x: 10, y: 10, width: 100, height: 50 }
  it('keeps the opposite corner still, also when turned', () => {
    const start = { ...placeAt(box), turn: 0.7 }
    const before = pointOn(start, box, { x: -1, y: -1 })
    const after = pointOn(resize(start, box, { x: 1, y: 1 }, { x: 300, y: 40 }, false), box, { x: -1, y: -1 })
    expect(after.x).toBeCloseTo(before.x)
    expect(after.y).toBeCloseTo(before.y)
  })
  it('keeps the shape when asked', () => {
    const place = resize(placeAt(box), box, { x: 1, y: 1 }, { x: 210, y: 110 }, true)
    expect(place.scaleX).toBeCloseTo(2)
    expect(place.scaleY).toBeCloseTo(2)
  })
  it('never shrinks to nothing', () => expect(resize(placeAt(box), box, { x: 1, y: 0 }, { x: 10, y: 0 }, false).scaleX).toBeCloseTo(0.01))
  it('follows a box through turns and flips of the picture around it', () => {
    const frame = { width: 200, height: 100 }
    expect(turnedAt(box, frame, 'right')).toEqual({ x: 40, y: 10 })
    expect(turnedAt(box, frame, 'left')).toEqual({ x: 10, y: 90 })
    const across = { ...box, ...turnedAt(box, frame, 'across') }
    expect(turnedAt(across, frame, 'across')).toEqual({ x: 10, y: 10 })
  })
  it('swaps sides after a quarter turn', () => expect(boundsOf({ ...placeAt(box), turn: Math.PI / 2 }, box)).toEqual({ x: 35, y: -15, width: 50, height: 100 }))
  it('draws a box in any direction', () => {
    expect(boxBetween({ x: 10, y: 10 }, { x: 4, y: 7 })).toEqual({ x: 4, y: 7, width: 6, height: 3 })
    expect(boxBetween({ x: 10, y: 10 }, { x: 4, y: 7 }, 1)).toEqual({ x: 4, y: 4, width: 6, height: 6 })
  })
  it('pulls one side of a box', () => expect(resizeBox(box, { x: -1, y: 0 }, { x: 0, y: 99 }, 0)).toEqual({ x: 0, y: 10, width: 110, height: 50 }))
})

describe('motion', () => {
  it.each([easeOut, settleIn, elastic])('starts at nothing and ends exactly at its goal', (ease) => {
    expect(ease(0)).toBeCloseTo(0)
    expect(ease(1)).toBe(1)
  })
  it('only passes the goal a little', () => {
    for (let t = 0; t <= 1; t += 0.01) for (const ease of [settleIn, elastic]) expect(ease(t)).toBeLessThan(1.12)
  })
})

describe('colour', () => {
  it('survives the trip to hue and back', () => {
    for (const hex of ['#000000', '#ffffff', '#ff0000', '#12ab9f', '#c04030']) expect(hsvToHex(hexToHsv(hex))).toBe(hex)
  })
  it('reads what people type', () => {
    expect(parseHex(' F0c ')).toBe('#ff00cc')
    expect(parseHex('12ab9f')).toBe('#12ab9f')
    expect(parseHex('12ab9')).toBeNull()
  })
})

describe('heal', () => {
  it('continues a gradient over a mark without leaving a trace', () => {
    const [width, height] = [60, 60]
    const clean = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : 60 + ((i >> 2) % width) * 2))
    const image = { data: clean.slice(), width, height }
    const marks = new Uint8Array(width * height)
    for (let y = 24; y < 34; y++) for (let x = 24; x < 34; x++) {
      marks[y * width + x] = 255
      image.data.set([255, 0, 0, 255], (y * width + x) * 4)
    }
    heal(image, marks)
    expect(Math.max(...image.data.map((v, i) => Math.abs(v - clean[i])))).toBeLessThanOrEqual(3)
  })
  it('leaves a picture that is all marked alone', () => {
    const image = picture('#.')
    heal(image, new Uint8Array([1, 1]))
    expect(image.data).toEqual(picture('#.').data)
  })
})

describe('filters', () => {
  const noisy = () => {
    const image = picture('#..#', '.#  ', '..#.')
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3]) image.data[i] = (i * 37) % 256
    return image
  }
  it.each(['light', 'levels', 'curves', 'tones', 'colour', 'warmth'] as FilterId[])('%s changes nothing at first', (id) => {
    const image = noisy()
    FILTERS[id].run(image, startValues(id), 1)
    noisy().data.forEach((value, i) => expect(Math.abs(image.data[i] - value)).toBeLessThanOrEqual(1))
  })
  it('inverting twice brings the picture back', () => {
    const image = noisy()
    FILTERS.invert.run(image)
    FILTERS.invert.run(image)
    const visible = (p: Pixels) => [...p.data].filter((_, i) => p.data[i - (i % 4) + 3])
    expect(visible(image)).toEqual(visible(noisy()))
  })
  it('blurs evenly, without darkening against clear pixels', () => {
    const image = picture('     ', '  .  ', '     ')
    FILTERS.blur.run(image, { radius: 2 }, 1)
    const middle = (1 * 5 + 2) * 4
    expect(image.data[middle]).toBeGreaterThan(250)
    expect(image.data[middle + 3]).toBeLessThan(200)
    expect(image.data[middle - 4 + 3]).toBe(image.data[middle + 4 + 3])
  })
  it('turns hues the usual way round: red towards yellow', () => {
    const image = { data: new Uint8ClampedArray([200, 40, 40, 255]), width: 1, height: 1 }
    FILTERS.colour.run(image, { hue: 60, saturation: 0, lightness: 0 })
    expect(image.data[1]).toBeGreaterThan(image.data[2] + 50)
  })
  it('auto contrast stretches a dull picture to black and white', () => {
    const image = picture('#.', '.#')
    image.data.forEach((v, i) => i % 4 < 3 && (image.data[i] = v ? 160 : 90))
    FILTERS.auto.run(image)
    expect([image.data[0], image.data[4]]).toEqual([0, 255])
  })
})
