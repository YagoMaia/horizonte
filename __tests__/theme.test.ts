import { contrastRatio, getThemeColors, PRIMARY_COLORS } from '@/constants/theme'

describe.each(['light', 'dark'] as const)('Theme %s', scheme => {
  test.each(PRIMARY_COLORS)('$label has legible text and actions', ({ value }) => {
    const colors = getThemeColors(scheme, value)
    for (const [foreground, background] of [
      ['foreground', 'background'], ['mutedForeground', 'card'], ['primaryText', 'card'],
      ['primaryText', 'primarySoft'], ['primaryForeground', 'primary'], ['heroMuted', 'hero'],
      ['heroForeground', 'hero'], ['heroAccent', 'hero'], ['heroSuccess', 'hero'], ['destructiveForeground', 'destructive'],
      ['info', 'infoLight'], ['categoryInvestment', 'card'], ['categoryFixed', 'card'],
      ['categoryVariable', 'card'], ['categoryOther', 'card'], ['chartBalance', 'card'],
    ] as const) expect(contrastRatio(colors[foreground], colors[background])).toBeGreaterThanOrEqual(4.5)
  })
  test('invalid persisted colors have a safe fallback', () => {
    expect(getThemeColors(scheme, 'invalid').primary).toBe('#E64A19')
  })
})

test('light and dark hero surfaces have clear visual distinction', () => {
  const light = getThemeColors('light', '#E64A19')
  const dark = getThemeColors('dark', '#E64A19')
  expect(contrastRatio(light.hero, dark.hero)).toBeGreaterThanOrEqual(8)
})
