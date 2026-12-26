import { describe, expect, mock, test } from 'bun:test'
import type { Project } from '../src/core/contract'

mock.module('nitro-ui-core', () => ({ Platform: { OS: 'ios' } }))
mock.module('app-bdchrome', () => ({ BDChrome: { osVersion: () => 26, fontScale: () => 1 } }))

const { color, orgColor, techGlyph } = await import('../src/ui/rows/tokens')

describe('orgColor', () => {
  const orgs = [color.org1, color.org2, color.org3, color.org4, color.org5, color.org6]

  test('no org is grey', () => {
    for (const name of [undefined, null, '']) expect(orgColor(name)).toBe('#9aa2b2')
  })

  test('the orgs of the mock have the colours of the mock', () => {
    expect(orgColor('Home')).toBe('#55dba0')
    expect(orgColor('Workshop')).toBe('#a98bff')
  })

  test('a name hashes with n * 31 + charCode into six colours', () => {
    expect(orgColor('a')).toBe(orgs[97 % 6]!)
    expect(orgColor('ab')).toBe(orgs[(97 * 31 + 98) % 6]!)
  })

  test('a long name stays in the palette', () => {
    expect(orgs).toContain(orgColor('an organisation with a very long name that overflows 32 bits'))
  })
})

describe('techGlyph', () => {
  const of = (more: Partial<Project>) => techGlyph({ name: 'recipe-box', ...more })

  test('no project is a shell', () => {
    expect(techGlyph(undefined)).toBe('$')
    expect(techGlyph(null)).toBe('$')
  })

  test('the framework, the stack and the kind give the glyph', () => {
    const cases: [Partial<Project>, string][] = [
      [{ framework: 'expo' }, 'RN'],
      [{ framework: 'react-native' }, 'RN'],
      [{ framework: 'ios' }, 'iOS'],
      [{ stack: 'swift' }, 'iOS'],
      [{ framework: 'next' }, 'N'],
      [{ framework: 'nuxt' }, 'Nu'],
      [{ framework: 'angular' }, 'A'],
      [{ framework: 'vite' }, 'R'],
      [{ primary: 'frontend' }, 'R'],
      [{ framework: 'flask' }, 'Py'],
      [{ framework: 'django' }, 'Py'],
      [{ framework: 'fastapi' }, 'Py'],
      [{ stack: 'python' }, 'Py'],
      [{ framework: 'nest' }, 'JS'],
      [{ framework: 'fastify' }, 'JS'],
      [{ framework: 'express' }, 'JS'],
      [{ primary: 'backend' }, 'JS'],
      [{ primary: 'node' }, 'JS'],
      [{ primary: 'infra' }, 'Ops'],
      [{ stack: 'docker' }, 'Ops'],
      [{ primary: 'lib' }, 'Lib'],
      [{ primary: 'monorepo' }, 'Mo'],
    ]
    for (const [project, glyph] of cases) expect(of(project)).toBe(glyph)
  })

  test('anything else is the first two letters in capitals', () => {
    expect(of({})).toBe('RE')
    expect(of({ name: '.x-ray' })).toBe('XR')
    expect(of({ name: 'q' })).toBe('Q')
    expect(of({ name: '---' })).toBe('?')
  })
})
