import React, { useState, useEffect, useRef } from 'react'
import { renderUnderlined } from './UnderlineMarkup'
import { Box, Text, Grid, Flex, Progress } from '@chakra-ui/react'
import useQuiz from './utils'
import QuizNavigation from './QuizNavigation'
import QuizSkeleton from './QuizSkeleton'
import { IPAKeyboard } from '../../Community/IPAKeyboard'
import { BANK_TITLE } from './bank'
import InstructionsBox from './InstructionsBox'
import { useExerciseDraft } from './useExerciseDraft'

/** Picks ({optionId: symbol}), the shuffled word order (option ids) and how
 *  far through it the learner is. The order is kept because the deck is
 *  reshuffled on every visit and the position only means something in it. */
interface SymbolDraft {
  answers: Record<string, string>
  order: string[]
  index: number
}

interface SymbolExerciseProps {
  lessonId: number
  quizIndex: number
  onComplete: () => void
}

/** How long a correct answer stays green before the next word becomes active.
 *  Short enough to read as a flash rather than a wait — the previous three
 *  seconds made a 56-word exercise feel like it had stalled. */
const FLASH_MS = 550

/** Bank order for the diphthong & triphthong exercise (Module 7): diphthongs
 *  first, aʊ̆ right after aɪ̆, then triphthongs led by aɪ̆ə̆. Exact strings as
 *  authored in seed-data (combining breve U+0306). */
const DIPHTHONG_BANK_ORDER = [
  'aɪ̆',
  'aʊ̆',
  'eɪ̆',
  'ɔɪ̆',
  'ɪ̆u',
  'oʊ̆',
  'ɑɚ̆',
  'ɛɚ̆',
  'ɪɚ̆',
  'ɔɚ̆',
  'ʊɚ̆',
  'aɪ̆ə̆',
  'aɪ̆ɚ̆',
  'aʊ̆ɚ̆',
  'ɔɪ̆ɚ̆',
  'ɪ̆ʊɚ̆',
  'ɛɪ̆ɚ̆',
  'oʊ̆ɚ̆',
]

