import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*Race.test.ts'],
    retry: 0,
    fileParallelism: false,
  },
})
