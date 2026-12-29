import { useState, type CSSProperties, type ReactNode } from 'react'
import { Glide } from './Glide'

type SliderProps = {
  label: string
  value: number
  min: number
  max: number
  step?: number
  display: string
  /** Gives small values more of the track, for ranges like a brush's size. */
  curved?: boolean
  onChange: (value: number) => void
  onDone?: () => void
}

export function Slider({ label, value, min, max, step = 1, display, curved, onChange, onDone }: SliderProps) {
  const power = curved ? 2.5 : 1
  const part = ((Math.min(max, value) - min) / (max - min)) ** (1 / power)
  return (
    <label className="slider">
      <span>{label}</span>
      <output>{display}</output>
      <input
        type="range"
        min={curved ? 0 : min}
        max={curved ? 1 : max}
        step={curved ? 0.001 : step}
        value={curved ? part : value}
        aria-valuetext={display}
        style={{ '--fill': `${part * 100}%` } as CSSProperties}
        onChange={(event) => {
          const at = event.target.valueAsNumber
          onChange(curved ? Math.round((min + at ** power * (max - min)) / step) * step : at)
        }}
        onPointerUp={onDone}
        onKeyUp={onDone}
      />
    </label>
  )
}

type ChoiceProps<T> = {
  label: string
  value: T | null
  options: { value: T; label: ReactNode; title?: string }[]
  onChange: (value: T) => void
}

export function Choice<T extends string | number>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.title}
          aria-label={option.title}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
      <Glide />
    </div>
  )
}

type SelectProps<T extends string> = { label: string; value: T; options: Record<T, string>; onChange: (value: T) => void }

export function Select<T extends string>({ label, value, options, onChange }: SelectProps<T>) {
  return (
    <select className="select" aria-label={label} title={label} value={value} onChange={(event) => onChange(event.target.value as T)}>
      {(Object.keys(options) as T[]).map((key) => <option key={key} value={key}>{options[key]}</option>)}
    </select>
  )
}

type NumberFieldProps = { label: string; value: number; min?: number; max: number; onChange: (value: number) => void }

/** A whole number that can be emptied while typing. */
export function NumberField({ label, value, min = 1, max, onChange }: NumberFieldProps) {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="number" inputMode="numeric" min={min} max={max} value={typed ?? value}
        onChange={(event) => {
          setTyped(event.target.value)
          const number = Math.round(event.target.valueAsNumber)
          if (number >= min && number <= max) onChange(number)
        }}
        onBlur={() => setTyped(null)}
      />
    </label>
  )
}
