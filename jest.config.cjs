/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  // Generous: HTTP tests can be slow on a loaded machine.
  testTimeout: 60000,
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.test.ts'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  // Sources import siblings with explicit `.js` (required by the ESM build); map back to the .ts file.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
};
