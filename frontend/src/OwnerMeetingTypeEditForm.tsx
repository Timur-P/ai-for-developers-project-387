import { useEffect, useState } from 'react'
import { Button, Container, Typography } from '@mui/material'
import {
  getOwnerMeetingType,
  OwnerApiError,
  updateOwnerMeetingType,
} from './client'
import type { OwnerMeetingType } from './meetingTypes'
import MeetingTypeEditor from './MeetingTypeEditor'

interface OwnerMeetingTypeEditFormProps {
  meetingTypeId: string
  csrfToken: string
  onSessionExpired: () => void
  onSuccess: () => void
  onNotFound: () => void
  onArchived: () => void
}

export default function OwnerMeetingTypeEditForm({
  meetingTypeId,
  csrfToken,
  onSessionExpired,
  onSuccess,
  onNotFound,
  onArchived,
}: OwnerMeetingTypeEditFormProps) {
  const [meetingType, setMeetingType] = useState<OwnerMeetingType>()
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getOwnerMeetingType(meetingTypeId)
      .then((value) => {
        if (active) setMeetingType(value)
      })
      .catch((reason: unknown) => {
        if (!active) return
        if (reason instanceof OwnerApiError && reason.status === 401) {
          onSessionExpired()
          return
        }
        if (reason instanceof OwnerApiError && reason.status === 404) {
          onNotFound()
          return
        }
        setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [meetingTypeId, loadAttempt, onSessionExpired, onNotFound])

  if (loadError) {
    return (
      <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
        <Typography role="alert">Не удалось загрузить тип встречи</Typography>
        <Button
          variant="outlined"
          onClick={() => {
            setLoadError(false)
            setLoadAttempt((attempt) => attempt + 1)
          }}
          sx={{ mt: 2 }}
        >
          Повторить
        </Button>
      </Container>
    )
  }

  if (!meetingType) {
    return (
      <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
        <Typography>Загрузка типа встречи…</Typography>
      </Container>
    )
  }

  return (
    <MeetingTypeEditor
      title="Редактирование типа встречи"
      submitLabel="Сохранить изменения"
      submitErrorMessage="Не удалось сохранить изменения. Повторите попытку"
      initialValues={meetingType}
      explanation={
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          Изменения применяются только к новым бронированиям. Существующие
          встречи и их условия не изменятся.
        </Typography>
      }
      onSessionExpired={onSessionExpired}
      onNotFound={onNotFound}
      onArchived={onArchived}
      onSubmit={async (values) => {
        await updateOwnerMeetingType(meetingTypeId, values, csrfToken)
        onSuccess()
      }}
    />
  )
}
