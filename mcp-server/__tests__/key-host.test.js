import { mayReceive } from '../lib/key-host.js';

// The same cases as the rule's other two copies: cli/src/lib/key-host.ts and
// api/internal/auth/credstore/host.go.
describe('mayReceive', () => {
  it.each([
    // Saved before hosts were kept: ezmodo's own and this machine.
    [null, 'https://ezmodo.com/api', true],
    [null, 'https://EZMODO.com:443/api', true],
    [null, 'https://staging.ezmodo.com/api', true],
    [null, 'https://dev.ezmodo.com', true],
    [null, 'http://localhost:8787', true],
    [null, 'http://127.0.0.1:3000/api', true],
    [null, 'http://[::1]:3000', true],
    [null, 'http://ezmodo.com/api', false],
    [null, 'https://ezmodo.com:8443', false],
    [null, 'https://ezmodo.com.evil.example', false],
    [null, 'https://ezmodo.com@evil.example/api', false],
    [null, 'https://evil.example/https://ezmodo.com', false],
    [null, 'https://auth.ezmodo.com', false],
    [null, 'http://localhost.evil.example', false],
    // Saved for a host: that one only.
    ['https://pm.example', 'https://pm.example/api', true],
    ['https://pm.example', 'https://ezmodo.com', false],
    ['https://ezmodo.com', 'https://staging.ezmodo.com', false],
    ['https://ezmodo.com', 'http://localhost:8787', false],
    ['http://localhost:3000', 'http://127.0.0.1:8787', true],
    ['http://localhost:3000', 'https://ezmodo.com', false],
    ['not a url', 'http://localhost:3000', false],
  ])('saved for %s, sent to %s: %s', (savedFor, address, want) => {
    expect(mayReceive(savedFor, address)).toBe(want);
  });

  it.each(['', 'ezmodo.com', 'file:///etc/passwd', 'https://'])('is an error for %j', (address) => {
    expect(() => mayReceive(null, address)).toThrow('not a web address');
  });
});
