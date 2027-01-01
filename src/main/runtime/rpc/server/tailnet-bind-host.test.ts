import type { NetworkInterfaceInfo } from 'node:os'
import { describe, expect, it } from 'vitest'
import { findTailnetBindHost, tailnetOrLoopbackBindHost } from './tailnet-bind-host'

function address(value: string): NetworkInterfaceInfo {
  const base = { address: value, netmask: '', mac: '00:00:00:00:00:00', internal: false, cidr: null }
  return value.includes(':')
    ? { ...base, family: 'IPv6', scopeid: 0 }
    : { ...base, family: 'IPv4' }
}

const wifi = { en0: [address('192.168.1.20')] }

describe('tailnet bind host', () => {
  it('picks the Tailscale address and never the Wi-Fi one', () => {
    const interfaces = { ...wifi, utun4: [address('100.101.102.103'), address('fd7a:115c:a1e0::1')] }
    expect(findTailnetBindHost(interfaces)).toBe('100.101.102.103')
  })

  it('stays on this computer when Tailscale is off', () => {
    expect(findTailnetBindHost(wifi)).toBeNull()
    expect(tailnetOrLoopbackBindHost(wifi)).toBe('127.0.0.1')
  })

  it('does not mistake another VPN in 100.64/10 for Tailscale', () => {
    expect(findTailnetBindHost({ ...wifi, utun5: [address('100.80.0.9')] })).toBeNull()
  })
})
