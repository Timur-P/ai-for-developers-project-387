import { expect, test } from './fixtures'

const meetingType = {
  name: 'E2E Знакомство #36',
  description: 'Проверка полного гостевого пути в production Chromium.',
  durationMinutes: 30,
}
const guest = {
  name: 'Гость E2E #36',
  phone: '+79991234567',
  email: 'guest-e2e-36@example.com',
  comment: 'Комментарий гостя E2E #36',
  topic: 'Тема звонка E2E #36 — обсудить план',
}

test('гость создаёт встречу, а владелец видит её после реального входа', async ({
  appServer,
  page,
  request,
}) => {
  const originHeaders = { Origin: appServer.baseURL }
  const loginResponse = await request.post('/api/owner/session', {
    headers: originHeaders,
    data: { login: appServer.ownerLogin, password: appServer.ownerPassword },
  })
  expect(loginResponse.status()).toBe(200)
  const session = await loginResponse.json()
  const ownerHeaders = {
    ...originHeaders,
    'X-CSRF-Token': session.csrfToken as string,
  }

  const meetingTypeResponse = await request.post('/api/owner/meeting-types', {
    headers: ownerHeaders,
    data: meetingType,
  })
  expect(meetingTypeResponse.status()).toBe(201)
  const availabilityResponse = await request.put('/api/owner/availability', {
    headers: ownerHeaders,
    data: {
      timeZone: 'UTC',
      weeklyWorkingHours: Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        startMinute: 0,
        endMinute: 1440,
      })),
      unavailabilityPeriods: [],
    },
  })
  expect(availabilityResponse.status()).toBe(200)

  await page.goto('/')
  const meetingTypeCard = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: meetingType.name, exact: true }),
  })
  await expect(meetingTypeCard).toBeVisible()
  await meetingTypeCard.getByRole('button', { name: 'Выбрать время' }).click()

  await expect(
    page.getByRole('heading', { name: `Запись: ${meetingType.name}` }),
  ).toBeVisible()
  await expect(page.getByText('Часовой пояс устройства: UTC')).toBeVisible()
  const slot = page
    .getByRole('button', { name: /^([01]\d|2[0-3]):[0-5]\d$/ })
    .first()
  await expect(slot).toBeVisible()
  const selectedTime = await slot.innerText()
  await slot.click()
  await page.getByRole('button', { name: 'Далее', exact: true }).click()

  await page.getByRole('textbox', { name: 'Имя' }).fill(guest.name)
  await page.getByRole('textbox', { name: 'Телефон' }).fill(guest.phone)
  await page.getByRole('textbox', { name: 'Email' }).fill(guest.email)
  await page.getByRole('textbox', { name: 'Комментарий' }).fill(guest.comment)
  await page.getByRole('textbox', { name: 'Тема звонка' }).fill(guest.topic)
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Проверьте запись' }),
  ).toBeVisible()
  await expect(page.getByText(guest.name, { exact: true })).toBeVisible()
  await expect(page.getByText(guest.phone, { exact: true })).toBeVisible()
  await expect(page.getByText(guest.email, { exact: true })).toBeVisible()
  await expect(page.getByText(guest.topic, { exact: true })).toBeVisible()
  await expect(page.getByText(guest.comment, { exact: true })).toBeVisible()

  await page.goBack()
  await expect(
    page.getByRole('heading', { name: 'Данные гостя' }),
  ).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Имя' })).toHaveValue(
    guest.name,
  )
  await expect(page.getByRole('textbox', { name: 'Телефон' })).toHaveValue(
    guest.phone,
  )
  await expect(page.getByRole('textbox', { name: 'Email' })).toHaveValue(
    guest.email,
  )
  await expect(page.getByRole('textbox', { name: 'Комментарий' })).toHaveValue(
    guest.comment,
  )

  await page.goBack()
  await expect(
    page.getByRole('heading', { name: 'Выберите дату и время' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: selectedTime, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Имя' })).toHaveValue(
    guest.name,
  )
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await page.getByRole('button', { name: 'Подтвердить запись' }).click()

  await page.waitForURL('**/confirmation/*')
  await expect(
    page.getByRole('heading', { name: 'Запись подтверждена' }),
  ).toBeVisible()
  const confirmationUrl = page.url()
  const confirmationToken = confirmationUrl.split('/').pop()!
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Запись подтверждена' }),
  ).toBeVisible()
  await expect(page.getByText(meetingType.name, { exact: true })).toBeVisible()
  await expect(page.getByText('Часовой пояс устройства: UTC')).toBeVisible()
  await expect(page.getByText(/^Начало: \d{2}:\d{2}$/)).toBeVisible()
  await expect(page.getByText(/^Окончание: \d{2}:\d{2}$/)).toBeVisible()
  for (const contact of Object.values(guest)) {
    await expect(page.getByText(contact, { exact: true })).toHaveCount(0)
  }
  const confirmationBody = await page.locator('body').innerText()
  expect(confirmationBody).not.toMatch(
    /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i,
  )

  const confirmationResponse = await request.get(
    `/api/confirmations/${confirmationToken}`,
  )
  expect(confirmationResponse.status()).toBe(200)
  const confirmationPayload = JSON.stringify(await confirmationResponse.json())
  for (const contact of Object.values(guest)) {
    expect(confirmationPayload).not.toContain(contact)
  }
  expect(confirmationPayload).not.toMatch(
    /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i,
  )

  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Логин' }).fill(appServer.ownerLogin)
  await page
    .getByRole('textbox', { name: 'Пароль' })
    .fill(appServer.ownerPassword)
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  await page.waitForURL('**/owner')
  await expect(
    page.getByRole('heading', { name: 'Защищённый раздел владельца' }),
  ).toBeVisible()
  const ownerBooking = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: meetingType.name, exact: true }),
  })
  await expect(ownerBooking).toBeVisible()
  await expect(
    ownerBooking.getByText(guest.name, { exact: true }),
  ).toBeVisible()
  await expect(
    ownerBooking.getByText(guest.phone, { exact: true }),
  ).toBeVisible()
  await expect(
    ownerBooking.getByText(guest.topic, { exact: true }),
  ).toBeVisible()
  await ownerBooking.getByText('Детали встречи', { exact: true }).click()
  await expect(
    ownerBooking.getByText(guest.email, { exact: true }),
  ).toBeVisible()
  await expect(
    ownerBooking.getByText(guest.comment, { exact: true }),
  ).toBeVisible()
})

