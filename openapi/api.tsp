import "@typespec/http";

using Http;

@service(#{ title: "Call Calendar" })
@server("http://localhost:3000", "Local development")
@server("/", "Same-origin production")
namespace CallCalendar;

model Health {
  status: string;
}

enum ErrorCode {
  MALFORMED_JSON,
  INVALID_REQUEST,
  INVALID_CREDENTIALS,
  UNAUTHENTICATED,
  CSRF_INVALID,
  INVALID_CURRENT_PASSWORD,
  MEETING_TYPE_NOT_FOUND,
  CONFIRMATION_NOT_FOUND,
  NOT_FOUND,
  MEETING_TYPE_UNAVAILABLE,
  MEETING_TYPE_CHANGED,
  SLOT_CONFLICT,
  SLOT_UNAVAILABLE,
  IDEMPOTENCY_KEY_CONFLICT,
  MEETING_TYPE_HAS_BOOKINGS,
  VALIDATION_ERROR,
  SLOT_INVALID,
  INVALID_CURSOR,
  PAYLOAD_TOO_LARGE,
  UNSUPPORTED_MEDIA_TYPE,
  RATE_LIMITED,
  INTERNAL_ERROR,
  TEMPORARY_UNAVAILABLE,
}

model FieldError {
  @minLength(1)
  field: string;

  @minLength(1)
  message: string;
}

model ErrorDetails {
  code: ErrorCode;

  @minLength(1)
  message: string;

  fieldErrors?: FieldError[];
}

model ErrorResponse {
  error: ErrorDetails;
}

model HealthResponse {
  @statusCode statusCode: 200;
  @body body: Health;
}

model HealthErrorResponse {
  @statusCode statusCode: 500;
  @body body: ErrorResponse;
}

model PublicMeetingType {
  @format("uuid")
  id: string;

  @minLength(1)
  @maxLength(100)
  name: string;

  @minLength(1)
  @maxLength(2000)
  description: string;

  @minValue(5)
  @maxValue(480)
  durationMinutes: int32;

  createdAt: utcDateTime;
  hasAvailableSlots: boolean;
}

model MeetingTypeCollection {
  items: PublicMeetingType[];
}

enum MeetingTypeStatus {
  active,
  archived,
}

model OwnerMeetingType {
  @format("uuid")
  id: string;

  @minLength(1)
  @maxLength(100)
  name: string;

  @minLength(1)
  @maxLength(2000)
  description: string;

  @minValue(5)
  @maxValue(480)
  durationMinutes: int32;

  status: MeetingTypeStatus;
  createdAt: utcDateTime;
}

model OwnerMeetingTypeCollection {
  items: OwnerMeetingType[];
}

model CreateOwnerMeetingType {
  @minLength(1)
  @maxLength(100)
  name: string;

  @minLength(1)
  @maxLength(2000)
  description: string;

  @minValue(5)
  @maxValue(480)
  durationMinutes: int32;
}

model UpdateOwnerMeetingType {
  @minLength(1)
  @maxLength(100)
  name?: string;

  @minLength(1)
  @maxLength(2000)
  description?: string;

  @minValue(5)
  @maxValue(480)
  durationMinutes?: int32;
}

model CreatedOwnerMeetingTypeResponse {
  @statusCode statusCode: 201;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: OwnerMeetingType;
}

model OwnerMeetingTypeResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: OwnerMeetingType;
}

model DeletedOwnerMeetingTypeResponse {
  @statusCode statusCode: 204;
  @header("Cache-Control") cacheControl: "no-store";
}

model OwnerMeetingTypeCollectionResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: OwnerMeetingTypeCollection;
}

model MeetingTypeCollectionResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: MeetingTypeCollection;
}

model PublicMeetingTypeResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: PublicMeetingType;
}

model Slot {
  startAt: utcDateTime;
  endAt: utcDateTime;
}

model SlotDay {
  @pattern("^\\d{4}-\\d{2}-\\d{2}$")
  date: string;

  slots: Slot[];
}

