import autoprefixer from 'autoprefixer'
import cssnano from 'cssnano'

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
      browserslist: {
        env: 'stylesheets'
      }
    })
  ]
}

/**
 * @import { Config } from 'postcss-load-config'
 */
