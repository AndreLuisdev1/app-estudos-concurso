import { expect, it } from 'vitest'
import { cn } from '../../app/lib/utils'

it('combina classes condicionais e resolve conflitos do Tailwind', () => {
  expect(cn('px-2', ['px-4', false], { 'text-center': true })).toBe('px-4 text-center')
})