model SlotWindow {
  startAt: utcDateTime;
  endAt: utcDateTime;
}

model AvailableSlots {
  @minLength(1)
  timeZone: string;

  window: SlotWindow;
  days: SlotDay[];
}

model AvailableSlotsResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: AvailableSlots;
}

model GuestInput {
  @minLength(1)
  @maxLength(100)
  name: string;

  @minLength(1)
  phone: string;

  @maxLength(254)
  email?: string | null;

  @maxLength(1000)
  comment?: string | null;

  @maxLength(200)
  topic?: string | null;
}

model MeetingTypeSnapshot {
  @minLength(1)
  @maxLength(100)
  name: string;

  @minLength(1)
  @maxLength(2000)
  description: string;

  @minValue(5)
  @maxValue(480)
  durationMinutes: int32;
}

model PublicBooking {
  meetingType: MeetingTypeSnapshot;
  startAt: utcDateTime;
  endAt: utcDateTime;
  status: "confirmed";
}

model CreateBooking {
  @format("uuid")
  meetingTypeId: string;

  startAt: utcDateTime;

  @minValue(5)
  @maxValue(480)
  expectedDurationMinutes: int32;

  guest: GuestInput;
}

model BookingConfirmation {
  booking: PublicBooking;

  @minLength(43)
  @maxLength(43)
  confirmationToken: string;
}

enum OwnerBookingView {
  upcoming,
  past,
}

model OwnerBookingMeetingType {
  @format("uuid")
  id: string;

  status: MeetingTypeStatus;
}

model OwnerGuest {
  @minLength(1)
  @maxLength(100)
  name: string;

  @minLength(1)
  phone: string;

  @maxLength(254)
  email: string | null;

  @maxLength(1000)
  comment: string | null;

  @maxLength(200)
  topic: string | null;
}

model OwnerBooking {
  @format("uuid")
  id: string;

  meetingType: OwnerBookingMeetingType;
  meetingTypeSnapshot: MeetingTypeSnapshot;
  guest: OwnerGuest;
  startAt: utcDateTime;
  endAt: utcDateTime;
  createdAt: utcDateTime;
  status: "confirmed";
}

model OwnerBookingCollection {
  items: OwnerBooking[];
  nextCursor: string | null;
}

model OwnerBookingCollectionResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: OwnerBookingCollection;
}

model CreatedBookingResponse {
  @statusCode statusCode: 201;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: BookingConfirmation;
}

model ReplayedBookingResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: BookingConfirmation;
}

model PublicBookingResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: PublicBooking;
}

model BadRequestResponse {
  @statusCode statusCode: 400;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: ErrorResponse;
}

model PayloadTooLargeResponse {
  @statusCode statusCode: 413;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: ErrorResponse;
}

model UnsupportedMediaTypeResponse {
  @statusCode statusCode: 415;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: ErrorResponse;
}

model InternalErrorResponse {
  @statusCode statusCode: 500;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: ErrorResponse;
}

model TemporaryUnavailableResponse {
  @statusCode statusCode: 503;
  @header("Cache-Control") cacheControl: "no-store";
  @header("Retry-After") retryAfter: int32;
  @body body: ErrorResponse;
}

model ValidationErrorResponse {
  @statusCode statusCode: 422;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: ErrorResponse;
}

model OwnerCredentials {
  @minLength(1)
  @maxLength(254)
  login: string;

  @minLength(1)
  @maxLength(128)
  password: string;
}

model OwnerPasswordChange {
  @minLength(1)
  @maxLength(128)
  currentPassword: string;

  @minLength(12)
  @maxLength(128)
  newPassword: string;
}

model OwnerPassword {
  @pattern("^[a-f0-9]{64}$")
  csrfToken: string;
}

model OwnerSession {
  @minLength(1)
  login: string;

  @pattern("^[a-f0-9]{64}$")
  csrfToken: string;
}

model OwnerSessionResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: OwnerSession;
}

model OwnerLoginResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @header("Set-Cookie") setCookie: string;
  @body body: OwnerSession;
}

model OwnerPasswordResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @header("Set-Cookie") setCookie: string;
  @body body: OwnerPassword;
}

model OwnerLogoutResponse {
  @statusCode statusCode: 204;
  @header("Cache-Control") cacheControl: "no-store";
  @header("Set-Cookie") setCookie: string;
}

model UnauthorizedResponse {
  @statusCode statusCode: 401;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: ErrorResponse;
}

model ForbiddenResponse {
  @statusCode statusCode: 403;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: ErrorResponse;
}

model NotFoundResponse {
  @statusCode statusCode: 404;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: ErrorResponse;
}

model ConflictResponse {
  @statusCode statusCode: 409;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: ErrorResponse;
}

model RateLimitedResponse {
  @statusCode statusCode: 429;
  @header("Cache-Control") cacheControl: "no-store";
  @header("Retry-After") retryAfter: int32;
  @body body: ErrorResponse;
}

model WeeklyWorkingHoursInput {
  @minValue(0)
  @maxValue(6)
  weekday: int32;

  @minValue(0)
  @maxValue(1439)
  startMinute: int32;

  @minValue(1)
  @maxValue(1440)
  endMinute: int32;
}

model WeeklyWorkingHours extends WeeklyWorkingHoursInput {
  @format("uuid")
  id: string;
}

model UnavailabilityPeriodInput {
  startAt: utcDateTime;
  endAt: utcDateTime;
}

model UnavailabilityPeriod extends UnavailabilityPeriodInput {
  @format("uuid")
  id: string;
}

model AvailabilityInput {
  @minLength(1)
  timeZone: string;

  weeklyWorkingHours: WeeklyWorkingHoursInput[];
  unavailabilityPeriods: UnavailabilityPeriodInput[];
}

model Availability {
  @minLength(1)
  timeZone: string;

  weeklyWorkingHours: WeeklyWorkingHours[];
  unavailabilityPeriods: UnavailabilityPeriod[];
}

model AvailabilityResponse {
  @statusCode statusCode: 200;
  @header("Cache-Control") cacheControl: "no-store";
  @body body: Availability;
}

@get
@route("/api/owner/bookings")
op listOwnerBookings(
  @query view?: OwnerBookingView,
  @query @minLength(1) cursor?: string,
):
  | OwnerBookingCollectionResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ValidationErrorResponse
  | InternalErrorResponse;

@get
@route("/api/owner/availability")
op getOwnerAvailability():
  | AvailabilityResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | InternalErrorResponse;

@put
@route("/api/owner/availability")
op replaceOwnerAvailability(
  @header("Origin") origin: string,
  @header("X-CSRF-Token") csrfToken: string,
  @body body: AvailabilityInput,
):
  | AvailabilityResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ForbiddenResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | ValidationErrorResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;

@post
@route("/api/owner/session")
op createOwnerSession(
  @header("Origin") origin: string,
  @body body: OwnerCredentials,
):
  | OwnerLoginResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ForbiddenResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | RateLimitedResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;

@get
@route("/api/owner/session")
op getOwnerSession():
  | OwnerSessionResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | InternalErrorResponse;

@delete
@route("/api/owner/session")
op deleteOwnerSession(
  @header("Origin") origin: string,
  @header("X-CSRF-Token") csrfToken: string,
):
  | OwnerLogoutResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ForbiddenResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;

@put
@route("/api/owner/password")
op updateOwnerPassword(
  @header("Origin") origin: string,
  @header("X-CSRF-Token") csrfToken: string,
  @body body: OwnerPasswordChange,
):
  | OwnerPasswordResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ForbiddenResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | ValidationErrorResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;

@get
@route("/health")
op health(): HealthResponse | HealthErrorResponse;

