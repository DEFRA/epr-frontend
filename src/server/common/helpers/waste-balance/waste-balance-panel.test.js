import { describe, expect, it } from 'vitest'

import { toYear } from '#server/common/helpers/year.js'

import { toWasteBalancePanel } from './waste-balance-panel.js'

/**
 * @param {string} key
 * @param {object} [params]
 */
const localise = (key, params) =>
  params ? `${key} ${JSON.stringify(params)}` : key

const wasteBalance = {
  amount: 1500,
  availableAmount: 1234.5,
  decemberAvailableAmount: 200,
  nonDecemberAvailableAmount: 1034.5
}

/**
 * @param {Partial<Parameters<typeof toWasteBalancePanel>[0]>} facts
 */
const panelOf = (facts) =>
  toWasteBalancePanel({
    wasteBalance,
    decemberPool: { hasDecemberPool: true, isDeclarationWindowOpen: true },
    issuingWindowClosed: false,
    noteTypePlural: 'PRNs',
    year: toYear(2026),
    localise,
    transferPath: null,
    ...facts
  })

const transferPath =
  '/organisations/500001/registrations/R26ENG0001/accreditations/2026/december-part-tonne-transfer'

const withPartTonne = { ...wasteBalance, decemberPartTonne: 0.25 }

describe('#toWasteBalancePanel', () => {
  it('splits the available balance while December waste can be declared', () => {
    expect(panelOf({})).toStrictEqual({
      kind: 'breakdown',
      title: 'common:wasteBalance.decemberPanel.title',
      rows: [
        {
          label: 'common:wasteBalance.decemberPanel.december',
          amount:
            'common:wasteBalance.decemberPanel.amount {"tonnage":"200.00"}',
          testId: 'december-waste-balance'
        },
        {
          label: 'common:wasteBalance.decemberPanel.nonDecember',
          amount:
            'common:wasteBalance.decemberPanel.amount {"tonnage":"1,034.50"}',
          testId: 'non-december-waste-balance'
        },
        {
          label: 'common:wasteBalance.decemberPanel.total',
          amount:
            'common:wasteBalance.decemberPanel.amount {"tonnage":"1,234.50"}',
          testId: 'total-waste-balance'
        }
      ],
      hint: 'common:wasteBalance.decemberPanel.hint {"noteTypePlural":"PRNs"}'
    })
  })

  it.for([
    {
      description: 'once December waste declarations have closed',
      decemberPool: { hasDecemberPool: true, isDeclarationWindowOpen: false }
    },
    {
      description: 'for an accreditation with no December pool',
      decemberPool: { hasDecemberPool: false, isDeclarationWindowOpen: true }
    }
  ])('shows one available figure $description', ({ decemberPool }) => {
    expect(panelOf({ decemberPool })).toStrictEqual({
      kind: 'available',
      title: 'common:wasteBalance.available.title',
      amount: 'common:wasteBalance.available.amount {"tonnage":"1,234.50"}',
      hint: 'common:wasteBalance.available.hint {"noteTypePlural":"PRNs"}'
    })
  })

  it('shows every figure as unused once the issuing window has closed', () => {
    const panel = panelOf({
      issuingWindowClosed: true,
      decemberPool: { hasDecemberPool: true, isDeclarationWindowOpen: false }
    })

    expect(panel).toStrictEqual({
      kind: 'breakdown',
      title: 'common:wasteBalance.unused.title {"year":2026}',
      rows: [
        {
          label: 'common:wasteBalance.decemberPanel.december',
          amount: 'common:wasteBalance.unused.amount {"tonnage":"200.00"}',
          testId: 'december-waste-balance'
        },
        {
          label: 'common:wasteBalance.decemberPanel.nonDecember',
          amount: 'common:wasteBalance.unused.amount {"tonnage":"1,034.50"}',
          testId: 'non-december-waste-balance'
        },
        {
          label: 'common:wasteBalance.decemberPanel.total',
          amount: 'common:wasteBalance.unused.amount {"tonnage":"1,234.50"}',
          testId: 'total-waste-balance'
        }
      ],
      hint: 'common:wasteBalance.unused.hint {"noteTypePlural":"PRNs"}'
    })
  })

  it('shows only the unused total once closed for an accreditation with no December pool', () => {
    const panel = panelOf({
      issuingWindowClosed: true,
      decemberPool: { hasDecemberPool: false, isDeclarationWindowOpen: false }
    })

    expect(panel.kind === 'breakdown' && panel.rows).toStrictEqual([
      {
        label: 'common:wasteBalance.decemberPanel.total',
        amount: 'common:wasteBalance.unused.amount {"tonnage":"1,234.50"}',
        testId: 'total-waste-balance'
      }
    ])
  })

  it('offers the transfer when the December balance has a part-tonne', () => {
    const panel = panelOf({ wasteBalance: withPartTonne, transferPath })

    expect(panel.kind === 'breakdown' && panel.transfer).toStrictEqual({
      intro: 'december-part-tonne-transfer:panel.youCan',
      canCreate:
        'december-part-tonne-transfer:panel.createFromEither {"noteTypePlural":"PRNs"}',
      link: {
        href: transferPath,
        text: 'december-part-tonne-transfer:panel.link'
      },
      afterLink: 'december-part-tonne-transfer:panel.afterLink'
    })
  })

  it.for([
    {
      description: 'the December balance is whole',
      facts: {
        wasteBalance: { ...wasteBalance, decemberPartTonne: 0 },
        transferPath
      }
    },
    {
      description: 'the balance serves no part-tonne',
      facts: { wasteBalance, transferPath }
    },
    {
      description: 'the session may not transfer',
      facts: { wasteBalance: withPartTonne, transferPath: null }
    },
    {
      description: 'the issuing window has closed',
      facts: {
        wasteBalance: withPartTonne,
        transferPath,
        issuingWindowClosed: true
      }
    }
  ])('offers no transfer when $description', ({ facts }) => {
    const panel = panelOf(facts)

    expect(panel.kind === 'breakdown' && panel.transfer).toBeUndefined()
  })

  it('offers no transfer on the single-figure panel', () => {
    const panel = panelOf({
      wasteBalance: withPartTonne,
      transferPath,
      decemberPool: { hasDecemberPool: true, isDeclarationWindowOpen: false }
    })

    expect(panel).not.toHaveProperty('transfer')
  })

  it('shows a zero balance where none could be read', () => {
    const panel = panelOf({
      wasteBalance: null,
      decemberPool: { hasDecemberPool: false, isDeclarationWindowOpen: false }
    })

    expect(panel.kind === 'available' && panel.amount).toBe(
      'common:wasteBalance.available.amount {"tonnage":"0.00"}'
    )
  })
})
