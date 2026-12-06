import React, { useState, useEffect, useRef } from 'react'
import {
  Box,
  Button,
  Collapse,
  HStack,
  Text,
  VStack,
  Badge,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  useDisclosure,
  useToast,
  Tooltip,
} from '@chakra-ui/react'
import {
  MdMic,
  MdStop,
  MdExpandMore,
  MdExpandLess,
  MdPlayArrow,
} from 'react-icons/md'
import QuizNavigation from './QuizNavigation'
import QuizSkeleton from './QuizSkeleton'
import { renderRich, renderUnderlined } from './UnderlineMarkup'
import InstructionsBox from './InstructionsBox'
import { useUnsavedWork } from './useExerciseDraft'
import {
  useMicPermission,
  isPermissionError,
  MIC_BLOCKED_TEXT,
  MIC_SKIP_TEXT,
} from './useMicPermission'

/**
 * Renders a transcription with `{...}` marking the RP sound the clip teaches,
 * in the same purple as the RP column of the lexical set table:
 *
 *   "d͡ʒ{ɒ}n" -> d͡ʒ<purple>ɒ</purple>n
 *
 * Same brace convention as UnderlineMarkup; text with no markers passes through.
 */
const renderRpHighlights = (text: string): React.ReactNode => {
  if (!text.includes('{')) return text

  return text.split(/(\{[^{}]*\})/g).map((part, i) =>
    part.startsWith('{') && part.endsWith('}') ? (
      <Text as="span" key={i} color="brand.purple">
        {part.slice(1, -1)}
      </Text>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    ),
  )
}

interface LexicalSet {
  name: string
  ga: string
  rp: string
}
interface Item {
  n: number
  // An item carries either the lexical set table (with an optional note) or a
  // titled question that stands in for it, with an optional callout boxed
  // below the question.
  lexicalSets?: LexicalSet[]
  note?: string
  // Footnotes keyed to asterisks on the set names ("B{A}TH*"), shown as written.
  notes?: string[]
  title?: string
  question?: string
  callout?: string
  sentence: string
  ipa: string
  audioUrl: string
}
interface RepeatAfterMeData {
  id: number
  lessonId: number
  quizType: string
  instructions: string
  questions: Array<{ id: number; text: string }>
  items: Item[]
}

interface Props {
  lessonId: number
  quizIndex: number
  onComplete: () => void
}

