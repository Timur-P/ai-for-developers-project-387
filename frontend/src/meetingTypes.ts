import type { components } from './client/api'

export type MeetingType = components['schemas']['PublicMeetingType']
export type OwnerMeetingType = components['schemas']['OwnerMeetingType']
export type OwnerMeetingTypeInput =
  components['schemas']['CreateOwnerMeetingType']
export type OwnerMeetingTypeUpdate =
  components['schemas']['UpdateOwnerMeetingType']
