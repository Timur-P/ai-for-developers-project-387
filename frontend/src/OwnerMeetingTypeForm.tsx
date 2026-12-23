import { createOwnerMeetingType } from './client'
import MeetingTypeEditor from './MeetingTypeEditor'

interface OwnerMeetingTypeFormProps {
  csrfToken: string
  onSessionExpired: () => void
  onSuccess: () => void
}

export default function OwnerMeetingTypeForm({
  csrfToken,
  onSessionExpired,
  onSuccess,
}: OwnerMeetingTypeFormProps) {
  return (
    <MeetingTypeEditor
      title="Новый тип встречи"
      submitLabel="Создать тип"
      submitErrorMessage="Не удалось создать тип встречи. Проверьте список перед повторной попыткой"
      onSessionExpired={onSessionExpired}
      onSubmit={async (values) => {
        await createOwnerMeetingType(values, csrfToken)
        onSuccess()
      }}
    />
  )
}
