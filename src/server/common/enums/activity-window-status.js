/**
 * A client treats any status but `open` as closed (ADR 0064).
 */
export const ACTIVITY_WINDOW_STATUS = Object.freeze(
  /** @type {const} */ ({ OPEN: 'open', CLOSED: 'closed' })
)

/** @typedef {(typeof ACTIVITY_WINDOW_STATUS)[keyof typeof ACTIVITY_WINDOW_STATUS]} ActivityWindowStatus */
