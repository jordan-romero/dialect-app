import React, { useEffect, useRef, useState } from 'react'
import {
  Badge,
  Box,
  Button,
  HStack,
  Text,
  Tooltip,
  useToast,
} from '@chakra-ui/react'
import { MdMic, MdStop } from 'react-icons/md'
import {
  useMicPermission,
  isPermissionError,
  MIC_BLOCKED_TEXT,
  MIC_SKIP_TEXT,
} from './useMicPermission'
import { useUnsavedWork } from './useExerciseDraft'

// Record-yourself control with playback: the learner records, listens back,
// and can re-record. Recordings stay in the browser (object URLs) — they are
// practice, never uploaded or saved.

interface VoiceRecorderProps {
  /** Called with true once a recording exists, so the parent can gate Next. */
  onRecordedChange?: (hasRecording: boolean) => void
  /** Read-only (e.g. a completed quiz): no recording controls. */
  isDisabled?: boolean
  /** A recording was made in an earlier visit; it isn't kept, but say so. */
  wasRecorded?: boolean
  /**
   * Called when the learner can't record (microphone blocked or missing), so
   * the parent can let them continue without a recording.
   */
  onCannotRecord?: () => void
}

const VoiceRecorder: React.FC<VoiceRecorderProps> = ({
  onRecordedChange,
  isDisabled,
  wasRecorded,
  onCannotRecord,
}) => {
  const [isRecording, setIsRecording] = useState(false)
  const [url, setUrl] = useState<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<BlobPart[]>([])
  const urlRef = useRef<string | null>(null)
  const toast = useToast()
  const mic = useMicPermission()
  // Recordings are never kept, so one on screen is work a reload would lose.
  useUnsavedWork(!isDisabled && (isRecording || !!url))

  // Recording is practice: once the mic is blocked or missing, let the
  // parent unlock Next. The ref keeps an inline callback from re-firing this.
  const onCannotRecordRef = useRef(onCannotRecord)
  onCannotRecordRef.current = onCannotRecord
  useEffect(() => {
    if (mic.cannotRecord && !isDisabled) onCannotRecordRef.current?.()
  }, [mic.cannotRecord, isDisabled])

  // Stop the mic and free the blob when the control goes away.
  useEffect(
    () => () => {
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    },
    [],
  )

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        })
        const next = URL.createObjectURL(blob)
        if (urlRef.current) URL.revokeObjectURL(urlRef.current)
        urlRef.current = next
        setUrl(next)
        onRecordedChange?.(true)
        stream.getTracks().forEach((t) => t.stop())
      }
      recorderRef.current = recorder
      recorder.start()
      setIsRecording(true)
    } catch (e) {
      console.error('Microphone error:', e)
      if (isPermissionError(e)) {
        // The disabled button's tooltip explains it from here on.
        mic.markDenied()
        return
      }
      mic.markFailed()
      toast({
        title: 'Microphone unavailable',
        description:
          'Your microphone could not be used. You can continue without recording.',
        status: 'warning',
        duration: 4000,
        isClosable: true,
      })
    }
  }

  const stop = () => {
    recorderRef.current?.stop()
    setIsRecording(false)
  }

  if (isDisabled) {
    return wasRecorded ? (
      <Text fontSize="sm" color="text.muted">
        ✓ Recorded
      </Text>
    ) : null
  }

  return (
    <Box width="100%">
      <HStack spacing={3} flexWrap="wrap">
        {!isRecording ? (
          <Tooltip
            label={MIC_BLOCKED_TEXT}
            isDisabled={!mic.isBlocked}
            shouldWrapChildren
            hasArrow
          >
            <Button
              leftIcon={<MdMic />}
              onClick={start}
              colorScheme="red"
              variant="outline"
              isDisabled={mic.isBlocked}
            >
              {url ? 'Record again' : 'Record yourself'}
            </Button>
          </Tooltip>
        ) : (
          <Button leftIcon={<MdStop />} onClick={stop} colorScheme="red">
            Stop recording
          </Button>
        )}
        {isRecording && (
          <Badge colorScheme="red" alignSelf="center">
            ● Recording…
          </Badge>
        )}
      </HStack>
      {mic.cannotRecord && !url && (
        <Text fontSize="sm" color="text.muted" mt={2}>
          {MIC_SKIP_TEXT}
        </Text>
      )}
      {url && (
        <Box mt={3}>
          <Text fontSize="sm" fontWeight="bold" mb={1}>
            Your recording:
          </Text>
          {/* key reloads the player when the recording is replaced */}
          <audio
            key={url}
            controls
            src={url}
            style={{ width: '100%', maxWidth: 420 }}
          />
          <Text fontSize="xs" color="text.muted" mt={1}>
            Listen to yourself, then play the original audio again to compare.
          </Text>
        </Box>
      )}
    </Box>
  )
}

export default VoiceRecorder
