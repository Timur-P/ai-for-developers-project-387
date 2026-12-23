import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Container, Typography } from '@mui/material'
import BookingPage from './BookingPage'
import ConfirmationPage from './ConfirmationPage'
import HomePage from './HomePage'
import LoginPage from './LoginPage'
import OwnerPage from './OwnerPage'
import { getMeetingType, getMeetingTypes, OwnerApiError } from './client'
import type { MeetingType } from './meetingTypes'
import { confirmNavigation } from './navigation'

function getSelectedMeetingTypeId() {
  if (window.location.pathname !== '/booking') {
    return undefined
  }

  return new URLSearchParams(window.location.search).get('type') ?? undefined
}

export default function App() {
  const [pathname, setPathname] = useState(window.location.pathname)
  const currentLocation = useRef(
    `${window.location.pathname}${window.location.search}${window.location.hash}`,
  )

  useEffect(() => {
    const syncWithLocation = (event: PopStateEvent) => {
      const approved = event.state?.navigationApproved === true
      if (!approved && !confirmNavigation()) {
        window.history.pushState({}, '', currentLocation.current)
        return
      }
      currentLocation.current = `${window.location.pathname}${window.location.search}${window.location.hash}`
      setPathname(window.location.pathname)
    }
    window.addEventListener('popstate', syncWithLocation)
    return () => window.removeEventListener('popstate', syncWithLocation)
  }, [])

  if (pathname === '/login') {
    return <LoginPage />
  }
  if (pathname === '/owner' || pathname.startsWith('/owner/')) {
    return <OwnerPage />
  }

  const confirmationMatch = pathname.match(
    /^\/confirmation\/([A-Za-z0-9_-]+)\/?$/,
  )
  if (confirmationMatch) {
    return (
      <ConfirmationPage
        token={confirmationMatch[1]}
        onBackToCatalog={() => {
          window.history.pushState({}, '', '/')
          currentLocation.current = '/'
          setPathname('/')
        }}
      />
    )
  }

  return <GuestApp />
}

function GuestApp() {
  const [selectedMeetingTypeId, setSelectedMeetingTypeId] = useState(
    getSelectedMeetingTypeId,
  )
  const [refreshedMeetingTypes, setRefreshedMeetingTypes] =
    useState<MeetingType[]>()
  const [catalogNotice, setCatalogNotice] = useState<string>()

  useEffect(() => {
    const syncWithLocation = () => {
      setSelectedMeetingTypeId(getSelectedMeetingTypeId())
    }

    window.addEventListener('popstate', syncWithLocation)
    return () => window.removeEventListener('popstate', syncWithLocation)
  }, [])

  const selectMeetingType = (id: string) => {
    setCatalogNotice(undefined)
    window.history.pushState({}, '', `/booking?type=${id}`)
    setSelectedMeetingTypeId(id)
  }
  const backToCatalog = (message?: string) => {
    setCatalogNotice(message)
    window.history.pushState({}, '', '/')
    setSelectedMeetingTypeId(undefined)
  }
  const refreshCatalog = () => {
    getMeetingTypes()
      .then(setRefreshedMeetingTypes)
      .catch(() => setRefreshedMeetingTypes(undefined))
  }

  if (selectedMeetingTypeId) {
    return (
      <BookingRoute
        key={selectedMeetingTypeId}
        meetingTypeId={selectedMeetingTypeId}
        onBackToCatalog={backToCatalog}
        onCatalogRefresh={refreshCatalog}
      />
    )
  }
  return (
    <GuestCatalog
      initialMeetingTypes={refreshedMeetingTypes}
      notice={catalogNotice}
      onSelectMeetingType={selectMeetingType}
    />
  )
}

interface GuestCatalogProps {
  initialMeetingTypes?: MeetingType[]
  notice?: string
  onSelectMeetingType: (id: string) => void
}

