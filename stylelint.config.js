import cssRules from 'stylelint-config-gds/css-rules.js'
import scssRules from 'stylelint-config-gds/scss-rules.js'

// stylelint-config-gds cannot be extended under stylelint 18 (extensionless
// requires) and still sets the removed declaration-block-single-line-max-declarations rule
const {
  'declaration-block-single-line-max-declarations': _removed,
  ...gdsCssRules
} = cssRules.rules

/**
 * @type {Config}
 */
export default {
  extends: ['stylelint-config-standard-scss'],
  rules: { ...gdsCssRules, ...scssRules.rules },
  ignoreFiles: ['**/public/**', '**/package/**', '**/vendor/**']
}

/**
 * @import { Config } from 'stylelint'
 */
