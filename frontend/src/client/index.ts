import createClient from 'openapi-fetch'
import type { components, paths } from './api'
import type {
  MeetingType,
  OwnerMeetingType,
  OwnerMeetingTypeInput,
  OwnerMeetingTypeUpdate,
} from '../meetingTypes'

export const client = createClient<paths>({
  baseUrl: import.meta.env.VITE_API_URL || window.location.origin,
  credentials: 'include',
})

export async function getMeetingTypes(): Promise<MeetingType[]> {
  const { data, error } = await client.GET('/api/meeting-types')

  if (error || !data) {
    throw new Error('Failed to load meeting types')
  }

  return data.items
}

export type AvailableSlots = components['schemas']['AvailableSlots']
export type CreateBookingInput = components['schemas']['CreateBooking']
export type BookingConfirmation = components['schemas']['BookingConfirmation']
export type PublicBooking = components['schemas']['PublicBooking']

export async function getConfirmation(token: string): Promise<PublicBooking> {
  const { data, error, response } = await client.GET(
    '/api/confirmations/{token}',
    { params: { path: { token } } },
  )
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function createBooking(
  idempotencyKey: string,
  input: CreateBookingInput,
): Promise<BookingConfirmation> {
  const { data, error, response } = await client.POST('/api/bookings', {
    params: { header: { 'Idempotency-Key': idempotencyKey } },
    body: input,
  })
  if (error || !data) throw apiError(response.status, error, response)
  return data
}

export async function getMeetingType(id: string): Promise<MeetingType> {
  const { data, error, response } = await client.GET(
    '/api/meeting-types/{meetingTypeId}',
    { params: { path: { meetingTypeId: id } } },
  )
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function getMeetingTypeSlots(
  meetingTypeId: string,
  timeZone: string,
): Promise<AvailableSlots> {
  const { data, error, response } = await client.GET(
    '/api/meeting-types/{meetingTypeId}/slots',
    { params: { path: { meetingTypeId }, query: { timeZone } } },
  )
  if (error || !data) throw apiError(response.status, error)
  return data
}

export type OwnerSession = components['schemas']['OwnerSession']
export type Availability = components['schemas']['Availability']
export type AvailabilityInput = components['schemas']['AvailabilityInput']
export type OwnerBooking = components['schemas']['OwnerBooking']
export type OwnerBookingCollection =
  components['schemas']['OwnerBookingCollection']
export type OwnerBookingView = 'upcoming' | 'past'

export async function getOwnerBookings(
  view: OwnerBookingView,
  cursor?: string,
): Promise<OwnerBookingCollection> {
  const { data, error, response } = await client.GET('/api/owner/bookings', {
    params: { query: { view, ...(cursor ? { cursor } : {}) } },
  })
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function getOwnerAvailability(): Promise<Availability> {
  const { data, error, response } = await client.GET('/api/owner/availability')
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function replaceOwnerAvailability(
  csrfToken: string,
  availability: AvailabilityInput,
): Promise<Availability> {
  const { data, error, response } = await client.PUT(
    '/api/owner/availability',
    {
      params: {
        header: {
          Origin: window.location.origin,
          'X-CSRF-Token': csrfToken,
        },
      },
      body: availability,
    },
  )
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function getOwnerMeetingTypes(
  status: 'active' | 'archived',
): Promise<OwnerMeetingType[]> {
  const { data, error, response } = await client.GET(
    '/api/owner/meeting-types',
    { params: { query: { status } } },
  )
  if (error || !data) throw apiError(response.status, error)
  return data.items
}

export async function getOwnerMeetingType(
  id: string,
): Promise<OwnerMeetingType> {
  const { data, error, response } = await client.GET(
    '/api/owner/meeting-types/{id}',
    { params: { path: { id } } },
  )
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function updateOwnerMeetingType(
  id: string,
  input: OwnerMeetingTypeUpdate,
  csrfToken: string,
): Promise<OwnerMeetingType> {
  const { data, error, response } = await client.PATCH(
    '/api/owner/meeting-types/{id}',
    {
      params: {
        path: { id },
        header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken },
      },
      body: input,
    },
  )
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function archiveOwnerMeetingType(
  id: string,
  csrfToken: string,
): Promise<OwnerMeetingType> {
  const { data, error, response } = await client.POST(
    '/api/owner/meeting-types/{id}/archive',
    {
      params: {
        path: { id },
        header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken },
      },
    },
  )
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function restoreOwnerMeetingType(
  id: string,
  csrfToken: string,
): Promise<OwnerMeetingType> {
  const { data, error, response } = await client.POST(
    '/api/owner/meeting-types/{id}/restore',
    {
      params: {
        path: { id },
        header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken },
      },
    },
  )
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function deleteOwnerMeetingType(
  id: string,
  csrfToken: string,
): Promise<void> {
  const { error, response } = await client.DELETE(
    '/api/owner/meeting-types/{id}',
    {
      params: {
        path: { id },
        header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken },
      },
    },
  )
  if (error) throw apiError(response.status, error)
}

export async function createOwnerMeetingType(
  input: OwnerMeetingTypeInput,
  csrfToken: string,
): Promise<OwnerMeetingType> {
  const { data, error, response } = await client.POST(
    '/api/owner/meeting-types',
    {
      params: {
        header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken },
      },
      body: input,
    },
  )
  if (error || !data) throw apiError(response.status, error)
  return data
}

export class OwnerApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly fieldErrors: components['schemas']['FieldError'][] = [],
    public readonly code?: components['schemas']['ErrorCode'],
    public readonly retryAfter?: number,
  ) {
    super(message)
  }
}

function apiError(status: number, error: unknown, response?: Response) {
  const retryAfterHeader = response?.headers.get('Retry-After')
  const parsedRetryAfter = retryAfterHeader
    ? Number(retryAfterHeader)
    : undefined
  const retryAfter =
    parsedRetryAfter !== undefined &&
    Number.isFinite(parsedRetryAfter) &&
    parsedRetryAfter >= 0
      ? parsedRetryAfter
      : undefined
  const details =
    typeof error === 'object' &&
    error !== null &&
    'error' in error &&
    typeof error.error === 'object' &&
    error.error !== null
      ? (error.error as components['schemas']['ErrorDetails'])
      : undefined
  return new OwnerApiError(
    status,
    typeof details?.message === 'string'
      ? details.message
      : 'Не удалось выполнить запрос',
    Array.isArray(details?.fieldErrors) ? details.fieldErrors : [],
    details?.code,
    retryAfter,
  )
}

export async function getOwnerSession(): Promise<OwnerSession> {
  const { data, error, response } = await client.GET('/api/owner/session')
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function loginOwner(
  login: string,
  password: string,
): Promise<OwnerSession> {
  const { data, error, response } = await client.POST('/api/owner/session', {
    params: { header: { Origin: window.location.origin } },
    body: { login, password },
  })
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function changeOwnerPassword(
  currentPassword: string,
  newPassword: string,
  csrfToken: string,
): Promise<components['schemas']['OwnerPassword']> {
  const { data, error, response } = await client.PUT('/api/owner/password', {
    params: {
      header: {
        Origin: window.location.origin,
        'X-CSRF-Token': csrfToken,
      },
    },
    body: { currentPassword, newPassword },
  })
  if (error || !data) throw apiError(response.status, error)
  return data
}

export async function logoutOwner(csrfToken: string): Promise<void> {
  const { error, response } = await client.DELETE('/api/owner/session', {
    params: {
      header: {
        Origin: window.location.origin,
        'X-CSRF-Token': csrfToken,
      },
    },
  })
  if (error) throw apiError(response.status, error)
}
