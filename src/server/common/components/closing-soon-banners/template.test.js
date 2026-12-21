import { describe, expect, test } from 'vitest'

import { renderComponent } from '#server/common/test-helpers/component-helpers.js'

describe('closing soon banners component', () => {
  test('renders a warning text for each banner', () => {
    const $banners = renderComponent('closing-soon-banners', {
      banners: [
        { text: 'The 2026 PRN issuing window is closing soon.' },
        { text: 'The 2026 summary log upload window is closing soon.' }
      ]
    })

    const warnings = $banners('[data-testid="closing-soon-banner"]')
    expect(warnings).toHaveLength(2)
    expect(warnings.first().hasClass('govuk-warning-text')).toBe(true)
    expect(warnings.first().text()).toContain(
      'The 2026 PRN issuing window is closing soon.'
    )
  })

  test('renders nothing without banners', () => {
    const $banners = renderComponent('closing-soon-banners', { banners: [] })

    expect($banners('[data-testid="closing-soon-banner"]')).toHaveLength(0)
  })
})
