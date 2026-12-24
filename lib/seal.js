// ChaCha20-Poly1305 (RFC 8439) for the picture sent to the TV, because a plugin has no ready-made
// cipher and a TV on a home network has no certificate. test/lib.test.ts checks it against the RFC's
// own vectors, and tv/vibefax-tv.py has the other half.

const rotl = (v, n) => (v << n) | (v >>> (32 - n))
const word = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0

function block(key, counter, nonce) {
  const s = new Uint32Array(16)
  s.set([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574])
  for (let i = 0; i < 8; i++) s[4 + i] = word(key, i * 4)
  s[12] = counter
  for (let i = 0; i < 3; i++) s[13 + i] = word(nonce, i * 4)
  const x = Uint32Array.from(s)
  const quarter = (a, b, c, d) => {
    x[a] += x[b]; x[d] = rotl(x[d] ^ x[a], 16)
    x[c] += x[d]; x[b] = rotl(x[b] ^ x[c], 12)
    x[a] += x[b]; x[d] = rotl(x[d] ^ x[a], 8)
    x[c] += x[d]; x[b] = rotl(x[b] ^ x[c], 7)
  }
  for (let i = 0; i < 10; i++) {
    quarter(0, 4, 8, 12); quarter(1, 5, 9, 13); quarter(2, 6, 10, 14); quarter(3, 7, 11, 15)
    quarter(0, 5, 10, 15); quarter(1, 6, 11, 12); quarter(2, 7, 8, 13); quarter(3, 4, 9, 14)
  }
  const out = new Uint8Array(64)
  for (let i = 0; i < 16; i++) {
    const v = x[i] + s[i]
    for (let j = 0; j < 4; j++) out[i * 4 + j] = v >>> (8 * j)
  }
  return out
}

function chacha20(key, counter, nonce, data) {
  const out = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i += 64) {
    const pad = block(key, counter + i / 64, nonce)
    for (let j = i; j < Math.min(i + 64, data.length); j++) out[j] = data[j] ^ pad[j - i]
  }
  return out
}

const number = (bytes) => bytes.reduceRight((n, b) => (n << 8n) | BigInt(b), 0n)

function poly1305(key, data) {
  const r = number(key.subarray(0, 16)) & 0x0ffffffc0ffffffc0ffffffc0fffffffn, p = (1n << 130n) - 5n
  let a = 0n
  for (let i = 0; i < data.length; i += 16) {
    const part = data.subarray(i, i + 16)
    a = ((a + number(part) + (1n << BigInt(8 * part.length))) * r) % p
  }
  a += number(key.subarray(16, 32))
  return Uint8Array.from({ length: 16 }, (_, i) => Number((a >> BigInt(8 * i)) & 255n))
}

export function seal(key, nonce, plain, extra = new Uint8Array()) {
  const text = chacha20(key, 1, nonce, plain), up = (n) => Math.ceil(n / 16) * 16
  const mac = new Uint8Array(up(extra.length) + up(text.length) + 16), sizes = new DataView(mac.buffer, mac.length - 16)
  mac.set(extra)
  mac.set(text, up(extra.length))
  sizes.setUint32(0, extra.length, true)
  sizes.setUint32(8, text.length, true)
  const out = new Uint8Array(text.length + 16)
  out.set(text)
  out.set(poly1305(block(key, 0, nonce), mac), text.length)
  return out
}
