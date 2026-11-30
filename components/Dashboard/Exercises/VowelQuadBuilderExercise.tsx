import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, Flex, Text, VStack } from '@chakra-ui/react'
import { MdPlayArrow } from 'react-icons/md'
import QuizNavigation from './QuizNavigation'
import QuizSkeleton from './QuizSkeleton'
import InstructionsBox from './InstructionsBox'
import VowelChart, { CHART_POSITIONS } from './VowelChart'
import { renderUnderlined } from './UnderlineMarkup'
import { useShuffledBank } from './shuffle'
import { fetchQuizProgress, postQuizAnswers } from './quizApi'
import { useExerciseDraft } from './useExerciseDraft'

// Module 6's Interactive Vowel Quadrilateral, reworked (Nov 2026 beta) to work
// like Module 7's builder: the learner builds the General American chart one
// vowel at a time. Each vowel is presented (symbol, sound, lexical set word);
// the learner clicks the empty position on the quadrilateral where it goes.
// The r-coloured vowels share positions with ə and ɜ, so they get their own
// boxes under the chart. Unused positions (e, o, ɔ, a, ɜ) stay as empty slots.

interface Props {
  lessonId: number
  quizIndex: number
  onComplete: () => void
}

type Item = {
  symbol: string
  audioUrl: string
  /** Lexical set word, e.g. "FL{EE}CE" ({…} = the underlined part). */
  example?: string
}

type QuizData = {
  id: number
  instructions: string
  questions: { id: number; text: string }[]
  items: Item[]
}

/** Positions outside the quadrilateral, for the r-coloured vowels. */
const RHOTIC_SLOTS: { id: string; label: string }[] = [
  // Labels as Krista worded them in the Nov 29 beta meeting.
  { id: 'ɚ', label: 'Mid-central unstressed rhotic (r-coloured)' },
  { id: 'ɝ', label: 'Mid-central stressed rhotic (r-coloured)' },
]
const ALL_SLOTS = [...CHART_POSITIONS, ...RHOTIC_SLOTS.map((s) => s.id)]

/** Which vowel sits in each position (keyed by the position's own symbol). */
type Placed = Record<string, string>

