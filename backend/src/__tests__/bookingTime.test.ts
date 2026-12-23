import { describe, expect, it } from 'vitest'
import { intervalsOverlap } from '../bookingTime.js'

const at = (time: string) => Date.parse(`2027-01-01T${time}:00.000Z`)

describe('Полуоткрытые интервалы бронирований', () => {
  it.each([
    ['одинаковые', '10:00', '11:00', true],
    ['пересечение справа', '10:30', '11:30', true],
    ['пересечение слева', '09:30', '10:30', true],
    ['вложенный', '10:15', '10:45', true],
    ['покрывающий', '09:00', '12:00', true],
    ['соседний после', '11:00', '12:00', false],
    ['соседний до', '09:00', '10:00', false],
    ['непересекающийся после', '11:15', '12:00', false],
    ['непересекающийся до', '09:00', '09:45', false],
  ])('%s интервал: overlap=%s', (_name, start, end, expected) => {
    expect(
      intervalsOverlap(
        { start: at('10:00'), end: at('11:00') },
        { start: at(start), end: at(end) },
      ),
    ).toBe(expected)
  })
})