const SymbolExercise: React.FC<SymbolExerciseProps> = ({
  lessonId,
  quizIndex,
  onComplete,
}) => {
  const { quizzes } = useQuiz(lessonId)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [shuffledAnswerOptions, setShuffledAnswerOptions] = useState<any[]>([])
  const [currentWordIndex, setCurrentWordIndex] = useState(0)
  /** null = awaiting an answer; set once the learner picks a symbol. */
  const [feedback, setFeedback] = useState<'correct' | 'wrong' | null>(null)
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [isCompleted, setIsCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  /** Saved progress has resolved — until then we render nothing, or the first
   *  word flashes before restore jumps the index to where the learner was. */
  const [progressLoaded, setProgressLoaded] = useState(false)
  /** Quiz the current word order was shuffled for, so it's shuffled once and
   *  never re-rolled mid-exercise by an incidental re-render. */
  const shuffledForQuizId = useRef<number | null>(null)
  /** The word list scrolls inside itself so the symbol bank can never leave the
   *  screen, and the active word is kept centred in it as the learner advances.
   *  (A sticky bank doesn't work here: an ancestor with `overflow: auto` that
   *  never scrolls becomes its containing block, so it scrolls away.) */
  const gridRef = useRef<HTMLDivElement | null>(null)
  const activeCellRef = useRef<HTMLDivElement | null>(null)

  // Match by `order` (not array index) so it stays correct if quiz ordering changes.
  const quizData = quizzes.find((q) => q.order === quizIndex)

  // All options across every question, each tagged with its correct symbol.
  const flattenOptions = (qd: typeof quizData) =>
    qd?.questions.flatMap((q) =>
      q.answerOptions.map((opt) => ({
        ...opt,
        correctSymbol: q.text, // The IPA symbol this option should match with
      })),
    ) ?? []

  useEffect(() => {
    if (!quizData?.id) return
    // `quizData` is recomputed by .find() on every render, so keying off the
    // object (or its questions array) re-ran this and reshuffled the deck
    // underneath the learner — the word would visibly flip.
    if (shuffledForQuizId.current === quizData.id) return
    shuffledForQuizId.current = quizData.id
    setShuffledAnswerOptions(shuffleArray(flattenOptions(quizData)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizData?.id])

  // Restore saved progress: if this quiz was completed, show every word as
  // answered (locked) until the learner clicks "Try again".
  useEffect(() => {
    let cancelled = false
    const loadProgress = async () => {
      if (!quizData?.id) return
      try {
        const res = await fetch(
          `/api/userQuizProgress?quizId=${quizData.id}&lessonId=${lessonId}`,
        )
        if (!res.ok || cancelled) return
        const data = await res.json()
        if (cancelled) return
        setIsCompleted(data.isCompleted)
        if (data.answers && data.answers.length > 0) {
          const saved = data.answers.find(
            (a: any) => a.questionId === quizData.questions[0]?.id,
          )
          let restoredAnswers: Record<string, string> = {}
          if (saved?.textAnswer && saved.textAnswer !== 'pending') {
            try {
              restoredAnswers = JSON.parse(saved.textAnswer)
            } catch {
              /* keep empty */
            }
          }
          const all = flattenOptions(quizData)
          // Fill in correct symbols for any answer we didn't store explicitly.
          const filled: Record<string, string> = { ...restoredAnswers }
          all.forEach((o) => {
            if (filled[o.id] === undefined) filled[o.id] = o.correctSymbol
          })
          setAnswers(filled)
          setCurrentWordIndex(all.length)
        }
      } catch (e) {
        if (!cancelled) console.error('Error loading symbol quiz progress:', e)
      } finally {
        if (!cancelled) setProgressLoaded(true)
      }
    }
    loadProgress()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizData?.id, lessonId])

  const shuffleArray = <T,>(array: T[]): T[] => {
    const shuffledArray = [...array]
    for (let i = shuffledArray.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[shuffledArray[i], shuffledArray[j]] = [
        shuffledArray[j],
        shuffledArray[i],
      ]
    }
    return shuffledArray
  }

  const getSymbolBank = () => {
    if (!quizData?.questions) return []
    // Get unique IPA symbols from questions
    const symbols = Array.from(new Set(quizData.questions.map((q) => q.text)))
    // The diphthong/triphthong bank follows the course's teaching order rather
    // than question-id order (late additions such as aʊ̆ would land last).
    // Consonant and vowel banks contain none of these, so they keep id order.
    if (!symbols.some((sym) => DIPHTHONG_BANK_ORDER.includes(sym))) {
      return symbols
    }
    const rank = (sym: string) => {
      const i = DIPHTHONG_BANK_ORDER.indexOf(sym)
      return i === -1 ? DIPHTHONG_BANK_ORDER.length : i
    }
    // Array.prototype.sort is stable, so unlisted symbols keep id order.
    return [...symbols].sort((a, b) => rank(a) - rank(b))
  }

  /**
   * Picking a symbol answers the current word outright. Correct answers flash
   * green and advance; wrong answers mark the blank red and stay put so the
   * learner can try again on the same word.
   */
  const handleSymbolSelect = (symbol: string) => {
    if (isCompleted) return
    // Ignore clicks during the post-correct flash.
    if (advanceTimer.current) return
    const current = shuffledAnswerOptions[currentWordIndex]
    if (!current) return

    setAnswers((prev) => ({ ...prev, [current.id]: symbol }))

    if (symbol === current.correctSymbol) {
      setFeedback('correct')
      advanceTimer.current = setTimeout(() => {
        advanceTimer.current = null
        setCurrentWordIndex((prev) => prev + 1)
        setFeedback(null)
      }, FLASH_MS)
    } else {
      setFeedback('wrong')
    }
  }

  // Keep unfinished progress on this device until Finish.
  useExerciseDraft<SymbolDraft>({
    lessonId,
    quizId: quizData?.id,
    ready: progressLoaded && shuffledAnswerOptions.length > 0,
    isCompleted,
    value: {
      answers,
      order: shuffledAnswerOptions.map((o) => String(o.id)),
      index: currentWordIndex,
    },
    isEmpty: (d) => d.index === 0 && Object.keys(d.answers).length === 0,
    parse: (raw) => {
      const d = raw as Partial<SymbolDraft> | null
      if (!d || !Array.isArray(d.order) || typeof d.answers !== 'object')
        return null
      // Only resume in the saved order if it's exactly this quiz's words.
      const ids = shuffledAnswerOptions.map((o) => String(o.id))
      const saved = d.order.map(String)
      if (
        saved.length !== ids.length ||
        new Set(saved).size !== ids.length ||
        !saved.every((id) => ids.includes(id))
      )
        return null
      const answersOut: Record<string, string> = {}
      for (const id of ids) {
        const symbol = (d.answers as Record<string, unknown>)?.[id]
        if (typeof symbol === 'string') answersOut[id] = symbol
      }
      const index = Number(d.index)
      return {
        answers: answersOut,
        order: saved,
        index:
          Number.isInteger(index) && index >= 0
            ? Math.min(index, ids.length)
            : 0,
      }
    },
    onRestore: (d) => {
      const byId = new Map(shuffledAnswerOptions.map((o) => [String(o.id), o]))
      const deck = d.order.map((id) => byId.get(id))
      // A word answered right just before leaving (mid-flash) counts as done.
      let index = d.index
      while (
        index < deck.length &&
        d.answers[d.order[index]] === deck[index]?.correctSymbol
      )
        index++
      setShuffledAnswerOptions(deck)
      setAnswers(d.answers)
      setCurrentWordIndex(index)
    },
  })

  // Don't let a pending advance fire after unmount / "Try again".
  useEffect(() => {
    return () => {
      if (advanceTimer.current) clearTimeout(advanceTimer.current)
      advanceTimer.current = null
    }
  }, [])

  // Keep the active word centred as it advances, so the learner never has to
  // scroll to find where they are. Scrolls the grid directly rather than using
  // scrollIntoView, which would also move ancestors and drag the page around.
  useEffect(() => {
    const grid = gridRef.current
    const cell = activeCellRef.current
    if (!grid || !cell) return
    const target =
      cell.offsetTop - grid.clientHeight / 2 + cell.offsetHeight / 2
    const reduceMotion = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)',
    ).matches
    grid.scrollTo({
      top: Math.max(0, target),
      behavior: reduceMotion ? 'auto' : 'smooth',
    })
  }, [currentWordIndex])

  const total = shuffledAnswerOptions.length
  const areAllAnswered = () => currentWordIndex >= total

  const submitQuiz = async () => {
    if (!quizData) return
    setIsLoading(true)
    try {
      const res = await fetch('/api/submitQuiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quizId: quizData.id,
          lessonId,
          answers: quizData.questions.map((q) => ({
            questionId: q.id,
            // Store the full {answerId: symbol} map once on the first question.
            textAnswer:
              q.id === quizData.questions[0]?.id
                ? JSON.stringify(answers)
                : 'completed',
          })),
        }),
      })
      if (res.ok) setIsCompleted(true)
    } catch (e) {
      console.error('Error submitting symbol quiz:', e)
    } finally {
      setIsLoading(false)
    }
  }

  const handleFinish = async () => {
    if (!isCompleted) await submitQuiz()
    onComplete()
  }

  // Wait for the shuffled deck AND restored progress before painting a word,
  // otherwise word #1 shows for a frame and then jumps to the resume point.
  if (!quizData || !progressLoaded || shuffledAnswerOptions.length === 0)
    return <QuizSkeleton />

  const answeredCount = Math.min(currentWordIndex, total)

  /** One word in the grid: the word itself and the blank its symbol goes in.
   *  A plain render function rather than a nested component — a component
   *  declared here is a new type on every render, so React would unmount and
   *  remount all 56 cells each time, throwing away the flash transition. */
  const renderWordCell = (option: any, index: number) => {
    const isAnswered = index < currentWordIndex || isCompleted
    const isActive = !isCompleted && index === currentWordIndex
    const picked = answers[option.id]
    const showWrong = isActive && feedback === 'wrong'
    const showCorrect = isActive && feedback === 'correct'

    const borderColor = showCorrect
      ? 'green.500'
      : showWrong
      ? 'red.500'
      : isAnswered
      ? 'green.200'
      : isActive
      ? 'purple.400'
      : 'border.subtle'

    return (
      <Flex
        key={option.id}
        ref={isActive ? activeCellRef : undefined}
        align="center"
        justify="space-between"
        gap={3}
        px={4}
        py={3}
        borderWidth={isActive ? 2 : 1}
        borderColor={borderColor}
        borderRadius="lg"
        bg={
          showCorrect
            ? 'green.50'
            : showWrong
            ? 'red.50'
            : isAnswered
            ? 'green.50'
            : 'surface.card'
        }
        opacity={!isAnswered && !isActive ? 0.45 : 1}
        transition="background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease"
        boxShadow={isActive ? 'sm' : 'none'}
      >
        <Box
          fontFamily="ipa"
          className="ipa-text"
          fontSize="lg"
          fontWeight={isActive ? 'semibold' : 'normal'}
        >
          {renderUnderlined(option.optionText)}
        </Box>

        {/* The blank. Filled once answered; outlined and empty until then. */}
        <Flex
          align="center"
          justify="center"
          minW="52px"
          h="40px"
          px={2}
          borderWidth={isAnswered ? 0 : 2}
          borderStyle="dashed"
          borderColor={showWrong ? 'red.300' : 'border.subtle'}
          borderRadius="md"
          bg={isAnswered ? 'transparent' : 'surface.subtle'}
        >
          <Text
            fontFamily="ipa"
            className="ipa-text"
            fontSize="2xl"
            lineHeight="1"
            fontWeight="semibold"
            color={
              showWrong
                ? 'red.600'
                : isAnswered || showCorrect
                ? 'green.600'
                : 'gray.400'
            }
          >
            {isAnswered ? option.correctSymbol : picked ?? ''}
          </Text>
        </Flex>
      </Flex>
    )
  }

  return (
    <Box>
      <Box bg="surface.card" pt={4} pb={3}>
        <InstructionsBox mb={3}>
          Select the IPA symbol that corresponds with the underlined part of the
          word when spoken in a General American dialect.
        </InstructionsBox>

        {/* Symbol Bank */}
        <IPAKeyboard
          customSymbols={getSymbolBank()}
          autoDetectCategory={true}
          onSymbolClick={handleSymbolSelect}
          showTextArea={false}
          compact={true}
          hideInstructions={true}
          persistClickedSymbols={false}
          title={BANK_TITLE.symbol}
          symbolSize="bank"
          maxW="100%"
        />
      </Box>

      {/* Progress — a 56-word exercise needs to show how far along it is. */}
      <Flex align="center" gap={3} mt={5} mb={3}>
        <Progress
          value={total ? (answeredCount / total) * 100 : 0}
          size="sm"
          borderRadius="full"
          colorScheme="green"
          flex="1"
        />
        <Text fontSize="sm" color="text.muted" whiteSpace="nowrap">
          {answeredCount} / {total}
        </Text>
      </Flex>

      {/* Two words per row, filled in order. */}
      <Grid
        ref={gridRef}
        templateColumns={{ base: '1fr', md: 'repeat(2, 1fr)' }}
        gap={3}
        position="relative"
        maxH={{ base: '48vh', md: '52vh' }}
        overflowY="auto"
        pr={2}
        pb={1}
      >
        {shuffledAnswerOptions.map((option, index) =>
          renderWordCell(option, index),
        )}
      </Grid>

      <QuizNavigation
        currentQuestion={1}
        totalQuestions={1}
        onPrevious={() => {}}
        onNext={handleFinish}
        onFinish={handleFinish}
        isNextDisabled={!areAllAnswered() || isLoading}
        isCompleted={isCompleted}
        disabledReason={`Answer all ${total} words to finish (${answeredCount} done).`}
      />
    </Box>
  )
}

export default SymbolExercise
