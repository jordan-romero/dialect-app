import React, { useState, useEffect, useRef } from 'react'
import {
  Box,
  Button,
  Flex,
  Text,
  VStack,
  Wrap,
  WrapItem,
} from '@chakra-ui/react'
import QuizNavigation from './QuizNavigation'
import QuizSkeleton from './QuizSkeleton'
import { IPAKeyboard } from '../../Community/IPAKeyboard'
import InstructionsBox from './InstructionsBox'
import { BANK_TITLE } from './bank'
import { useExerciseDraft } from './useExerciseDraft'

interface Word {
  ipa: string
  wrong: boolean
}
/**
 * One sentence, per the "e. EXERCISE - Corrections" doc. Part 1: find the
 * wrongly transcribed word. Part 2: that word splits into its symbols
 * (`segments`); the wrong one (`segments[wrongSegment]`) becomes the only
 * answer field, and the learner fills it with `correctSymbol` from the bank.
 * The other symbols are fixed, so nothing can be dropped in the wrong place.
 */
interface Item {
  sentence: string
  words: Word[]
  segments: string[]
  wrongSegment: number
  correctSymbol: string
}
interface CorrectionsData {
  id: number
  lessonId: number
  quizType: string
  questions: Array<{ id: number; text: string }>
  items: Item[]
  symbolBank: string[]
  symbolBankCategories: {
    consonants?: string[]
    monophthongs?: string[]
    diphthongs?: string[]
    triphthongs?: string[]
  }
}

interface Props {
  lessonId: number
  quizIndex: number
  onComplete: () => void
  onAllCorrectChange?: (allCorrect: boolean) => void
}

/** Fixed sentences (by index into the authored items), and where the learner
 *  is: the sentence on screen and whether its wrong word has been found. */
interface CorrectionsDraft {
  completed: number[]
  index: number
  part: 1 | 2
}

/** Matches Build-a-Word: hold on a fixed word before moving on. */
const ADVANCE_DELAY_MS = 3000

