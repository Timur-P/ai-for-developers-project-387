export function validateMeetingTypeForm(
  name: string,
  description: string,
  durationMinutes: string,
) {
  const values = {
    name: name.trim(),
    description: description.trim(),
    durationMinutes: Number(durationMinutes),
  }
  const fieldErrors: Record<string, string> = {}
  if ([...values.name].length < 1 || [...values.name].length > 100) {
    fieldErrors.name = 'Введите название длиной от 1 до 100 символов'
  }
  if (
    [...values.description].length < 1 ||
    [...values.description].length > 2000
  ) {
    fieldErrors.description = 'Введите описание длиной от 1 до 2000 символов'
  }
  if (
    !Number.isInteger(values.durationMinutes) ||
    values.durationMinutes < 5 ||
    values.durationMinutes > 480
  ) {
    fieldErrors.durationMinutes = 'Введите целую длительность от 5 до 480 минут'
  }
  return { values, fieldErrors }
}
