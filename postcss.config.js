import autoprefixer from 'autoprefixer'
import cssnano from 'cssnano'
import defaultPreset from 'cssnano/presets/default'

/**
 * @type {Config}
 */
export default {
  plugins: [
    // Add vendor prefixes
    autoprefixer({
      env: 'stylesheets'
    }),

    // Apply CSS optimisations
    cssnano({
      preset: defaultPreset,
      browserslist: {
        env: 'stylesheets'
      }
    })
  ]
}

/**
 * @import { Config } from 'postcss-load-config'
 */
