import { expect, test } from './fixtures'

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

  await page
    .getByRole('button', { name: 'Активные типы встреч', exact: true })
    .click()
  await page.waitForURL('**/owner/meeting-types')
  await expect(page.getByRole('heading', { name: 'Типы встреч' })).toBeVisible()
  await expect(page.getByText('Нет активных типов встреч')).toBeVisible()

  await page.getByRole('button', { name: 'Назад', exact: true }).click()
  await page.waitForURL('**/owner')
  await expect(
    page.getByRole('heading', { name: 'Защищённый раздел владельца' }),
  ).toBeVisible()
})
