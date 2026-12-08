export default {
  preset: 'ts-jest/presets/default-esm',
  extensionsToTreatAsEsm: ['.ts'],
  transform: {
    '^.+\\.(t|j)sx?$': [
      'ts-jest',
      {
        useESM: true,
        tsconfig: 'tsconfig.json',
        diagnostics: { ignoreCodes: ['TS151002', 'TS1343'] },
      },
    ],
  },
  testRegex: '(/__tests__/.*|(\\.|/)(test|spec))\\.tsx?$',
  testPathIgnorePatterns: ['/node_modules/', '/lib/', '/jest_output/'],
  modulePathIgnorePatterns: ['/lib/'],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node'],
  collectCoverage: true,
  reporters: [
    'default',
    [
      'jest-junit',
      {
        outputDirectory: './coverage/',
      },
    ],
  ],
  coverageReporters: ['html', 'json', 'lcov', 'text', 'clover', 'cobertura'],
  maxConcurrency: 1,
  testTimeout: 30000,
  moduleNameMapper: {},
};
