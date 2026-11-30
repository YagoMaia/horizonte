/** @type {import('jest').Config} */
module.exports = {
  preset: 'react-native',
  testTimeout: 30000,
  transform: {
    '^.+\\.(ts|tsx)$': [
      'ts-jest',
      {
        tsconfig: {
          ...require('./tsconfig.json').compilerOptions,
          jsx: 'react-jsx',
          target: 'ES2020',
          module: 'commonjs',
          esModuleInterop: true,
        },
      },
    ],
  },
  transformIgnorePatterns: [
    // O pnpm instala pacotes em `node_modules/.pnpm/<pacote>@<versao>/node_modules/<pacote>`,
    // então o nome real aparece depois de um segundo `node_modules/`. O prefixo opcional
    // `.pnpm/` e as alternativas sem `/` final mantêm o padrão válido também no layout plano do npm.
    'node_modules/(?!(?:\\.pnpm/)?((jest-)?react-native|@react-native|expo|@expo|expo-.*|react-native-.*|date-fns))',
  ],
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node'],
  setupFilesAfterEnv: ['<rootDir>/test/setup-ui.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
  },
  testMatch: ['**/__tests__/**/*.(ts|tsx)', '**/*.(test|spec).(ts|tsx)'],
}