@get
@route("/api/meeting-types")
op listMeetingTypes():
  | MeetingTypeCollectionResponse
  | BadRequestResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | InternalErrorResponse;

@get
@route("/api/meeting-types/{meetingTypeId}")
op getMeetingType(@path @format("uuid") meetingTypeId: string):
  | PublicMeetingTypeResponse
  | BadRequestResponse
  | NotFoundResponse
  | ConflictResponse
  | InternalErrorResponse;

@get
@route("/api/meeting-types/{meetingTypeId}/slots")
op getMeetingTypeSlots(
  @path @format("uuid") meetingTypeId: string,
  @query @minLength(1) timeZone: string,
):
  | AvailableSlotsResponse
  | BadRequestResponse
  | NotFoundResponse
  | ConflictResponse
  | ValidationErrorResponse
  | InternalErrorResponse;

@post
@route("/api/bookings")
op createBooking(
  @header("Idempotency-Key") @minLength(1) @maxLength(255) @pattern("^[!-~]{1,255}$") idempotencyKey: string,
  @body body: CreateBooking,
):
  | CreatedBookingResponse
  | ReplayedBookingResponse
  | BadRequestResponse
  | NotFoundResponse
  | ConflictResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | ValidationErrorResponse
  | RateLimitedResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;

@get
@route("/api/confirmations/{token}")
op getConfirmation(@path token: string):
  | PublicBookingResponse
  | BadRequestResponse
  | NotFoundResponse
  | InternalErrorResponse;

@get
@route("/api/owner/meeting-types")
op listOwnerMeetingTypes(@query status?: MeetingTypeStatus):
  | OwnerMeetingTypeCollectionResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | InternalErrorResponse;

@get
@route("/api/owner/meeting-types/{id}")
op getOwnerMeetingType(@path @format("uuid") id: string):
  | OwnerMeetingTypeResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | NotFoundResponse
  | InternalErrorResponse;

@patch
@route("/api/owner/meeting-types/{id}")
op updateOwnerMeetingType(
  @path @format("uuid") id: string,
  @header("Origin") origin: string,
  @header("X-CSRF-Token") csrfToken: string,
  @body body: UpdateOwnerMeetingType,
):
  | OwnerMeetingTypeResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ForbiddenResponse
  | NotFoundResponse
  | ConflictResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | ValidationErrorResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;

@delete
@route("/api/owner/meeting-types/{id}")
op deleteOwnerMeetingType(
  @path @format("uuid") id: string,
  @header("Origin") origin: string,
  @header("X-CSRF-Token") csrfToken: string,
):
  | DeletedOwnerMeetingTypeResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ForbiddenResponse
  | NotFoundResponse
  | ConflictResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;

@post
@route("/api/owner/meeting-types/{id}/archive")
op archiveOwnerMeetingType(
  @path @format("uuid") id: string,
  @header("Origin") origin: string,
  @header("X-CSRF-Token") csrfToken: string,
):
  | OwnerMeetingTypeResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ForbiddenResponse
  | NotFoundResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;

@post
@route("/api/owner/meeting-types/{id}/restore")
op restoreOwnerMeetingType(
  @path @format("uuid") id: string,
  @header("Origin") origin: string,
  @header("X-CSRF-Token") csrfToken: string,
):
  | OwnerMeetingTypeResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ForbiddenResponse
  | NotFoundResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;

@post
@route("/api/owner/meeting-types")
op createOwnerMeetingType(
  @header("Origin") origin: string,
  @header("X-CSRF-Token") csrfToken: string,
  @body body: CreateOwnerMeetingType,
):
  | CreatedOwnerMeetingTypeResponse
  | BadRequestResponse
  | UnauthorizedResponse
  | ForbiddenResponse
  | PayloadTooLargeResponse
  | UnsupportedMediaTypeResponse
  | ValidationErrorResponse
  | InternalErrorResponse
  | TemporaryUnavailableResponse;
