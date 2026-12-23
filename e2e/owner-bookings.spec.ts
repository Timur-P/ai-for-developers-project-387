import { DatabaseSync } from 'node:sqlite'
import { expect, test } from './fixtures'

const ownerTimeZone = 'Europe/Moscow'
const meetingType = {
  name: 'E2E Снимок консультации #37',
  description: 'Описание типа на момент записи гостя #37.',
  durationMinutes: 45,
}
const upcomingGuest = {
  name: 'Будущий гость E2E #37',
  phone: '+79991234537',
  email: 'upcoming-e2e-37@example.com',
  comment: 'Комментарий будущего гостя E2E #37',
  topic: 'Тема будущего звонка E2E #37',
}
const pastGuest = {
  name: 'Прошедший гость E2E #37',
  phone: '+79991234538',
  email: 'past-e2e-37@example.com',
  comment: 'Комментарий прошедшего гостя E2E #37',
}

function startAt(dayOffset: number, utcHour: number) {
  const value = new Date()
  value.setUTCDate(value.getUTCDate() + dayOffset)
  value.setUTCHours(utcHour, 0, 0, 0)
  return value.toISOString()
}

test('владелец работает с встречами через настоящую сессию и выходит', async ({
  appServer,
  context,
  page,
  request,
}) => {
  const originHeaders = { Origin: appServer.baseURL }
  const setupLoginResponse = await request.post('/api/owner/session', {
    headers: originHeaders,
    data: { login: appServer.ownerLogin, password: appServer.ownerPassword },
  })
  expect(setupLoginResponse.status()).toBe(200)
  const setupSession = await setupLoginResponse.json()
  const ownerHeaders = {
    ...originHeaders,
    'X-CSRF-Token': setupSession.csrfToken as string,
  }

  const meetingTypeResponse = await request.post('/api/owner/meeting-types', {
    headers: ownerHeaders,
    data: meetingType,
  })
  expect(meetingTypeResponse.status()).toBe(201)
  const createdMeetingType = await meetingTypeResponse.json()
  const availabilityResponse = await request.put('/api/owner/availability', {
    headers: ownerHeaders,
    data: {
      timeZone: ownerTimeZone,
      weeklyWorkingHours: Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        startMinute: 0,
        endMinute: 1440,
      })),
      unavailabilityPeriods: [],
    },
  })
  expect(availabilityResponse.status()).toBe(200)

  const upcomingStartAt = startAt(2, 12)
  const upcomingResponse = await request.post('/api/bookings', {
    headers: { 'Idempotency-Key': 'owner-e2e-37-upcoming' },
    data: {
      meetingTypeId: createdMeetingType.id,
      startAt: upcomingStartAt,
      expectedDurationMinutes: meetingType.durationMinutes,
      guest: upcomingGuest,
    },
  })
  expect(upcomingResponse.status()).toBe(201)

  const pastStartAt = startAt(-2, 9)
  const database = new DatabaseSync(appServer.databasePath)
  try {
    database
      .prepare(
        `INSERT INTO bookings (
          id, meeting_type_id, meeting_type_name, meeting_type_description,
          duration_minutes, guest_name, guest_phone, guest_email, guest_comment,
          starts_at, ends_at, created_at, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed')`,
      )
      .run(
        '00000000-0000-4000-8000-000000000037',
        createdMeetingType.id,
        meetingType.name,
        meetingType.description,
        meetingType.durationMinutes,
        pastGuest.name,
        pastGuest.phone,
        pastGuest.email,
        pastGuest.comment,
        Date.parse(pastStartAt),
        Date.parse(pastStartAt) + meetingType.durationMinutes * 60_000,
        Date.now(),
      )
  } finally {
    database.close()
  }

  const updateResponse = await request.patch(
    `/api/owner/meeting-types/${createdMeetingType.id}`,
    {
      headers: ownerHeaders,
      data: {
        name: 'Изменённое название после записи #37',
        description: 'Изменённое описание не должно заменить снимок #37.',
        durationMinutes: 60,
      },
    },
  )
  expect(updateResponse.status()).toBe(200)
  const archiveResponse = await request.post(
    `/api/owner/meeting-types/${createdMeetingType.id}/archive`,
    { headers: ownerHeaders },
  )
  expect(archiveResponse.status()).toBe(200)

  await page.goto('/owner')
  await expect(page).toHaveURL(/\/login\?returnUrl=/)
  await expect(
    page.getByRole('heading', { name: 'Защищённый раздел владельца' }),
  ).toHaveCount(0)

  await page.getByRole('textbox', { name: 'Логин' }).fill(appServer.ownerLogin)
  await page
    .getByRole('textbox', { name: 'Пароль' })
    .fill(appServer.ownerPassword)
  const loginResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/owner/session',
  )
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  expect((await loginResponsePromise).status()).toBe(200)
  await page.waitForURL('**/owner')
  await expect(
    page.getByRole('heading', { name: 'Защищённый раздел владельца' }),
  ).toBeVisible()

  const sessionCookie = (await context.cookies()).find(
    (cookie) => cookie.name === 'owner_session',
  )
  expect(sessionCookie).toMatchObject({
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
  })
  expect(sessionCookie?.value).toMatch(/^[A-Za-z0-9_-]{43}$/)

  const sessionRequestPromise = page.waitForRequest(
    (sessionRequest) =>
      sessionRequest.method() === 'GET' &&
      new URL(sessionRequest.url()).pathname === '/api/owner/session',
  )
  await page.reload()
  const sessionRequest = await sessionRequestPromise
  const sessionRequestHeaders = await sessionRequest.allHeaders()
  expect(sessionRequestHeaders.cookie).toContain(
    `owner_session=${sessionCookie!.value}`,
  )

  await expect(page.getByText(`Часовой пояс: ${ownerTimeZone}`)).toBeVisible()
  const upcomingCard = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: meetingType.name, exact: true }),
  })
  await expect(upcomingCard).toBeVisible()
  await expect(upcomingCard.getByText('15:00–15:45')).toBeVisible()
  await expect(upcomingCard.getByText('45 минут')).toBeVisible()
  await expect(
    upcomingCard.getByText(upcomingGuest.name, { exact: true }),
  ).toBeVisible()
  await expect(
    upcomingCard.getByText(upcomingGuest.topic, { exact: true }),
  ).toBeVisible()
  await expect(
    upcomingCard.getByRole('link', { name: upcomingGuest.phone }),
  ).toHaveAttribute('href', `tel:${upcomingGuest.phone}`)
  await expect(page.getByText(pastGuest.name, { exact: true })).toHaveCount(0)

  await upcomingCard.getByText('Детали встречи', { exact: true }).click()
  await expect(
    upcomingCard.getByText(meetingType.description, { exact: true }),
  ).toBeVisible()
  await expect(
    upcomingCard.getByRole('link', { name: upcomingGuest.email }),
  ).toHaveAttribute('href', `mailto:${upcomingGuest.email}`)
  await expect(
    upcomingCard.getByText(upcomingGuest.comment, { exact: true }),
  ).toBeVisible()
  await expect(
    upcomingCard.getByText('Тип встречи архивирован', { exact: true }),
  ).toBeVisible()
  await expect(
    upcomingCard.getByText('Изменённое название после записи #37', {
      exact: true,
    }),
  ).toHaveCount(0)

  await page.getByRole('tab', { name: 'Прошедшие', exact: true }).click()
  await page.waitForURL('**/owner?view=past')
  const pastCard = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: meetingType.name, exact: true }),
  })
  await expect(pastCard).toBeVisible()
  await expect(pastCard.getByText('12:00–12:45')).toBeVisible()
  await expect(
    pastCard.getByText(pastGuest.name, { exact: true }),
  ).toBeVisible()
  await expect(page.getByText(upcomingGuest.name, { exact: true })).toHaveCount(
    0,
  )

  await page.getByRole('tab', { name: 'Предстоящие', exact: true }).click()
  await page.waitForURL('**/owner?view=upcoming')
  await expect(upcomingCard).toBeVisible()

  const logoutResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      new URL(response.url()).pathname === '/api/owner/session',
  )
  await page.getByRole('button', { name: 'Выйти', exact: true }).click()
  expect((await logoutResponsePromise).status()).toBe(204)
  await page.waitForURL('**/login')
  await expect
    .poll(async () =>
      (await context.cookies()).some(
        (cookie) => cookie.name === 'owner_session' && cookie.value,
      ),
    )
    .toBe(false)

  await context.addCookies([
    {
      name: 'owner_session',
      value: sessionCookie!.value,
      url: appServer.baseURL,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const revokedSessionResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === '/api/owner/session',
  )
  await page.goto('/owner')
  expect((await revokedSessionResponsePromise).status()).toBe(401)
  await expect(page).toHaveURL(/\/login\?returnUrl=/)
  await expect(
    page.getByRole('heading', { name: 'Защищённый раздел владельца' }),
  ).toHaveCount(0)
})