function GuestCatalog({
  initialMeetingTypes,
  notice,
  onSelectMeetingType,
}: GuestCatalogProps) {
  const [meetingTypes, setMeetingTypes] = useState<MeetingType[] | undefined>(
    initialMeetingTypes,
  )
  const skipInitialLoad = useRef(initialMeetingTypes !== undefined)
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    if (skipInitialLoad.current) {
      skipInitialLoad.current = false
      return
    }
    let active = true

    getMeetingTypes()
      .then((items) => {
        if (active) {
          setMeetingTypes(items)
        }
      })
      .catch(() => {
        if (active) {
          setLoadError(true)
        }
      })

    return () => {
      active = false
    }
  }, [loadAttempt])

  useEffect(() => {
    const reload = () => {
      if (document.visibilityState !== 'visible') return
      setMeetingTypes(undefined)
      setLoadError(false)
      setLoadAttempt((attempt) => attempt + 1)
    }
    document.addEventListener('visibilitychange', reload)
    return () => document.removeEventListener('visibilitychange', reload)
  }, [])

  const retryLoad = () => {
    setMeetingTypes(undefined)
    setLoadError(false)
    setLoadAttempt((attempt) => attempt + 1)
  }

  if (loadError) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 6 }}>
        <Typography component="h1" variant="h3" gutterBottom>
          Календарь звонков
        </Typography>
        <Typography role="alert">Не удалось загрузить типы встреч</Typography>
        <Button variant="outlined" onClick={retryLoad} sx={{ mt: 2 }}>
          Повторить
        </Button>
      </Container>
    )
  }

  if (!meetingTypes) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 6 }}>
        <Typography component="h1" variant="h3" gutterBottom>
          Календарь звонков
        </Typography>
        <Typography>Загрузка типов встреч…</Typography>
      </Container>
    )
  }

  return (
    <HomePage
      meetingTypes={meetingTypes}
      notice={notice}
      onSelectMeetingType={onSelectMeetingType}
    />
  )
}

interface BookingRouteProps {
  meetingTypeId: string
  onBackToCatalog: (message?: string) => void
  onCatalogRefresh: () => void
}

function BookingRoute({
  meetingTypeId,
  onBackToCatalog,
  onCatalogRefresh,
}: BookingRouteProps) {
  const [meetingType, setMeetingType] = useState<MeetingType>()
  const [loadError, setLoadError] = useState(false)
  const [unavailableMessage, setUnavailableMessage] = useState<string>()
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    let active = true
    getMeetingType(meetingTypeId)
      .then((result) => {
        if (active) setMeetingType(result)
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof OwnerApiError && error.status === 404) {
          setUnavailableMessage('Тип встречи не найден')
        } else if (error instanceof OwnerApiError && error.status === 409) {
          setUnavailableMessage('Этот тип встречи больше недоступен для записи')
        } else {
          setLoadError(true)
        }
      })
    return () => {
      active = false
    }
  }, [loadAttempt, meetingTypeId])

  useEffect(() => {
    const reload = () => {
      if (document.visibilityState === 'visible') {
        setLoadError(false)
        setUnavailableMessage(undefined)
        setLoadAttempt((attempt) => attempt + 1)
      }
    }
    document.addEventListener('visibilitychange', reload)
    return () => document.removeEventListener('visibilitychange', reload)
  }, [])

  if (unavailableMessage) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 6 }}>
        <Alert severity="info">{unavailableMessage}</Alert>
        <Button onClick={() => onBackToCatalog()} sx={{ mt: 2 }}>
          В каталог
        </Button>
      </Container>
    )
  }

  if (loadError) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 6 }}>
        <Alert severity="error">Не удалось загрузить тип встречи</Alert>
        <Button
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
      <Container component="main" maxWidth="md" sx={{ py: 6 }}>
        <Typography>Загрузка типа встречи…</Typography>
      </Container>
    )
  }

  return (
    <BookingPage
      meetingType={meetingType}
      onBackToCatalog={onBackToCatalog}
      onCatalogRefresh={onCatalogRefresh}
    />
  )
}