test('гость бронирует звонок без темы, владелец видит карточку без изменений', async ({
  appServer,
  page,
  request,
}) => {
  const originHeaders = { Origin: appServer.baseURL }
  const loginResponse = await request.post('/api/owner/session', {
    headers: originHeaders,
    data: { login: appServer.ownerLogin, password: appServer.ownerPassword },
  })
  expect(loginResponse.status()).toBe(200)
  const session = await loginResponse.json()
  const ownerHeaders = {
    ...originHeaders,
    'X-CSRF-Token': session.csrfToken as string,
  }

  const meetingTypeResponse = await request.post('/api/owner/meeting-types', {
    headers: ownerHeaders,
    data: {
      name: 'E2E Без темы #36',
      description: 'Бронирование без темы звонка.',
      durationMinutes: 30,
    },
  })
  expect(meetingTypeResponse.status()).toBe(201)
  const availabilityResponse = await request.put('/api/owner/availability', {
    headers: ownerHeaders,
    data: {
      timeZone: 'UTC',
      weeklyWorkingHours: Array.from({ length: 7 }, (_, weekday) => ({
        weekday,
        startMinute: 0,
        endMinute: 1440,
      })),
      unavailabilityPeriods: [],
    },
  })
  expect(availabilityResponse.status()).toBe(200)

  await page.goto('/')
  const meetingTypeCard = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'E2E Без темы #36', exact: true }),
  })
  await meetingTypeCard.getByRole('button', { name: 'Выбрать время' }).click()
  await page
    .getByRole('button', { name: /^([01]\d|2[0-3]):[0-5]\d$/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Далее', exact: true }).click()

  await page.getByRole('textbox', { name: 'Имя' }).fill('Гость без темы #36')
  await page.getByRole('textbox', { name: 'Телефон' }).fill('+79997654321')
  await page.getByRole('button', { name: 'Далее', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Проверьте запись' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Подтвердить запись' }).click()
  await page.waitForURL('**/confirmation/*')

  await page.goto('/login')
  await page.getByRole('textbox', { name: 'Логин' }).fill(appServer.ownerLogin)
  await page
    .getByRole('textbox', { name: 'Пароль' })
    .fill(appServer.ownerPassword)
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  await page.waitForURL('**/owner')

  const ownerBooking = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: 'E2E Без темы #36', exact: true }),
  })
  await expect(ownerBooking).toBeVisible()
  await expect(
    ownerBooking.getByText('Гость без темы #36', { exact: true }),
  ).toBeVisible()
  await expect(ownerBooking.getByText(/Тема/)).toHaveCount(0)
})
