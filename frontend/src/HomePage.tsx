import {
  Alert,
  Button,
  Card,
  CardActions,
  CardContent,
  Container,
  Stack,
  Typography,
} from '@mui/material'
import type { MeetingType } from './meetingTypes'

interface HomePageProps {
  meetingTypes: MeetingType[]
  notice?: string
  onSelectMeetingType: (id: string) => void
}

export default function HomePage({
  meetingTypes,
  notice,
  onSelectMeetingType,
}: HomePageProps) {
  return (
    <Container component="main" maxWidth="md" sx={{ py: 6 }}>
      <Typography component="h1" variant="h3" gutterBottom>
        Календарь звонков
      </Typography>
      <Typography color="text.secondary">
        Выберите тип встречи и удобное время для звонка. Регистрация не
        требуется.
      </Typography>
      <Typography color="text.secondary">
        Доступны слоты на ближайшие 14 дней.
      </Typography>
      {notice && (
        <Alert severity="info" sx={{ mt: 3 }}>
          {notice}
        </Alert>
      )}
      {meetingTypes.length === 0 ? (
        <Typography sx={{ mt: 4 }}>
          Сейчас нет доступных типов встреч
        </Typography>
      ) : (
        <Stack component="section" spacing={2} sx={{ mt: 4 }}>
          {meetingTypes.map((meetingType) => (
            <Card component="article" key={meetingType.id} variant="outlined">
              <CardContent>
                <Typography component="h2" variant="h5" gutterBottom>
                  {meetingType.name}
                </Typography>
                <Typography color="text.secondary" sx={{ mb: 2 }}>
                  {meetingType.description}
                </Typography>
                <Typography variant="body2">
                  {meetingType.durationMinutes} минут
                </Typography>
              </CardContent>
              <CardActions sx={{ px: 2, pb: 2 }}>
                <Button
                  variant="contained"
                  disabled={!meetingType.hasAvailableSlots}
                  onClick={() => onSelectMeetingType(meetingType.id)}
                >
                  {meetingType.hasAvailableSlots
                    ? 'Выбрать время'
                    : 'Нет свободного времени'}
                </Button>
              </CardActions>
            </Card>
          ))}
        </Stack>
      )}
    </Container>
  )
}
