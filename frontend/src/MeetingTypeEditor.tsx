import { useState, type FormEvent, type ReactNode } from 'react'
import { Button, Container, Stack, TextField, Typography } from '@mui/material'
import { OwnerApiError } from './client'
import type { OwnerMeetingTypeInput } from './meetingTypes'
import { validateMeetingTypeForm } from './meetingTypeForm'
import { navigate } from './navigation'

interface MeetingTypeEditorProps {
  title: string
  submitLabel: string
  submitErrorMessage: string
  initialValues?: OwnerMeetingTypeInput
  explanation?: ReactNode
  onSubmit: (values: OwnerMeetingTypeInput) => Promise<void>
  onSessionExpired: () => void
  onNotFound?: () => void
  onArchived?: () => void
}

export default function MeetingTypeEditor({
  title,
  submitLabel,
  submitErrorMessage,
  initialValues,
  explanation,
  onSubmit,
  onSessionExpired,
  onNotFound,
  onArchived,
}: MeetingTypeEditorProps) {
  const [name, setName] = useState(initialValues?.name ?? '')
  const [description, setDescription] = useState(
    initialValues?.description ?? '',
  )
  const [durationMinutes, setDurationMinutes] = useState(
    String(initialValues?.durationMinutes ?? 30),
  )
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const { values, fieldErrors: nextFieldErrors } = validateMeetingTypeForm(
      name,
      description,
      durationMinutes,
    )
    setFieldErrors(nextFieldErrors)
    if (Object.keys(nextFieldErrors).length > 0) return

    setSubmitting(true)
    setError(undefined)
    try {
      await onSubmit(values)
    } catch (reason: unknown) {
      if (reason instanceof OwnerApiError && reason.status === 401) {
        onSessionExpired()
        return
      }
      if (
        reason instanceof OwnerApiError &&
        reason.status === 409 &&
        onArchived
      ) {
        onArchived()
        return
      }
      if (
        reason instanceof OwnerApiError &&
        reason.status === 404 &&
        onNotFound
      ) {
        onNotFound()
        return
      }
      if (reason instanceof OwnerApiError) {
        setFieldErrors(
          Object.fromEntries(
            reason.fieldErrors.map(({ field, message }) => [field, message]),
          ),
        )
      }
      setError(
        reason instanceof OwnerApiError && reason.status < 500
          ? reason.message
          : submitErrorMessage,
      )
      setSubmitting(false)
    }
  }

  return (
    <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
      <Typography component="h1" variant="h3" gutterBottom>
        {title}
      </Typography>
      {explanation}
      <Stack component="form" spacing={2} onSubmit={submit} noValidate>
        {error && <Typography role="alert">{error}</Typography>}
        <TextField
          label="Название"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={Boolean(fieldErrors.name)}
          helperText={fieldErrors.name}
          required
          fullWidth
        />
        <TextField
          label="Описание"
          name="description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          error={Boolean(fieldErrors.description)}
          helperText={fieldErrors.description}
          required
          multiline
          minRows={4}
          fullWidth
        />
        <TextField
          label="Длительность (минуты)"
          name="durationMinutes"
          type="number"
          value={durationMinutes}
          onChange={(event) => setDurationMinutes(event.target.value)}
          error={Boolean(fieldErrors.durationMinutes)}
          helperText={fieldErrors.durationMinutes}
          required
          fullWidth
        />
        <Stack direction="row" spacing={2}>
          <Button type="submit" variant="contained" disabled={submitting}>
            {submitting ? 'Сохраняем…' : submitLabel}
          </Button>
          <Button
            variant="outlined"
            disabled={submitting}
            onClick={() => navigate('/owner/meeting-types')}
          >
            Отмена
          </Button>
        </Stack>
      </Stack>
    </Container>
  )
}
