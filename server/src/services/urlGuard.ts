import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { FetchError } from "../lib/errors.js";

/**
 * SSRF protection: the server fetches user-supplied URLs, so refuse anything that
 * resolves to loopback, private, link-local (incl. cloud metadata 169.254.169.254)
 * or otherwise non-public address space.
 *
 * Known gap: DNS can change between this check and the actual connection
 * (DNS rebinding). Closing it fully needs a custom agent that pins the resolved IP.
 */
const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

function isBlockedAddress(address: string): boolean {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i); // IPv4-mapped IPv6
  if (mapped) return blocked.check(mapped[1]!, "ipv4");
  return blocked.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
}

export async function assertPublicUrl(url: URL): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FetchError(`Unsupported URL scheme "${url.protocol}"`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  try {
    addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  } catch {
    throw new FetchError(`Could not resolve host "${host}"`);
  }
  if (addresses.some(isBlockedAddress)) {
    throw new FetchError(`Refusing to fetch "${host}": it resolves to a private or reserved address`);
  }
}
