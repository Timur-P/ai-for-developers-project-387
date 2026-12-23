import { useEffect, useState, type FormEvent } from 'react'
import { Button, Container, Stack, TextField, Typography } from '@mui/material'
import { getOwnerSession, loginOwner, OwnerApiError } from './client'
import { navigate } from './navigation'

function safeReturnUrl() {
  const value = new URLSearchParams(window.location.search).get('returnUrl')
  if (!value) return '/owner'
  try {
    const url = new URL(value, window.location.origin)
    if (
      url.origin !== window.location.origin ||
      (url.pathname !== '/owner' && !url.pathname.startsWith('/owner/'))
    ) {
      return '/owner'
    }
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return '/owner'
  }
}

export default function LoginPage() {
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [checkingSession, setCheckingSession] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string>()
  const returnUrl = safeReturnUrl()
  const sessionExpired =
    new URLSearchParams(window.location.search).get('expired') === '1'

  useEffect(() => {
    let active = true
    getOwnerSession()
      .then(() => {
        if (active) navigate(returnUrl, true)
      })
      .catch((reason: unknown) => {
        if (!active) return
        if (!(reason instanceof OwnerApiError) || reason.status !== 401) {
          setError('Не удалось проверить сессию. Попробуйте войти.')
        }
        setCheckingSession(false)
      })
    return () => {
      active = false
    }
  }, [returnUrl])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    setError(undefined)
    try {
      await loginOwner(login, password)
      navigate(returnUrl, true)
    } catch (reason: unknown) {
      setError(
        reason instanceof OwnerApiError
          ? reason.message
          : 'Не удалось войти. Проверьте соединение и повторите попытку',
      )
      setSubmitting(false)
    }
  }

  if (checkingSession) {
    return (
      <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
        <Typography>Проверка сессии…</Typography>
      </Container>
    )
  }

  return (
    <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
      <Typography component="h1" variant="h3" gutterBottom>
        Вход владельца
      </Typography>
      {sessionExpired && (
        <Typography role="alert" sx={{ mb: 2 }}>
          Сессия истекла. Войдите снова.
        </Typography>
      )}
      {returnUrl !== '/owner' && (
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Войдите, чтобы продолжить работу в защищённом разделе.
        </Typography>
      )}
      <Stack component="form" spacing={2} onSubmit={submit}>
        {error && <Typography role="alert">{error}</Typography>}
        <TextField
          label="Логин"
          name="login"
          value={login}
          onChange={(event) => setLogin(event.target.value)}
          autoComplete="username"
          required
          fullWidth
        />
        <TextField
          label="Пароль"
          name="password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          required
          fullWidth
        />
        <Button
          type="submit"
          variant="contained"
          disabled={submitting}
          sx={{ alignSelf: 'flex-start' }}
        >
          {submitting ? 'Вход…' : 'Войти'}
        </Button>
      </Stack>
    </Container>
  )
}
