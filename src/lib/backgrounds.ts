export interface BackgroundPreset {
  id: string
  name: string
  css: string
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { id: 'aurora', name: '极光', css: 'linear-gradient(140deg, #a9c2ff 0%, #d9c7ff 52%, #f8c8e4 100%)' },
  { id: 'ocean', name: '海雾', css: 'linear-gradient(140deg, #a1c4fd 0%, #c9e7fb 100%)' },
  { id: 'forest', name: '林间', css: 'linear-gradient(140deg, #d4fc79 0%, #96e6a1 100%)' },
  { id: 'dune', name: '沙丘', css: 'linear-gradient(140deg, #f7d774 0%, #fca98c 100%)' },
  { id: 'dusk', name: '暮色', css: 'linear-gradient(140deg, #5b6ef5 0%, #a48bff 55%, #ffb6d5 100%)' },
  { id: 'ember', name: '余烬', css: 'linear-gradient(140deg, #2b1b2c 0%, #5c3b58 55%, #b56b6b 100%)' },
  { id: 'graphite', name: '石墨', css: 'linear-gradient(140deg, #232526 0%, #414345 100%)' },
  { id: 'porcelain', name: '素瓷', css: 'linear-gradient(140deg, #f6f4ef 0%, #e6e4de 100%)' },
]

export function presetCss(id: string): string {
  return (BACKGROUND_PRESETS.find(preset => preset.id === id) ?? BACKGROUND_PRESETS[0]).css
}
