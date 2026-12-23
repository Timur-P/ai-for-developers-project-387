import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['backend/src/**/*.test.ts'],
    exclude: ['backend/src/**/*Race.test.ts'],
    retry: 0,
  },
})
