import { describe, expect, it } from 'vitest'
import { KNOWN_INTEGRATIONS, RESTRICTED_CUA_COMMAND } from '../../src/shared/known-integrations'

describe('KNOWN_INTEGRATIONS', () => {
  it('names every server after its driver id, which is how the platform finds it', () => {
    for (const integration of KNOWN_INTEGRATIONS) {
      expect(integration.defaultServerName).toBe(integration.id)
    }
  })

  it('runs the bundled restricted-cua as a stateful stdio server', () => {
    const restricted = KNOWN_INTEGRATIONS.find((k) => k.id === 'restricted_cua')

    expect(restricted?.conf).toEqual({ type: 'stdio', command: RESTRICTED_CUA_COMMAND, args: ['mcp'], stateful: true })
  })
})
