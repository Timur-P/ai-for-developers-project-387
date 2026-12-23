import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

async function expectUpcomingMeetingsList(page: Page) {
  const upcomingCard = page.getByRole('article').first()
  await expect(
    upcomingCard.or(page.getByText('Нет предстоящих встреч')),
  ).toBeVisible()
}

test('владелец возвращается из типов встреч в кабинет по кнопке «Назад»', async ({
  appServer,
  page,
}) => {
  await page.goto('/owner')
  await expect(page).toHaveURL(/\/login\?returnUrl=/)

  await page.getByRole('textbox', { name: 'Логин' }).fill(appServer.ownerLogin)
  await page
    .getByRole('textbox', { name: 'Пароль' })
    .fill(appServer.ownerPassword)
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  await page.waitForURL('**/owner')
  await expect(
    page.getByRole('heading', { name: 'Защищённый раздел владельца' }),
  ).toBeVisible()
  await expectUpcomingMeetingsList(page)

  await page
    .getByRole('button', { name: 'Активные типы встреч', exact: true })
    .click()
  await page.waitForURL('**/owner/meeting-types')
  await expect(page.getByRole('heading', { name: 'Типы встреч' })).toBeVisible()
  await expect(page.getByText('Создать тип встречи')).toBeVisible()

  await page.getByRole('button', { name: 'Назад', exact: true }).click()
  await page.waitForURL('**/owner')
  await expect(
    page.getByRole('heading', { name: 'Защищённый раздел владельца' }),
  ).toBeVisible()
  await expectUpcomingMeetingsList(page)
  await expect(
    page.getByText(`Вошли как ${appServer.ownerLogin}`),
  ).toBeVisible()

  await page.reload()
  await page.waitForURL('**/owner')
  await expect(page).toHaveURL(/\/owner$/)
  await expect(page.getByRole('textbox', { name: 'Логин' })).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Защищённый раздел владельца' }),
  ).toBeVisible()
  await expectUpcomingMeetingsList(page)
  await expect(
    page.getByText(`Вошли как ${appServer.ownerLogin}`),
  ).toBeVisible()
})
