import {
  Bandage, Brush, Crop, Droplet, Eraser, Hand, Highlighter, Lasso, Move, PaintBucket, Pipette, Shapes, SquareDashed, Stamp, Type, WandSparkles,
} from 'lucide-react'
import type { ComponentType } from 'react'
import type { Tool } from '../editor/store'
import { GradientIcon } from './GradientIcon'

export const TOOLS: ({ id: Tool; name: string; key: string; Icon: ComponentType } | null)[] = [
  { id: 'move', name: 'Move', key: 'V', Icon: Move },
  { id: 'select', name: 'Select', key: 'M', Icon: SquareDashed },
  { id: 'lasso', name: 'Lasso', key: 'L', Icon: Lasso },
  { id: 'mark', name: 'Select brush', key: 'Q', Icon: Highlighter },
  { id: 'wand', name: 'Wand', key: 'W', Icon: WandSparkles },
  { id: 'crop', name: 'Crop', key: 'C', Icon: Crop },
  null,
  { id: 'brush', name: 'Brush', key: 'B', Icon: Brush },
  { id: 'eraser', name: 'Eraser', key: 'E', Icon: Eraser },
  { id: 'fill', name: 'Fill', key: 'G', Icon: PaintBucket },
  { id: 'gradient', name: 'Gradient', key: 'D', Icon: GradientIcon },
  { id: 'clone', name: 'Clone', key: 'S', Icon: Stamp },
  { id: 'heal', name: 'Heal', key: 'J', Icon: Bandage },
  { id: 'retouch', name: 'Retouch', key: 'R', Icon: Droplet },
  null,
  { id: 'shape', name: 'Shapes', key: 'U', Icon: Shapes },
  { id: 'text', name: 'Text', key: 'T', Icon: Type },
  { id: 'picker', name: 'Colour picker', key: 'I', Icon: Pipette },
  { id: 'hand', name: 'Pan', key: 'H', Icon: Hand },
]
