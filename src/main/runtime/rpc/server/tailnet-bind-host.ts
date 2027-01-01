import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os'
import { isTailnetIPv4Address } from '#shared/network/tailnet-address'
import { WS_BIND_HOST_LOOPBACK } from './runtime-rpc-pairing-types'

type Interfaces = NodeJS.Dict<NetworkInterfaceInfo[]>

/**
 * Tailnet build: the only network address phones may reach. Carriers and other VPNs also use
 * 100.64/10, so the adapter must carry Tailscale's own IPv6 prefix or name. Null while it is down.
 */
export function findTailnetBindHost(interfaces: Interfaces = networkInterfaces()): string | null {
  for (const [name, addrs = []] of Object.entries(interfaces)) {
    const isTailscale =
      /^tailscale/i.test(name) ||
      addrs.some(({ address }) => address.toLowerCase().startsWith('fd7a:115c:a1e0:'))
    const address = addrs.find((a) => a.family === 'IPv4' && isTailnetIPv4Address(a.address))
    if (isTailscale && address) {
      return address.address
    }
  }
  return null
}

/** Never every interface: without Tailscale the listener stays on this computer. */
export function tailnetOrLoopbackBindHost(interfaces?: Interfaces): string {
  return findTailnetBindHost(interfaces) ?? WS_BIND_HOST_LOOPBACK
}
