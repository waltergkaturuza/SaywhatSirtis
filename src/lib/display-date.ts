const TIME_ZONE = 'Africa/Harare'

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const dayMonthFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
})

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function toDate(value: unknown) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  const text = String(value ?? '').trim()
  if (!text) return null
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (dateOnly) {
    return new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12))
  }
  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDisplayDate(value: unknown) {
  const date = toDate(value)
  return date ? dateFormatter.format(date) : ''
}

export function formatDisplayDateTime(value: unknown) {
  const date = toDate(value)
  return date ? dateTimeFormatter.format(date) : ''
}

export function formatDisplayDayMonth(value: unknown) {
  const date = toDate(value)
  return date ? dayMonthFormatter.format(date) : ''
}

export function formatDisplayTime(value: unknown) {
  const date = toDate(value)
  return date ? timeFormatter.format(date) : ''
}
