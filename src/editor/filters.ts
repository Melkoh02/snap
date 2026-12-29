/** Every adjustment and effect, as plain functions over pixels. */

import { CHANNELS, pointKey, smooth, STOPS, type Channel } from './curve'

export type Pixels = { data: Uint8ClampedArray; width: number; height: number }
export type Values = Record<string, number>
type Param = { key: string; label: string; min: number; max: number; step?: number; value: number; unit?: string }
export type Filter = {
  name: string
  group: 'adjust' | 'effect'
  params: Param[]
  /** Changes the pixels in place. `scale` is below 1 for a smaller preview. */
  run: (image: Pixels, values: Values, scale: number) => void
}

const amount = (key: string, label: string, value = 0): Param => ({ key, label, min: -100, max: 100, value })
const percent = (key: string, label: string, value: number): Param => ({ key, label, min: 0, max: 100, value, unit: '%' })
const pixels = (key: string, label: string, value: number, max: number, min = 1): Param => ({ key, label, min, max, value, unit: ' px' })
const lightness = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b

function eachPixel({ data }: Pixels, change: (rgb: [number, number, number], at: number) => void) {
  const rgb: [number, number, number] = [0, 0, 0]
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    rgb[0] = data[i]
    rgb[1] = data[i + 1]
    rgb[2] = data[i + 2]
    change(rgb, i / 4)
    data[i] = rgb[0]
    data[i + 1] = rgb[1]
    data[i + 2] = rgb[2]
  }
}

/** The same change to each channel, looked up instead of worked out for every pixel. */
function curve({ data }: Pixels, level: (value: number) => number) {
  const table = Uint8ClampedArray.from({ length: 256 }, (_, value) => level(value))
  for (let i = 0; i < data.length; i += 4) {
    data[i] = table[data[i]]
    data[i + 1] = table[data[i + 1]]
    data[i + 2] = table[data[i + 2]]
  }
}

/** Three box blurs, which look the same as a Gaussian one. Colours are weighted by opacity so edges don't darken. */
export function blur({ data, width, height }: Pixels, radius: number) {
  if (radius < 0.3) return
  let from = new Float32Array(data.length)
  let to = new Float32Array(data.length)
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255
    from[i] = data[i] * alpha
    from[i + 1] = data[i + 1] * alpha
    from[i + 2] = data[i + 2] * alpha
    from[i + 3] = data[i + 3]
  }
  const pass = (reach: number, count: number, length: number, next: number, line: number) => {
    const share = 1 / (reach * 2 + 1)
    for (let l = 0; l < count; l++) {
      for (let c = 0; c < 4; c++) {
        const start = l * line + c
        const end = start + (length - 1) * next
        let sum = from[start] * (reach + 1)
        for (let i = 1; i <= reach; i++) sum += from[Math.min(end, start + i * next)]
        for (let i = 0, at = start; i < length; i++, at += next) {
          to[at] = sum * share
          sum += from[Math.min(end, at + (reach + 1) * next)] - from[Math.max(start, at - reach * next)]
        }
      }
    }
    ;[from, to] = [to, from]
  }
  // Box sizes that together have the spread of the radius asked for.
  const ideal = Math.sqrt(4 * (radius / 2) ** 2 + 1)
  const low = Math.max(0, Math.floor((ideal - 1) / 2))
  const wide = Math.round((12 * (radius / 2) ** 2 - 3 * (2 * low + 1) ** 2 - 12 * (2 * low + 1) - 9) / (-4 * (2 * low + 1) - 4))
  for (let i = 0; i < 3; i++) {
    const reach = i < wide ? low : low + 1
    pass(reach, height, width, 4, width * 4)
    pass(reach, width, height, width * 4, 4)
  }
  for (let i = 0; i < data.length; i += 4) {
    const alpha = from[i + 3] / 255
    data[i] = alpha ? from[i] / alpha : 0
    data[i + 1] = alpha ? from[i + 1] / alpha : 0
    data[i + 2] = alpha ? from[i + 2] / alpha : 0
    data[i + 3] = from[i + 3]
  }
}

const copyOf = (image: Pixels): Pixels => ({ ...image, data: image.data.slice() })

/** Put `under` below what is there. */
function drawUnder({ data }: Pixels, under: Uint8ClampedArray) {
  for (let i = 0; i < data.length; i += 4) {
    const top = data[i + 3] / 255
    const below = (under[i + 3] / 255) * (1 - top)
    const alpha = top + below
    if (!alpha) continue
    for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] * top + under[i + c] * below) / alpha
    data[i + 3] = alpha * 255
  }
}

/** Always the same grain for the same pixel, so the preview matches the result. */
function noiseAt(n: number) {
  let x = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d)
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39)
  return ((x ^ (x >>> 15)) >>> 0) / 0xffffffff - 0.5
}

