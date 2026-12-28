import { expect, test } from 'vitest'
import { network } from '../src/limit.js'

test('gli indirizzi IPv6 della stessa rete contano come uno', () => {
  expect(network('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2')
  expect(network('2001:DB8:1:2::9')).toBe('2001:db8:1:2')
  expect(network('2001:0db8:0001::9')).toBe('2001:db8:1:0')
  expect(network('::1')).toBe('0:0:0:0')
})

test('gli indirizzi IPv4 restano distinti', () => {
  expect(network('203.0.113.7')).toBe('203.0.113.7')
  expect(network('::ffff:203.0.113.7')).toBe('203.0.113.7')
  expect(network('sconosciuto')).toBe('sconosciuto')
})
