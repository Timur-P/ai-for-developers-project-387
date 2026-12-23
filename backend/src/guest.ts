export interface GuestInput {
  name: string
  phone: string
  email?: string | null
  comment?: string | null
  topic?: string | null
}

export interface Guest {
  name: string
  phone: string
  email: string | null
  comment: string | null
  topic: string | null
}

export interface GuestFieldError {
  field: string
  message: string
}

export function normalizeGuest(input: GuestInput) {
  const phone = input.phone.trim().replace(/[\s().-]/g, '')
  const value: Guest = {
    name: input.name.trim(),
    phone: phone.startsWith('00') ? `+${phone.slice(2)}` : phone,
    email: input.email?.trim() || null,
    comment: input.comment?.trim() || null,
    topic: input.topic?.trim() || null,
  }
  const fieldErrors: GuestFieldError[] = []
  const nameLength = [...value.name].length
  if (nameLength < 1 || nameLength > 100) {
    fieldErrors.push({
      field: 'guest.name',
      message: 'Введите имя длиной от 1 до 100 символов',
    })
  }
  if (!/^\+[1-9]\d{1,14}$/.test(value.phone)) {
    fieldErrors.push({
      field: 'guest.phone',
      message: 'Введите телефон в международном формате E.164',
    })
  }
  if (
    value.email !== null &&
    (value.email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email))
  ) {
    fieldErrors.push({
      field: 'guest.email',
      message: 'Введите корректный email длиной не более 254 символов',
    })
  }
  if (value.comment !== null && [...value.comment].length > 1000) {
    fieldErrors.push({
      field: 'guest.comment',
      message: 'Комментарий не должен превышать 1000 символов',
    })
  }
  if (value.topic !== null && [...value.topic].length > 200) {
    fieldErrors.push({
      field: 'guest.topic',
      message: 'Тема звонка не должна превышать 200 символов',
    })
  }
  return { value, fieldErrors }
}