export const RepeatAfterMeExercise: React.FC<Props> = ({
  lessonId,
  onComplete,
}) => {
  const [data, setData] = useState<RepeatAfterMeData | null>(null)
  const [index, setIndex] = useState(0)
  const [isCompleted, setIsCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  // Recorded playback per item (object URLs; practice only, not persisted).
  const [recordings, setRecordings] = useState<Record<number, string>>({})

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<BlobPart[]>([])
  const toast = useToast()
  const mic = useMicPermission()
  // Recordings are never kept, so any on screen are work a reload would lose.
  useUnsavedWork(isRecording || Object.keys(recordings).length > 0)

  useEffect(() => {
    fetch(`/api/repeatAfterMe?lessonId=${lessonId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: RepeatAfterMeData | null) => d && setData(d))
      .catch((e) => console.error('Error loading repeat-after-me:', e))
  }, [lessonId])

  // Completion is a simple marker (this is a practice drill, not graded).
  useEffect(() => {
    if (!data) return
    fetch(`/api/userQuizProgress?quizId=${data.id}&lessonId=${lessonId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setIsCompleted(d.isCompleted))
      .catch((e) => console.error('Error loading progress:', e))
  }, [data, lessonId])

  // Revoke object URLs on unmount so we don't leak blobs.
  useEffect(() => {
    return () => {
      Object.values(recordings).forEach((url) => URL.revokeObjectURL(url))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const item = data?.items[index]

  const playClip = () => {
    if (!item) return
    const audio = new Audio(item.audioUrl)
    audio.play().catch((e) => console.error('Audio play failed:', e))
  }

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      chunksRef.current = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
        const url = URL.createObjectURL(blob)
        setRecordings((prev) => {
          // Replace any previous recording for this item.
          if (prev[index]) URL.revokeObjectURL(prev[index])
          return { ...prev, [index]: url }
        })
        stream.getTracks().forEach((t) => t.stop())
      }
      mediaRecorderRef.current = recorder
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

  const stopRecording = () => {
    mediaRecorderRef.current?.stop()
    setIsRecording(false)
  }

  const goPrev = () => {
    if (isRecording) stopRecording()
    setIndex((i) => Math.max(0, i - 1))
  }

  const goNext = () => {
    if (isRecording) stopRecording()
    setIndex((i) => Math.min((data?.items.length ?? 1) - 1, i + 1))
  }

  const handleFinish = async () => {
    if (isRecording) stopRecording()
    if (!data) return
    if (!isCompleted) {
      setIsLoading(true)
      try {
        const res = await fetch('/api/submitQuiz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quizId: data.id,
            lessonId,
            answers: data.questions.map((q) => ({
              questionId: q.id,
              textAnswer: 'completed',
            })),
          }),
        })
        if (res.ok) setIsCompleted(true)
      } catch (e) {
        console.error('Error submitting repeat-after-me:', e)
      } finally {
        setIsLoading(false)
      }
    }
    onComplete()
  }

  if (!data) return <QuizSkeleton />
  if (!item) return <Text>No items found.</Text>

  return (
    <VStack spacing={5} align="stretch">
      <InstructionsBox collapsible text={data.instructions} />

      <Text fontSize="sm" color="text.muted">
        {index + 1} of {data.items.length}
      </Text>

      {/* Titled question that stands in for the lexical set table */}
      {(item.title || item.question) && (
        <Box
          p={5}
          borderRadius="lg"
          border="1px solid"
          borderColor="border.subtle"
          borderLeft="4px solid"
          borderLeftColor="brand.purple"
        >
          {item.title && (
            <Text fontSize="xl" fontWeight="bold" mb={3}>
              {item.title}
            </Text>
          )}
          {item.question && (
            <VStack spacing={3} align="stretch">
              {item.question.split('\n\n').map((para, i) => (
                <Text key={i} fontSize="lg" lineHeight="tall">
                  {renderRich(para)}
                </Text>
              ))}
            </VStack>
          )}
          {item.callout && (
            <Box bg="accent.subtle" borderRadius="md" p={4} mt={4}>
              <Text fontSize="md" lineHeight="tall">
                {renderRich(item.callout)}
              </Text>
            </Box>
          )}
        </Box>
      )}

      {/* Lexical set(s) and the GA → RP change */}
      {item.lexicalSets && (
        <Table size="sm" variant="simple" maxW="420px">
          <Thead>
            <Tr>
              <Th>Lexical Set</Th>
              <Th textAlign="center">GA</Th>
              <Th textAlign="center">RP</Th>
            </Tr>
          </Thead>
          <Tbody>
            {item.lexicalSets.map((s) => (
              <Tr key={s.name}>
                <Td fontWeight="bold">{renderUnderlined(s.name)}</Td>
                <Td textAlign="center" fontFamily="ipa" fontSize="lg">
                  {s.ga}
                </Td>
                <Td
                  textAlign="center"
                  fontFamily="ipa"
                  fontSize="lg"
                  color="brand.purple"
                >
                  {s.rp}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      {item.note && (
        <Text fontSize="sm" fontStyle="italic" color="text.muted">
          Note: {renderRich(item.note)}
        </Text>
      )}
      {item.notes && (
        <VStack spacing={1} align="stretch">
          {item.notes.map((n, i) => (
            <Text key={i} fontSize="sm" fontStyle="italic" color="text.muted">
              {renderRich(n)}
            </Text>
          ))}
        </VStack>
      )}

      {/* Sentence + transcription */}
      <Box>
        <Text fontSize="lg" mb={2}>
          “{item.sentence}”
        </Text>
        <Text
          fontFamily="ipa"
          fontSize="lg"
          fontWeight="bold"
          color="text.primary"
        >
          {renderRpHighlights(item.ipa)}
        </Text>
      </Box>

      {/* Listen + record */}
      <HStack spacing={3} flexWrap="wrap">
        <Button
          leftIcon={<MdPlayArrow />}
          onClick={playClip}
          variant="brandBold"
        >
          Play clip
        </Button>
        {!isRecording ? (
          <Tooltip
            label={MIC_BLOCKED_TEXT}
            isDisabled={!mic.isBlocked}
            shouldWrapChildren
            hasArrow
          >
            <Button
              leftIcon={<MdMic />}
              onClick={startRecording}
              colorScheme="red"
              variant="outline"
              isDisabled={mic.isBlocked}
            >
              Record yourself
            </Button>
          </Tooltip>
        ) : (
          <Button
            leftIcon={<MdStop />}
            onClick={stopRecording}
            colorScheme="red"
          >
            Stop recording
          </Button>
        )}
        {isRecording && (
          <Badge colorScheme="red" alignSelf="center">
            ● Recording…
          </Badge>
        )}
      </HStack>

      {mic.cannotRecord && !recordings[index] && (
        <Text fontSize="sm" color="text.muted">
          {MIC_SKIP_TEXT}
        </Text>
      )}

      {recordings[index] && (
        <Box>
          <Text fontSize="sm" fontWeight="bold" mb={1}>
            Your recording:
          </Text>
          {/* key forces the player to reload when the recording is replaced */}
          <audio
            key={recordings[index]}
            controls
            src={recordings[index]}
            style={{ width: '100%', maxWidth: 420 }}
          />
          <Text fontSize="xs" color="text.muted" mt={1}>
            Listen to yourself, then listen back to the provided audio to
            compare.
          </Text>
        </Box>
      )}

      <QuizNavigation
        currentQuestion={index + 1}
        totalQuestions={data.items.length}
        onPrevious={goPrev}
        onNext={goNext}
        onFinish={handleFinish}
        // Each item must be recorded before moving on, unless the learner
        // can't record (microphone blocked or missing): it's practice, so that
        // never strands them. Finishing the last one marks it complete, which
        // unlocks free review navigation.
        isNextDisabled={
          isLoading || isRecording || (!recordings[index] && !mic.cannotRecord)
        }
        isCompleted={isCompleted}
        disabledReason={
          isRecording
            ? 'Stop recording to continue'
            : 'Record yourself to continue'
        }
      />
    </VStack>
  )
}

export default RepeatAfterMeExercise