export const CorrectionsExercise: React.FC<Props> = ({
  lessonId,
  onComplete,
  onAllCorrectChange,
}) => {
  const [data, setData] = useState<CorrectionsData | null>(null)
  const [index, setIndex] = useState(0)
  const [part, setPart] = useState<1 | 2>(1)
  /** Part 1: the word clicked that is not the wrong one. */
  const [missedWord, setMissedWord] = useState<number | null>(null)
  /** Part 2: the last wrong symbol tried, shown in the blank until the next
   *  try. */
  const [miss, setMiss] = useState<string | null>(null)
  const [isFixed, setIsFixed] = useState(false)
  const [completed, setCompleted] = useState<Set<number>>(new Set())
  const [isCompleted, setIsCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    fetch('/correctionsData.json')
      .then((r) => r.json())
      .then((d: CorrectionsData) => setData(d))
      .catch((e) => console.error('Error loading corrections:', e))
  }, [])

  useEffect(
    () => () => {
      if (advanceTimer.current) clearTimeout(advanceTimer.current)
    },
    [],
  )

  const item = data?.items[index]
  const allDone = !!data && completed.size === data.items.length

  useEffect(() => {
    onAllCorrectChange?.(allDone)
  }, [allDone, onAllCorrectChange])

  // Keep unfinished progress on this device until Finish. (This exercise
  // doesn't load server progress, so it's ready once its data is.)
  useExerciseDraft<CorrectionsDraft>({
    lessonId,
    quizId: data?.id,
    ready: !!data,
    isCompleted,
    value: { completed: Array.from(completed), index, part },
    isEmpty: (d) => d.completed.length === 0 && d.index === 0 && d.part === 1,
    parse: (raw) => {
      const d = raw as Partial<CorrectionsDraft> | null
      if (!data || !d || !Array.isArray(d.completed)) return null
      const count = data.items.length
      const inRange = (n: unknown): n is number =>
        Number.isInteger(n) && (n as number) >= 0 && (n as number) < count
      const done = d.completed.filter(inRange)
      // Resume on the sentence the learner was on unless it's fixed (it
      // wouldn't advance on its own any more); then the first unfixed one.
      let at = inRange(d.index) ? d.index : 0
      if (done.includes(at)) {
        const next = data.items.findIndex((_, i) => !done.includes(i))
        at = next === -1 ? count - 1 : next
      }
      return {
        completed: done,
        index: at,
        part: !done.includes(at) && d.part === 2 ? 2 : 1,
      }
    },
    onRestore: (d) => {
      setCompleted(new Set(d.completed))
      setIndex(d.index)
      // Every sentence fixed: show the last one solved, ready to Finish.
      const fixed = d.completed.includes(d.index)
      setIsFixed(fixed)
      setPart(fixed ? 2 : d.part)
    },
  })

  const pickWord = (w: Word, i: number) => {
    if (w.wrong) {
      setMissedWord(null)
      setPart(2)
    } else {
      setMissedWord(i)
    }
  }

  /** One answer field per word, so a bank click fills it directly. */
  const pickSymbol = (symbol: string) => {
    if (!item || !data || isFixed) return
    if (symbol !== item.correctSymbol) {
      setMiss(symbol)
      return
    }
    setMiss(null)
    setIsFixed(true)
    setCompleted((prev) => new Set(prev).add(index))
    if (index + 1 < data.items.length) {
      advanceTimer.current = setTimeout(() => {
        setIndex(index + 1)
        setPart(1)
        setIsFixed(false)
      }, ADVANCE_DELAY_MS)
    }
  }

  const handleFinish = async () => {
    if (!data) return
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
      console.error('Error submitting corrections:', e)
    } finally {
      setIsLoading(false)
    }
    onComplete()
  }

  if (!data) return <QuizSkeleton />
  if (!item) return <Text>No correction items.</Text>

  const wrongWord = item.words.find((w) => w.wrong)
  const wrongWordIndex = item.words.findIndex((w) => w.wrong)

  // Once the wrong word has been found (part 2), underline its English
  // counterpart in the sentence. The sentence's words line up one-to-one
  // with item.words; punctuation stays outside the underline.
  const renderSentence = () => {
    const tokens = item.sentence.split(' ')
    if (part !== 2 || tokens.length !== item.words.length) return item.sentence
    return tokens.map((token, i) => {
      const sep = i < tokens.length - 1 ? ' ' : ''
      if (i !== wrongWordIndex) return token + sep
      const m = token.match(/^(.*?)([.,!?;:”’"']*)$/)
      const core = m?.[1] ?? token
      const trail = m?.[2] ?? ''
      return (
        <React.Fragment key={i}>
          <Text as="u" fontWeight="semibold">
            {core}
          </Text>
          {trail}
          {sep}
        </React.Fragment>
      )
    })
  }

  const renderSegment = (seg: string, i: number) => {
    const ipaText = (text: string) => (
      <Text
        fontFamily="ipa"
        className="ipa-text"
        fontSize="2xl"
        fontWeight="bold"
        color="text.primary"
      >
        {text}
      </Text>
    )
    // Symbols that are already right are fixed text, not targets.
    if (i !== item.wrongSegment) {
      return (
        <Flex key={i} minW="40px" h="52px" align="center" justify="center">
          {ipaText(seg)}
        </Flex>
      )
    }
    const shown = isFixed ? item.correctSymbol : miss
    return (
      <Flex
        key={i}
        role="status"
        aria-label={`Answer: ${
          isFixed
            ? `${item.correctSymbol}, correct`
            : miss
            ? `${miss}, not correct`
            : 'empty'
        }`}
        minW="56px"
        h="52px"
        px={3}
        align="center"
        justify="center"
        borderWidth="2px"
        // Dashed as well as red, so a miss does not rely on colour alone.
        borderStyle={miss ? 'dashed' : 'solid'}
        borderColor={isFixed ? 'green.500' : miss ? 'red.500' : 'brand.iris'}
        borderRadius="md"
        bg={
          isFixed ? 'surface.correct' : miss ? 'surface.wrong' : 'surface.slot'
        }
      >
        {shown ? (
          ipaText(shown)
        ) : (
          <Text color="text.muted" fontSize="xl">
            _
          </Text>
        )}
      </Flex>
    )
  }

  return (
    // Tighter spacing in part 2 keeps the whole symbol bank in view on a
    // laptop screen without scrolling.
    <VStack spacing={part === 2 ? 3 : 5} align="stretch">
      <Text fontSize="sm" color="text.muted">
        Sentence {index + 1} of {data.items.length}
        {completed.size > 0 && ` · ${completed.size} fixed`}
      </Text>

      {/* The current step is bolded. */}
      <InstructionsBox>
        <Text as="span" fontWeight={part === 1 ? 'bold' : 'normal'}>
          First, identify the incorrectly transcribed word in the presented
          sentence.
        </Text>{' '}
        <Text as="span" fontWeight={part === 2 ? 'bold' : 'normal'}>
          Then, replace the mistake by clicking the correct symbol in the bank.
        </Text>
      </InstructionsBox>

      <Text fontSize="md" fontStyle="italic" color="text.primary">
        “{renderSentence()}”
      </Text>

      {part === 1 ? (
        <>
          <Wrap spacing={2}>
            {item.words.map((w, i) => (
              <WrapItem key={i}>
                <Button
                  fontFamily="ipa"
                  className="ipa-text"
                  fontSize="lg"
                  variant="outline"
                  colorScheme={missedWord === i ? 'red' : 'gray'}
                  onClick={() => pickWord(w, i)}
                >
                  {w.ipa}
                </Button>
              </WrapItem>
            ))}
          </Wrap>
          {missedWord !== null && (
            <Text color="red.500" fontSize="sm">
              That word is transcribed correctly — try another.
            </Text>
          )}
        </>
      ) : (
        <>
          <VStack align="center" spacing={0}>
            <Text fontSize="sm" color="text.muted">
              Incorrect word:{' '}
              <Text as="span" fontFamily="ipa" className="ipa-text">
                {wrongWord?.ipa}
              </Text>
            </Text>
            <Flex gap={1} justify="center" wrap="wrap">
              {item.segments.map(renderSegment)}
            </Flex>
          </VStack>

          {isFixed ? (
            <Text
              color="green.600"
              fontSize="sm"
              fontWeight="bold"
              textAlign="center"
            >
              ✓ Correct!
              {index + 1 < data.items.length && ' Moving to the next sentence…'}
            </Text>
          ) : (
            miss && (
              <Text color="red.500" fontSize="sm" textAlign="center">
                Not quite — try again.
              </Text>
            )
          )}

          {!isFixed && (
            <IPAKeyboard
              symbolBankCategories={data.symbolBankCategories}
              customSymbols={data.symbolBank}
              onSymbolClick={pickSymbol}
              showTextArea={false}
              compact={true}
              hideInstructions={true}
              persistClickedSymbols={false}
              showCategoriesInCompact={true}
              symbolSize="bank"
              title={BANK_TITLE.symbol}
              maxW="100%"
            />
          )}
        </>
      )}

      <QuizNavigation
        currentQuestion={index + 1}
        totalQuestions={data.items.length}
        onPrevious={() => {}}
        onNext={() => {}}
        onFinish={handleFinish}
        isNextDisabled={!allDone || isLoading || isCompleted}
      />
    </VStack>
  )
}

export default CorrectionsExercise