const VowelQuadBuilderExercise: React.FC<Props> = ({
  lessonId,
  onComplete,
}) => {
  const [data, setData] = useState<QuizData | null>(null)
  const [placed, setPlaced] = useState<Placed>({})
  const [isCompleted, setIsCompleted] = useState(false)
  const [progressLoaded, setProgressLoaded] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [flash, setFlash] = useState<string | null>(null)
  // Skipped vowels go to the back of the queue.
  const [skips, setSkips] = useState<string[]>([])

  useEffect(() => {
    let cancelled = false
    fetch('/api/vowelQuad')
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => !cancelled && setData(d))
      .catch((e) => console.error('Error loading vowel quadrilateral:', e))
    return () => {
      cancelled = true
    }
  }, [])

  // A completed chart comes back filled in and locked until "Try again".
  useEffect(() => {
    if (!data) return
    fetchQuizProgress(data.id, lessonId)
      .then((p) => {
        if (p?.isCompleted) {
          setIsCompleted(true)
          setPlaced(
            Object.fromEntries(data.items.map((i) => [i.symbol, i.symbol])),
          )
        }
      })
      .catch((e) => console.error('Error loading vowel quad progress:', e))
      .finally(() => setProgressLoaded(true))
  }, [data, lessonId])

  useExerciseDraft<Placed>({
    lessonId,
    quizId: data?.id,
    ready: progressLoaded,
    isCompleted,
    value: placed,
    isEmpty: (p) => Object.values(p).every((v) => !v),
    parse: (raw) => {
      if (!data || !raw || typeof raw !== 'object') return null
      const symbols = new Set(data.items.map((i) => i.symbol))
      const out: Placed = {}
      for (const [slot, sym] of Object.entries(
        raw as Record<string, unknown>,
      )) {
        if (
          ALL_SLOTS.includes(slot) &&
          typeof sym === 'string' &&
          symbols.has(sym)
        )
          out[slot] = sym
      }
      return out
    },
    onRestore: (p) => setPlaced(p),
  })

  // One vowel at a time, shuffled (the authored order follows the chart).
  const shuffled = useShuffledBank(data?.items, (i) => i.symbol)
  const queue = useMemo(() => {
    // A vowel stays up until it's in its right position.
    const left = shuffled
      .map((i) => i.symbol)
      .filter((sym) => placed[sym] !== sym)
    const last = skips.filter((sym) => left.includes(sym))
    return [...left.filter((sym) => !last.includes(sym)), ...last]
  }, [shuffled, placed, skips])
  const current = data?.items.find((i) => i.symbol === queue[0]) ?? null
  const total = data?.items.length ?? 0
  const allRight =
    !!data && data.items.every((i) => placed[i.symbol] === i.symbol)

  // One clip at a time; leaving or moving on stops it.
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const play = (url?: string) => {
    if (!url) return
    audioRef.current?.pause()
    const audio = new Audio(url)
    audioRef.current = audio
    audio.play().catch(() => {})
  }
  useEffect(() => () => audioRef.current?.pause(), [])

  // Same rules as the Blank Lexical Chart: a wrong position shows the vowel
  // in red and the same vowel stays up (clicking another position moves it);
  // the right position turns green and brings up the next vowel.
  const handleSlotClick = (slot: string) => {
    if (isCompleted || !current) return
    if (placed[slot] === slot) return // already right
    const symbol = current.symbol
    setPlaced((prev) => {
      const next = { ...prev }
      for (const [k, v] of Object.entries(next)) {
        if (v === symbol && k !== symbol) next[k] = ''
      }
      next[slot] = symbol
      return next
    })
    if (slot === symbol) setSkips((prev) => prev.filter((s) => s !== symbol))
    else {
      setFlash(slot)
      setTimeout(() => setFlash((f) => (f === slot ? null : f)), 700)
    }
  }

  const skip = () => {
    if (!current || queue.length < 2) return
    const sym = current.symbol
    setPlaced((prev) => {
      const next = { ...prev }
      for (const [k, v] of Object.entries(next)) {
        if (v === sym && k !== sym) next[k] = ''
      }
      return next
    })
    setSkips((prev) => [...prev.filter((s) => s !== sym), sym])
  }

  const handleFinish = async () => {
    if (!data) return
    if (!isCompleted) {
      setIsLoading(true)
      try {
        const ok = await postQuizAnswers({
          quizId: data.id,
          lessonId,
          answers: data.questions.map((q) => ({
            questionId: q.id,
            textAnswer: 'completed',
          })),
        })
        if (!ok) return
        setIsCompleted(true)
      } catch (e) {
        console.error('Error submitting vowel quadrilateral:', e)
        return
      } finally {
        setIsLoading(false)
      }
    }
    onComplete()
  }

  if (!data) return <QuizSkeleton />

  return (
    <VStack align="stretch" spacing={4}>
      <InstructionsBox text={data.instructions} />

      {/* The vowel to place, pinned while the learner scrolls the chart. */}
      {!isCompleted && (
        <Flex
          position="sticky"
          top={0}
          zIndex={2}
          align="center"
          justify="space-between"
          gap={4}
          wrap="wrap"
          px={4}
          py={3}
          bg="surface.card"
          borderWidth="1px"
          borderColor="border.subtle"
          borderRadius="lg"
          boxShadow="sm"
        >
          {current ? (
            <Flex align="center" gap={4} wrap="wrap">
              <Text fontWeight="bold" color="brand.iris">
                Place this vowel:
              </Text>
              <Flex
                align="center"
                justify="center"
                minW="64px"
                h="64px"
                px={3}
                borderWidth="2px"
                borderColor="brand.iris"
                borderRadius="md"
                bg="accent.subtle"
                fontFamily="ipa"
                className="ipa-text"
                fontSize="3xl"
                aria-live="polite"
              >
                {current.symbol}
              </Flex>
              <Button
                size="sm"
                leftIcon={<MdPlayArrow />}
                onClick={() => play(current.audioUrl)}
              >
                Play sound
              </Button>
              {current.example && (
                <Text fontSize="lg" color="text.muted">
                  as in{' '}
                  <Text as="span" fontWeight="bold" color="text.primary">
                    {renderUnderlined(current.example)}
                  </Text>
                </Text>
              )}
              <Text fontSize="sm" color="text.muted">
                {total - queue.length + 1} of {total}
              </Text>
            </Flex>
          ) : (
            <Text fontWeight="semibold">
              Every vowel is placed. Click Finish to complete the chart.
            </Text>
          )}
          {current && queue.length > 1 && (
            <Button size="sm" variant="brandGhost" onClick={skip}>
              Skip for now
            </Button>
          )}
        </Flex>
      )}

      <Flex
        direction={{ base: 'column', lg: 'row' }}
        align={{ base: 'stretch', lg: 'center' }}
        gap={4}
      >
        <Box flex="1" minW={0}>
          <VowelChart
            placed={placed}
            flash={flash}
            onSymbolClick={handleSlotClick}
            disabled={isCompleted}
          />
        </Box>

        {/* The r-coloured vowels share positions with ə and ɜ, so they get
          their own boxes, beside the chart so they're seen without
          scrolling. */}
        <Flex
          direction={{ base: 'row', lg: 'column' }}
          justify="center"
          gap={6}
          wrap="wrap"
          flexShrink={0}
          w={{ base: '100%', lg: '170px' }}
        >
          {RHOTIC_SLOTS.map(({ id, label }) => {
            const shown = placed[id] || ''
            const right = !!shown && shown === id
            const wrong = (!!shown && shown !== id) || flash === id
            return (
              <Flex key={id} direction="column" align="center" gap={1}>
                <Button
                  onClick={() => handleSlotClick(id)}
                  isDisabled={isCompleted}
                  minW="52px"
                  h="52px"
                  variant="outline"
                  fontFamily="ipa"
                  className="ipa-text"
                  fontSize="2xl"
                  color="gray.800"
                  bg={right ? 'green.100' : wrong ? 'red.100' : 'white'}
                  borderWidth={2}
                  borderStyle={shown ? 'solid' : 'dashed'}
                  borderColor={
                    right ? 'green.500' : wrong ? 'red.400' : '#B9B1EE'
                  }
                  aria-label={
                    shown
                      ? `${label}: holding ${shown}${
                          right ? ', correct' : ', incorrect'
                        }`
                      : `${label}: empty`
                  }
                >
                  {shown}
                </Button>
                <Text
                  fontSize="xs"
                  color="text.muted"
                  textAlign="center"
                  maxW="160px"
                >
                  {label}
                </Text>
              </Flex>
            )
          })}
        </Flex>
      </Flex>

      <Box>
        <QuizNavigation
          currentQuestion={1}
          totalQuestions={1}
          onPrevious={() => {}}
          onNext={() => {}}
          onFinish={handleFinish}
          isNextDisabled={!allRight || isLoading}
          isCompleted={isCompleted}
          disabledReason="Place every vowel in its correct position to finish."
        />
      </Box>
    </VStack>
  )
}

export default VowelQuadBuilderExercise
