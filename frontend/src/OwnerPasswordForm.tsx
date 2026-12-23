import { useState, type FormEvent } from 'react'
import { Button, Stack, TextField, Typography } from '@mui/material'
import { changeOwnerPassword, OwnerApiError } from './client'

interface OwnerPasswordFormProps {
  csrfToken: string
  onSuccess: (csrfToken: string) => void
  onUnauthenticated: () => void
}

export default function OwnerPasswordForm({
  csrfToken,
  onSuccess,
  onUnauthenticated,
}: OwnerPasswordFormProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()
  const [success, setSuccess] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    setError(undefined)
    setSuccess(false)
    try {
      const result = await changeOwnerPassword(
        currentPassword,
        newPassword,
        csrfToken,
      )
      setCurrentPassword('')
      setNewPassword('')
      setSuccess(true)
      setSubmitting(false)
      onSuccess(result.csrfToken)
    } catch (reason: unknown) {
      if (reason instanceof OwnerApiError && reason.status === 401) {
        onUnauthenticated()
        return
      }
      setError(
        reason instanceof OwnerApiError
          ? reason.message
          : 'Не удалось сменить пароль. Проверьте соединение и повторите попытку',
      )
      setSubmitting(false)
    }
  }

  return (
    <Stack
      component="form"
      spacing={2}
      onSubmit={submit}
      sx={{ mt: 4, maxWidth: 480 }}
    >
      <Typography component="h2" variant="h5">
        Смена пароля
      </Typography>
      <Typography color="text.secondary">
        После смены пароля все другие сессии будут отозваны.
      </Typography>
      {error && <Typography role="alert">{error}</Typography>}
      {success && (
        <Typography role="status" color="success.main">
          Пароль изменён. Другие сессии отозваны.
        </Typography>
      )}
      <TextField
        label="Текущий пароль"
        name="currentPassword"
        type="password"
        value={currentPassword}
        onChange={(event) => {
          setCurrentPassword(event.target.value)
          setError(undefined)
          setSuccess(false)
        }}
        autoComplete="current-password"
        disabled={submitting}
        required
        fullWidth
      />
      <TextField
        label="Новый пароль"
        name="newPassword"
        type="password"
        value={newPassword}
        onChange={(event) => {
          setNewPassword(event.target.value)
          setError(undefined)
          setSuccess(false)
        }}
        autoComplete="new-password"
        helperText="12–128 символов"
        disabled={submitting}
        required
        fullWidth
      />
      <Button
        type="submit"
        variant="contained"
        disabled={submitting}
        sx={{ alignSelf: 'flex-start' }}
      >
        {submitting ? 'Смена пароля…' : 'Сменить пароль'}
      </Button>
    </Stack>
  )
}