/** Compare each pixel with its neighbours above left and below right. */
function relief(image: Pixels, result: (difference: number[], at: number) => void) {
  const { data, width, height } = copyOf(image)
  const at = (x: number, y: number, c: number) => data[(Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4 + c]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      result([0, 1, 2].map((c) => at(x + 1, y + 1, c) - at(x - 1, y - 1, c)), (y * width + x) * 4)
    }
  }
}

export const FILTERS = {
  light: {
    name: 'Brightness and contrast',
    group: 'adjust',
    params: [amount('brightness', 'Brightness'), amount('contrast', 'Contrast')],
    run: (image, { brightness, contrast }) => {
      const strength = contrast < 0 ? 1 + contrast / 100 : 1 + (contrast / 100) ** 1.5 * 4
      curve(image, (value) => (value - 128) * strength + 128 + brightness * 1.275)
    },
  },
  levels: {
    name: 'Levels',
    group: 'adjust',
    params: [
      { key: 'black', label: 'Black point', min: 0, max: 254, value: 0 },
      { key: 'middle', label: 'Middle', min: 0.2, max: 4, step: 0.05, value: 1 },
      { key: 'white', label: 'White point', min: 1, max: 255, value: 255 },
    ],
    run: (image, { black, middle, white }) =>
      curve(image, (value) => 255 * Math.min(1, Math.max(0, (value - black) / Math.max(1, white - black))) ** (1 / middle)),
  },
  curves: {
    name: 'Curves',
    group: 'adjust',
    params: (Object.keys(CHANNELS) as Channel[]).flatMap((channel) => STOPS.map((stop, i) => ({ key: pointKey(channel, i), label: '', min: 0, max: 255, value: stop }))),
    run: ({ data }, values) => {
      const level = (channel: Channel) => smooth(STOPS.map((_, i) => values[pointKey(channel, i)]))
      const all = level('all')
      const tables = (['red', 'green', 'blue'] as const).map((channel) => {
        const one = level(channel)
        return Uint8ClampedArray.from({ length: 256 }, (_, value) => all(Math.min(255, Math.max(0, one(value)))))
      })
      for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) data[i + c] = tables[c][data[i + c]]
    },
  },
  tones: {
    name: 'Shadows and highlights',
    group: 'adjust',
    params: [amount('shadows', 'Shadows'), amount('highlights', 'Highlights')],
    run: (image, { shadows, highlights }) =>
      eachPixel(image, (rgb) => {
        const light = lightness(...rgb) / 255
        const by = shadows * (1 - light) ** 2 * light * 5 + highlights * light ** 2 * (1 - light) * 5
        for (let c = 0; c < 3; c++) rgb[c] += by * (0.4 + (0.6 * rgb[c]) / 255)
      }),
  },
  colour: {
    name: 'Hue and saturation',
    group: 'adjust',
    params: [{ ...amount('hue', 'Hue'), min: -180, max: 180, unit: '°' }, amount('saturation', 'Saturation'), amount('lightness', 'Lightness')],
    run: (image, { hue, saturation, lightness: light }) => {
      const angle = (-hue * Math.PI) / 180
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const strength = saturation < 0 ? 1 + saturation / 100 : 1 + saturation / 50
      const to = light < 0 ? 0 : 255
      const mix = Math.abs(light) / 100
      eachPixel(image, (rgb) => {
        const [r, g, b] = rgb
        const y = lightness(r, g, b)
        const i = (0.596 * r - 0.274 * g - 0.322 * b) * strength
        const q = (0.211 * r - 0.523 * g + 0.312 * b) * strength
        const i2 = i * cos - q * sin
        const q2 = i * sin + q * cos
        rgb[0] = y + 0.956 * i2 + 0.621 * q2
        rgb[1] = y - 0.272 * i2 - 0.647 * q2
        rgb[2] = y - 1.106 * i2 + 1.703 * q2
        for (let c = 0; c < 3; c++) rgb[c] += (to - rgb[c]) * mix
      })
    },
  },
  warmth: {
    name: 'Warmth and tint',
    group: 'adjust',
    params: [amount('warmth', 'Warmth'), amount('tint', 'Tint')],
    run: (image, { warmth, tint }) =>
      eachPixel(image, (rgb) => {
        const before = lightness(...rgb)
        rgb[0] *= 1 + warmth / 250 + tint / 600
        rgb[1] *= 1 - tint / 300
        rgb[2] *= 1 - warmth / 250 + tint / 600
        const change = before - lightness(...rgb)
        for (let c = 0; c < 3; c++) rgb[c] += change
      }),
  },
  grey: {
    name: 'Black and white',
    group: 'adjust',
    params: [percent('strength', 'Strength', 100), percent('sepia', 'Sepia', 0)],
    run: (image, { strength, sepia }) =>
      eachPixel(image, (rgb) => {
        const y = lightness(...rgb)
        const old = [y * 1.12 + 12, y * 0.96 + 6, y * 0.74]
        for (let c = 0; c < 3; c++) rgb[c] += (y + ((old[c] - y) * sepia) / 100 - rgb[c]) * (strength / 100)
      }),
  },
  posterize: {
    name: 'Posterize',
    group: 'adjust',
    params: [{ key: 'steps', label: 'Shades', min: 2, max: 16, value: 5 }],
    run: (image, { steps }) => curve(image, (value) => (Math.round((value / 255) * (steps - 1)) / (steps - 1)) * 255),
  },
  threshold: {
    name: 'Threshold',
    group: 'adjust',
    params: [{ key: 'level', label: 'Level', min: 1, max: 255, value: 128 }],
    run: (image, { level }) => eachPixel(image, (rgb) => rgb.fill(lightness(...rgb) >= level ? 255 : 0)),
  },
  auto: {
    name: 'Auto contrast',
    group: 'adjust',
    params: [],
    run: (image) => {
      const counts = new Uint32Array(256)
      let total = 0
      eachPixel(image, (rgb) => {
        counts[Math.round(lightness(...rgb))]++
        total++
      })
      // Leave out the few darkest and lightest pixels, which say little about the picture.
      const firstUsed = (from: number, step: number) => {
        let level = from
        let seen = counts[level]
        while (level + step >= 0 && level + step < 256 && seen <= total * 0.005) seen += counts[(level += step)]
        return level
      }
      const black = firstUsed(0, 1)
      const white = firstUsed(255, -1)
      if (white <= black) return
      curve(image, (value) => ((value - black) / (white - black)) * 255)
    },
  },
  invert: { name: 'Invert colours', group: 'adjust', params: [], run: (image) => curve(image, (value) => 255 - value) },

  blur: {
    name: 'Blur',
    group: 'effect',
    params: [pixels('radius', 'Radius', 8, 100)],
    run: (image, { radius }, scale) => blur(image, radius * scale),
  },
  motion: {
    name: 'Motion blur',
    group: 'effect',
    params: [pixels('distance', 'Distance', 30, 200), { key: 'angle', label: 'Angle', min: -90, max: 90, value: 0, unit: '°' }],
    run: (image, { distance, angle }, scale) => {
      const { data: from, width, height } = copyOf(image)
      const steps = Math.max(1, Math.min(48, Math.round(distance * scale)))
      const reach = distance * scale
      const offsets = Array.from({ length: steps }, (_, i) => {
        const along = steps === 1 ? 0 : (i / (steps - 1) - 0.5) * reach
        return [Math.round(Math.cos((angle * Math.PI) / 180) * along), Math.round(-Math.sin((angle * Math.PI) / 180) * along)]
      })
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          let [r, g, b, a] = [0, 0, 0, 0]
          for (const [dx, dy] of offsets) {
            const i = (Math.min(height - 1, Math.max(0, y + dy)) * width + Math.min(width - 1, Math.max(0, x + dx))) * 4
            const alpha = from[i + 3]
            r += from[i] * alpha
            g += from[i + 1] * alpha
            b += from[i + 2] * alpha
            a += alpha
          }
          const to = (y * width + x) * 4
          image.data[to] = a ? r / a : 0
          image.data[to + 1] = a ? g / a : 0
          image.data[to + 2] = a ? b / a : 0
          image.data[to + 3] = a / steps
        }
      }
    },
  },
  sharpen: {
    name: 'Sharpen',
    group: 'effect',
    params: [{ ...percent('strength', 'Strength', 60), max: 200 }, pixels('radius', 'Radius', 2, 20)],
    run: (image, { strength, radius }, scale) => {
      const soft = copyOf(image)
      blur(soft, Math.max(0.6, radius * scale))
      eachPixel(image, (rgb, at) => {
        for (let c = 0; c < 3; c++) rgb[c] += ((rgb[c] - soft.data[at * 4 + c]) * strength) / 100
      })
    },
  },
  glow: {
    name: 'Glow',
    group: 'effect',
    params: [percent('strength', 'Strength', 50), pixels('radius', 'Radius', 20, 100)],
    run: (image, { strength, radius }, scale) => {
      const soft = copyOf(image)
      blur(soft, radius * scale)
      eachPixel(image, (rgb, at) => {
        for (let c = 0; c < 3; c++) rgb[c] = 255 - ((255 - rgb[c]) * (255 - (soft.data[at * 4 + c] * strength) / 100)) / 255
      })
    },
  },
  shadow: {
    name: 'Drop shadow',
    group: 'effect',
    params: [pixels('distance', 'Distance', 12, 100, 0), pixels('radius', 'Softness', 12, 100, 0), percent('strength', 'Strength', 60)],
    run: (image, { distance, radius, strength }, scale) => {
      const { data, width, height } = image
      const by = Math.round(distance * scale)
      const shade: Pixels = { data: new Uint8ClampedArray(data.length), width, height }
      for (let y = by; y < height; y++) {
        for (let x = by; x < width; x++) shade.data[(y * width + x) * 4 + 3] = (data[((y - by) * width + x - by) * 4 + 3] * strength) / 100
      }
      blur(shade, radius * scale)
      drawUnder(image, shade.data)
    },
  },
  outline: {
    name: 'Outline',
    group: 'effect',
    params: [pixels('radius', 'Thickness', 6, 50), percent('light', 'Lightness', 100)],
    run: (image, { radius, light }, scale) => {
      const reach = Math.max(1, radius * scale)
      const edge = copyOf(image)
      blur(edge, reach)
      for (let i = 0; i < edge.data.length; i += 4) {
        edge.data[i] = edge.data[i + 1] = edge.data[i + 2] = light * 2.55
        edge.data[i + 3] = Math.min(255, edge.data[i + 3] * 12)
      }
      drawUnder(image, edge.data)
    },
  },
  vignette: {
    name: 'Vignette',
    group: 'effect',
    params: [amount('strength', 'Strength', 50), percent('size', 'Size', 50)],
    run: (image, { strength, size }) => {
      const { width, height } = image
      eachPixel(image, (rgb, at) => {
        const x = ((at % width) / width) * 2 - 1
        const y = (Math.floor(at / width) / height) * 2 - 1
        const start = size / 100
        const edge = Math.min(1, Math.max(0, (Math.hypot(x, y) - start) / (1.415 - start)))
        const by = (strength / 100) * edge * edge * (3 - 2 * edge)
        for (let c = 0; c < 3; c++) rgb[c] = by > 0 ? rgb[c] * (1 - by) : rgb[c] - (255 - rgb[c]) * by
      })
    },
  },
  grain: {
    name: 'Grain',
    group: 'effect',
    params: [percent('strength', 'Strength', 25), percent('color', 'Colour', 0)],
    run: (image, { strength, color }) =>
      eachPixel(image, (rgb, at) => {
        const plain = noiseAt(at + 1)
        for (let c = 0; c < 3; c++) rgb[c] += (plain + ((noiseAt(at * 3 + c + 7) - plain) * color) / 100) * strength * 2.55
      }),
  },
  pixelate: {
    name: 'Pixelate',
    group: 'effect',
    params: [pixels('size', 'Block size', 12, 100, 2)],
    run: ({ data, width, height }, { size }, scale) => {
      const block = Math.max(1, Math.round(size * scale))
      for (let top = 0; top < height; top += block) {
        for (let left = 0; left < width; left += block) {
          const bottom = Math.min(height, top + block)
          const right = Math.min(width, left + block)
          let [r, g, b, a] = [0, 0, 0, 0]
          for (let y = top; y < bottom; y++) {
            for (let x = left; x < right; x++) {
              const i = (y * width + x) * 4
              r += data[i] * data[i + 3]
              g += data[i + 1] * data[i + 3]
              b += data[i + 2] * data[i + 3]
              a += data[i + 3]
            }
          }
          const count = (bottom - top) * (right - left)
          for (let y = top; y < bottom; y++) {
            for (let x = left; x < right; x++) {
              const i = (y * width + x) * 4
              data[i] = a ? r / a : 0
              data[i + 1] = a ? g / a : 0
              data[i + 2] = a ? b / a : 0
              data[i + 3] = a / count
            }
          }
        }
      }
    },
  },
  emboss: {
    name: 'Emboss',
    group: 'effect',
    params: [percent('strength', 'Strength', 60)],
    run: (image, { strength }) =>
      relief(image, ([r, g, b], at) => {
        const level = 128 + (lightness(r, g, b) * strength) / 50
        image.data[at] = image.data[at + 1] = image.data[at + 2] = level
      }),
  },
  edges: {
    name: 'Find edges',
    group: 'effect',
    params: [percent('strength', 'Strength', 60)],
    run: (image, { strength }) =>
      relief(image, (difference, at) => {
        for (let c = 0; c < 3; c++) image.data[at + c] = 255 - (Math.abs(difference[c]) * strength) / 20
      }),
  },
} satisfies Record<string, Filter>

export type FilterId = keyof typeof FILTERS
export const filterOf = (id: FilterId): Filter => FILTERS[id]
export const startValues = (id: FilterId): Values => Object.fromEntries(filterOf(id).params.map((p) => [p.key, p.value]))
