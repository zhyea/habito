import type { MessageKey } from '../i18n/messages'

export interface BackgroundPreset {
  id: string
  /** 预设名走 i18n 字典，随界面语言切换 */
  nameKey: MessageKey
  css: string
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { id: 'aurora', nameKey: 'bg.preset.aurora', css: 'linear-gradient(140deg, #a9c2ff 0%, #d9c7ff 52%, #f8c8e4 100%)' },
  { id: 'ocean', nameKey: 'bg.preset.ocean', css: 'linear-gradient(140deg, #a1c4fd 0%, #c9e7fb 100%)' },
  { id: 'forest', nameKey: 'bg.preset.forest', css: 'linear-gradient(140deg, #d4fc79 0%, #96e6a1 100%)' },
  { id: 'dune', nameKey: 'bg.preset.dune', css: 'linear-gradient(140deg, #f7d774 0%, #fca98c 100%)' },
  { id: 'dusk', nameKey: 'bg.preset.dusk', css: 'linear-gradient(140deg, #5b6ef5 0%, #a48bff 55%, #ffb6d5 100%)' },
  { id: 'ember', nameKey: 'bg.preset.ember', css: 'linear-gradient(140deg, #2b1b2c 0%, #5c3b58 55%, #b56b6b 100%)' },
  { id: 'graphite', nameKey: 'bg.preset.graphite', css: 'linear-gradient(140deg, #232526 0%, #414345 100%)' },
  { id: 'porcelain', nameKey: 'bg.preset.porcelain', css: 'linear-gradient(140deg, #f6f4ef 0%, #e6e4de 100%)' },
]

export function presetCss(id: string): string {
  return (BACKGROUND_PRESETS.find(preset => preset.id === id) ?? BACKGROUND_PRESETS[0]).css
}
