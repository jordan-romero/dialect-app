import { useCallback, useEffect, useState } from 'react'

export type MicPermission = 'granted' | 'prompt' | 'denied' | 'unknown'

// Shown on the disabled Record button while the microphone is blocked.
export const MIC_BLOCKED_TEXT =
  'Recording is off because microphone access is blocked. Allow the microphone for this site (click the icon at the left of the address bar), then try again.'

/**
 * The browser's microphone permission for this site, kept up to date if the
 * learner changes it. Browsers without the Permissions API for the microphone
 * report 'unknown' until a recording attempt is refused, which `markDenied`
 * records. Recording buttons disable themselves while it is 'denied'.
 */
export const useMicPermission = () => {
  const [state, setState] = useState<MicPermission>('unknown')

  useEffect(() => {
    let status: PermissionStatus | null = null
    let cancelled = false
    const update = () => {
      if (status && !cancelled) setState(status.state as MicPermission)
    }
    navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((s) => {
        status = s
        update()
        s.addEventListener('change', update)
      })
      .catch(() => {
        /* not supported (e.g. older Firefox): stay 'unknown' */
      })
    return () => {
      cancelled = true
      status?.removeEventListener('change', update)
    }
  }, [])

  // getUserMedia was refused: treat the mic as blocked from now on.
  const markDenied = useCallback(() => setState('denied'), [])

  return { state, isBlocked: state === 'denied', markDenied }
}

/** True when getUserMedia failed because permission was refused. */
export const isPermissionError = (e: unknown): boolean =>
  e instanceof DOMException &&
  (e.name === 'NotAllowedError' || e.name === 'SecurityError')
