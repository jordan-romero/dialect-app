import React, { useState, useEffect, useMemo, Fragment } from 'react'
import { renderUnderlined } from './UnderlineMarkup'
import { useShuffledBank } from './shuffle'
import {
  Box,
  Text,
  VStack,
  Grid,
  GridItem,
  Flex,
  Badge,
  Tooltip,
  Button,
} from '@chakra-ui/react'
import QuizNavigation from './QuizNavigation'
import QuizSkeleton from './QuizSkeleton'
import { postQuizAnswers, fetchQuizProgress } from './quizApi'
import InstructionsBox from './InstructionsBox'
import { useExerciseDraft } from './useExerciseDraft'

interface LexicalItem {
  id: string
  exampleWord: string
  ipaSymbol: string
  wordBank: string[]
  category: 'monophthongs' | 'diphthongs' | 'triphthongs' | 'consonants'
  /** Which column of the printed chart this row sits in (1-4). */
  column: number
}

interface LexicalChartData {
  id: number
  lessonId: number
  quizType: string
  questions: Array<{
    id: number
    text: string
    questionType: string
    quizId: number
    answerOptions: any[]
    extraOptions: any[]
    categories: any[]
    audioUrl: string | null
  }>
  lexicalItems: LexicalItem[]
  availableSymbols: string[]
  /** "Gimmes": symbols written with the same letter as their word (p, b, m…),
   *  placed for the learner up front to shorten the exercise. */
  preplacedSymbols?: string[]
  /** Symbols filled in along with another one. The learner hasn't met
   *  rounded ɒ yet at Checkpoint 1, so placing ɑ (LOT, CLOTH, PALM) also
   *  fills THOUGHT: { "ɑ": ["ɒ"] }. Linked symbols never come up to place. */
  linkedSymbols?: Record<string, string[]>
  /** A note shown as an asterisk with a tooltip beside a row's word. */
  rowNotes?: Record<string, string>
}

/** Chart sections, in the order the printed chart lists them. */
const CATEGORIES = [
  'monophthongs',
  'diphthongs',
  'triphthongs',
  'consonants',
] as const
type Category = (typeof CATEGORIES)[number]

const CATEGORY_LABELS: Record<Category, string> = {
  monophthongs: 'Monophthongs',
  diphthongs: 'Diphthongs',
  triphthongs: 'Triphthongs',
  consonants: 'Consonants',
}

/** Block fills taken from the printed General American chart. */
const CATEGORY_FILLS: Record<Category, string> = {
  monophthongs: '#E6B8AF',
  diphthongs: '#FCE5CD',
  triphthongs: '#D9EAD3',
  consonants: '#CFE2F3',
}

/** The chart's rules: a heavy navy frame with hairline dividers inside. */
const CHART_BORDER = '#1F3864'

interface LexicalChartExerciseProps {
  lessonId: number
  quizIndex: number
  onComplete: () => void
}

export const LexicalChartExercise: React.FC<LexicalChartExerciseProps> = ({
  lessonId,
  quizIndex,
  onComplete,
}) => {
  const [chartData, setChartData] = useState<LexicalChartData | null>(null)
  const [userAnswers, setUserAnswers] = useState<{ [key: string]: string }>({})
  const [isCompleted, setIsCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [progressLoaded, setProgressLoaded] = useState(false)

  // Load lexical chart data
  useEffect(() => {
    const loadChartData = async () => {
      try {
        const response = await fetch('/lexicalChartData.json')
        const data: LexicalChartData = await response.json()
        setChartData(data)

        // Start empty, except the gimmes, which are placed for the learner.
        const gimmes = new Set(data.preplacedSymbols ?? [])
        const initialAnswers: { [key: string]: string } = {}
        data.lexicalItems.forEach((item) => {
          initialAnswers[item.id] = gimmes.has(item.ipaSymbol)
            ? item.ipaSymbol
            : ''
        })
        setUserAnswers(initialAnswers)
      } catch (error) {
        console.error('Error loading lexical chart data:', error)
      }
    }

    loadChartData()
  }, [lessonId, quizIndex])

  // Load saved progress
  useEffect(() => {
    const loadProgress = async () => {
      if (!chartData) return

      try {
        const data = await fetchQuizProgress(chartData.id, lessonId)
        if (data) {
          setIsCompleted(data.isCompleted)

          // Restore saved answers
          if (data.answers.length > 0) {
            const savedAnswer = data.answers.find(
              (answer) => answer.questionId === chartData.questions[0]?.id,
            )
            if (
              savedAnswer &&
              savedAnswer.textAnswer &&
              savedAnswer.textAnswer !== 'pending'
            ) {
              try {
                const savedAnswers = JSON.parse(savedAnswer.textAnswer)
                setUserAnswers(savedAnswers)
              } catch (error) {
                console.error('Error parsing saved answers:', error)
              }
            }
          }
        }
      } catch (error) {
        console.error('Error loading quiz progress:', error)
      } finally {
        setProgressLoaded(true)
      }
    }

    loadProgress()
  }, [chartData, lessonId])

  // Keep unfinished placements ({itemId: symbol}) on this device.
  useExerciseDraft<{ [key: string]: string }>({
    lessonId,
    quizId: chartData?.id,
    ready: progressLoaded,
    isCompleted,
    value: userAnswers,
    // The pre-placed gimmes alone aren't progress worth saving.
    isEmpty: (a) =>
      !chartData ||
      chartData.lexicalItems.every(
        (item) =>
          !a[item.id] ||
          (chartData.preplacedSymbols ?? []).includes(item.ipaSymbol),
      ),
    parse: (raw) => {
      if (!chartData || !raw || typeof raw !== 'object') return null
      const out: { [key: string]: string } = {}
      for (const item of chartData.lexicalItems) {
        const symbol = (raw as Record<string, unknown>)[item.id]
        out[item.id] = typeof symbol === 'string' ? symbol : ''
      }
      return out
    },
    onRestore: (a) => setUserAnswers(a),
  })

  // One symbol at a time, in a shuffled order (the chart order gives the
  // answers away). A symbol leaves the queue once it's placed; "Skip" sends
  // it to the back. Placing a symbol fills every row it belongs to, so the
  // repeats (æ in TRAP and BATH, ɑ in LOT, CLOTH and PALM…) are one step.
  const shuffledSymbols = useShuffledBank(chartData?.availableSymbols)
  const [skips, setSkips] = useState<string[]>([])
  // A symbol stays up until it's in its right box: a wrong box shows it in
  // red, and clicking another box moves it there.
  const queue = useMemo(() => {
    if (!chartData) return []
    const done = new Set(
      chartData.lexicalItems
        .filter((item) => userAnswers[item.id] === item.ipaSymbol)
        .map((item) => item.ipaSymbol),
    )
    const gimmes = new Set(chartData.preplacedSymbols ?? [])
    const linked = new Set(Object.values(chartData.linkedSymbols ?? {}).flat())
    const left = shuffledSymbols.filter(
      (sym) => !done.has(sym) && !gimmes.has(sym) && !linked.has(sym),
    )
    // Skipped symbols go to the back, in the order they were skipped.
    const skipped = skips.filter((sym) => left.includes(sym))
    return [...left.filter((sym) => !skipped.includes(sym)), ...skipped]
  }, [chartData, shuffledSymbols, userAnswers, skips])
  const currentSymbol = queue[0] ?? null

  // Answers restored from the server or a draft (or saved before gimmes
  // existed) may lack the gimmes: put them back in.
  useEffect(() => {
    if (!chartData || isCompleted) return
    const gimmes = new Set(chartData.preplacedSymbols ?? [])
    // A linked row (THOUGHT) follows its source symbol (ɑ) once it's placed.
    const linkedDone = new Set(
      Object.entries(chartData.linkedSymbols ?? {})
        .filter(([source]) =>
          chartData.lexicalItems.some(
            (i) => i.ipaSymbol === source && userAnswers[i.id] === source,
          ),
        )
        .flatMap(([, targets]) => targets),
    )
    const missing = chartData.lexicalItems.filter(
      (item) =>
        (gimmes.has(item.ipaSymbol) || linkedDone.has(item.ipaSymbol)) &&
        !userAnswers[item.id],
    )
    if (missing.length === 0) return
    setUserAnswers((prev) => {
      const next = { ...prev }
      for (const item of missing) next[item.id] = item.ipaSymbol
      return next
    })
  }, [chartData, userAnswers, isCompleted])
  const toPlaceTotal = useMemo(
    () =>
      (chartData?.availableSymbols ?? []).filter(
        (sym) =>
          !(chartData?.preplacedSymbols ?? []).includes(sym) &&
          !Object.values(chartData?.linkedSymbols ?? {})
            .flat()
            .includes(sym),
      ).length,
    [chartData],
  )
  // The row just clicked with the wrong symbol, flashed red briefly.
  const [missId, setMissId] = useState<string | null>(null)

  // The current symbol goes in whichever box is clicked. A wrong box shows it
  // in red and the same symbol stays up (clicking another box moves it); the
  // right box turns green, fills any other rows with that symbol, and brings
  // up the next one.
  const handlePositionClick = (itemId: string) => {
    // Once completed, answers are locked until "Try again".
    if (isCompleted || !chartData || !currentSymbol) return
    const item = chartData.lexicalItems.find((i) => i.id === itemId)
    if (!item || userAnswers[itemId] === item.ipaSymbol) return
    const symbol = currentSymbol
    const right = item.ipaSymbol === symbol
    setUserAnswers((prev) => {
      const next = { ...prev }
      // Take it out of any wrong box it was in before.
      for (const row of chartData.lexicalItems) {
        if (next[row.id] === symbol && row.ipaSymbol !== symbol)
          next[row.id] = ''
      }
      next[itemId] = symbol
      if (right) {
        const linked = chartData.linkedSymbols?.[symbol] ?? []
        for (const row of chartData.lexicalItems) {
          if (row.ipaSymbol === symbol) next[row.id] = symbol
          if (linked.includes(row.ipaSymbol)) next[row.id] = row.ipaSymbol
        }
      }
      return next
    })
    if (right) setSkips((prev) => prev.filter((sym) => sym !== symbol))
    else {
      setMissId(itemId)
      setTimeout(() => setMissId((id) => (id === itemId ? null : id)), 700)
    }
  }

  const skipCurrent = () => {
    if (!currentSymbol || queue.length < 2) return
    const sym = currentSymbol
    setUserAnswers((prev) => {
      const next = { ...prev }
      for (const row of chartData?.lexicalItems ?? []) {
        if (next[row.id] === sym && row.ipaSymbol !== sym) next[row.id] = ''
      }
      return next
    })
    setSkips((prev) => [
      ...prev.filter((s) => s !== currentSymbol),
      currentSymbol,
    ])
  }

  const checkCategoryCompletion = (category: string) => {
    if (!chartData) return false

    const categoryItems = chartData.lexicalItems.filter(
      (item) => item.category === category,
    )
    return categoryItems.every(
      (item) => userAnswers[item.id] === item.ipaSymbol,
    )
  }

  const checkOverallCompletion = () => {
    if (!chartData) return false
    return chartData.lexicalItems.every(
      (item) => userAnswers[item.id] === item.ipaSymbol,
    )
  }

  const handleFinish = async () => {
    await submitQuiz()
    onComplete()
  }

  const submitQuiz = async () => {
    if (!chartData) return

    setIsLoading(true)
    try {
      const answersToSubmit = chartData.questions.map((question) => ({
        questionId: question.id,
        textAnswer: JSON.stringify(userAnswers),
      }))

      const ok = await postQuizAnswers({
        quizId: chartData.id,
        lessonId,
        answers: answersToSubmit,
      })

      if (ok) {
        setIsCompleted(true)
      } else {
        console.error('Failed to submit quiz')
      }
    } catch (error) {
      console.error('Error submitting quiz:', error)
    } finally {
      setIsLoading(false)
    }
  }

  // The printed chart is four columns — monophthongs, diphthongs over
  // triphthongs, then consonants across two — so mirror that instead of
  // hiding sections behind tabs. Rows carry their column; consecutive rows
  // sharing a category become one headed section.
  const itemsByCategory = useMemo(() => {
    const grouped: Record<Category, LexicalItem[]> = {
      monophthongs: [],
      diphthongs: [],
      triphthongs: [],
      consonants: [],
    }
    for (const item of chartData?.lexicalItems ?? [])
      grouped[item.category].push(item)
    return grouped
  }, [chartData])

  // Consonants run as two word/symbol pairs under one label on the chart, so
  // keep the authored column split rather than reflowing them.
  const consonantColumns = useMemo(() => {
    const byColumn = new Map<number, LexicalItem[]>()
    for (const item of itemsByCategory.consonants) {
      const bucket = byColumn.get(item.column)
      if (bucket) bucket.push(item)
      else byColumn.set(item.column, [item])
    }
    return Array.from(byColumn.entries())
      .sort(([a], [b]) => a - b)
      .map(([, items]) => items)
  }, [itemsByCategory])

  const isQuizValid = checkOverallCompletion()

  /**
   * One coloured block of the chart: the rotated category label down the left
   * edge, then one or more word/symbol grids beside it (consonants use two).
   */
  const renderBlock = (category: Category, rowColumns: LexicalItem[][]) => {
    const fill = CATEGORY_FILLS[category]
    return (
      <Flex bg={fill} align="stretch">
        <Flex
          align="center"
          justify="center"
          px={1}
          borderRight="1px solid white"
        >
          <Text
            fontSize="xs"
            fontWeight="bold"
            letterSpacing="2px"
            sx={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
          >
            {CATEGORY_LABELS[category]}
          </Text>
          {checkCategoryCompletion(category) && (
            <Badge colorScheme="green" borderRadius="full" ml={1}>
              ✓
            </Badge>
          )}
        </Flex>

        {rowColumns.map((items, columnIndex) => (
          <Fragment key={columnIndex}>
            {/* Later columns (the second consonant column) get their own
                label too, as a spacer, so their words don't read as belonging
                to the boxes on their left. */}
            {columnIndex > 0 && (
              <Flex
                align="center"
                justify="center"
                px={1}
                borderRight="1px solid white"
              >
                <Text
                  fontSize="xs"
                  fontWeight="bold"
                  letterSpacing="2px"
                  sx={{
                    writingMode: 'vertical-rl',
                    transform: 'rotate(180deg)',
                  }}
                >
                  {CATEGORY_LABELS[category]}
                </Text>
              </Flex>
            )}
            <Grid
              templateColumns="minmax(96px, max-content) 46px"
              borderRight={
                columnIndex < rowColumns.length - 1
                  ? '1px solid white'
                  : undefined
              }
            >
              {items.map((item) => {
                const userAnswer = userAnswers[item.id]
                const isCorrect = userAnswer === item.ipaSymbol
                const hasAnswer = !!userAnswer

                return (
                  <Fragment key={item.id}>
                    <GridItem
                      px={2}
                      py={1}
                      borderBottom="1px solid white"
                      borderRight="1px solid white"
                      // Right-aligned so each word sits against its own answer
                      // box, not the box of the column to its left.
                      display="flex"
                      alignItems="center"
                      justifyContent="flex-end"
                    >
                      <Tooltip
                        label={item.wordBank.join(', ')}
                        isDisabled={item.wordBank.length === 0}
                        placement="top"
                        hasArrow
                        bg="brand.purple"
                        color="white"
                        fontSize="sm"
                        maxW="300px"
                        borderRadius="md"
                      >
                        {/* Only the nucleus is underlined (the {...} span in the
                          data), the same as the printed chart. */}
                        <Text
                          fontSize="sm"
                          whiteSpace="nowrap"
                          cursor={item.wordBank.length ? 'help' : 'default'}
                        >
                          {renderUnderlined(item.exampleWord)}
                        </Text>
                      </Tooltip>
                      {chartData?.rowNotes?.[item.id] && (
                        <Tooltip
                          label={chartData?.rowNotes?.[item.id]}
                          placement="top"
                          hasArrow
                          bg="brand.purple"
                          color="white"
                          fontSize="sm"
                          maxW="280px"
                          borderRadius="md"
                        >
                          <Text
                            as="span"
                            tabIndex={0}
                            cursor="help"
                            fontWeight="bold"
                            color="brand.purple"
                            ml={0.5}
                            aria-label={chartData?.rowNotes?.[item.id]}
                          >
                            *
                          </Text>
                        </Tooltip>
                      )}
                    </GridItem>
                    <GridItem
                      as="button"
                      type="button"
                      aria-label={`${item.exampleWord.replace(/[{}]/g, '')}${
                        userAnswer ? `, ${userAnswer} placed` : ', empty'
                      }${
                        isCorrect ? ', correct' : hasAnswer ? ', incorrect' : ''
                      }`}
                      borderBottom="1px solid white"
                      display="flex"
                      alignItems="center"
                      justifyContent="center"
                      cursor="pointer"
                      bg={
                        missId === item.id
                          ? 'red.100'
                          : isCorrect
                          ? 'green.100'
                          : hasAnswer
                          ? 'red.100'
                          : 'white'
                      }
                      // The chart blocks reproduce the printed sheet and keep
                      // their pastel fills in both modes, so the answer colour is
                      // pinned rather than inherited from the card.
                      color="gray.800"
                      borderWidth="2px"
                      // Dashed marks a wrong answer without relying on the fill
                      // colour alone.
                      borderStyle={hasAnswer && !isCorrect ? 'dashed' : 'solid'}
                      borderColor="black"
                      onClick={() => handlePositionClick(item.id)}
                      _hover={{ bg: 'whiteAlpha.800' }}
                      transition="background 0.15s"
                    >
                      <Text fontSize="md" fontFamily="ipa">
                        {userAnswer}
                      </Text>
                    </GridItem>
                  </Fragment>
                )
              })}
            </Grid>
          </Fragment>
        ))}
      </Flex>
    )
  }

  if (!chartData) {
    return <QuizSkeleton />
  }

  return (
    <VStack spacing={4} align="stretch" w="full" mx="auto" p={4}>
      <InstructionsBox>
        Click the IPA Symbol box next to the lexical set each symbol belongs to.
        Hover over a lexical set to see more words with the same sound. We’ve
        given you a head start by filling in the familiar consonants.
      </InstructionsBox>

      {/* The symbol to place, pinned while the learner scrolls the chart. */}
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
          {currentSymbol ? (
            <Flex align="center" gap={4}>
              <Text fontWeight="bold" color="brand.iris">
                Place this symbol:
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
                {currentSymbol}
              </Flex>
              <Text fontSize="sm" color="text.muted">
                {toPlaceTotal - queue.length + 1} of {toPlaceTotal}
              </Text>
            </Flex>
          ) : (
            <Text fontWeight="semibold">
              Every symbol is placed. Click Finish to complete the chart.
            </Text>
          )}
          {currentSymbol && queue.length > 1 && (
            <Button size="sm" variant="brandGhost" onClick={skipCurrent}>
              Skip for now
            </Button>
          )}
        </Flex>
      )}
      {/* The chart, matching the printed General American sheet: coloured
          blocks with a rotated section label down the left edge, each block a
          word/symbol grid inside a navy frame. Consonants carry two pairs. */}
      <Box
        border="3px solid"
        borderColor={CHART_BORDER}
        borderRadius="sm"
        bg="surface.card"
        overflowX="auto"
        // Shrink the frame to the chart rather than the column, and centre it.
        // alignSelf is needed as well as mx: the parent VStack is align="stretch".
        w="fit-content"
        maxW="100%"
        mx="auto"
        alignSelf="center"
      >
        <Text
          fontSize="xl"
          fontWeight="bold"
          fontStyle="italic"
          textAlign="center"
          py={2}
          borderBottom="3px solid"
          borderColor={CHART_BORDER}
        >
          General American English
        </Text>
        <Flex align="flex-start" wrap="wrap">
          {renderBlock('monophthongs', [itemsByCategory.monophthongs])}
          <Box>
            {renderBlock('diphthongs', [itemsByCategory.diphthongs])}
            {renderBlock('triphthongs', [itemsByCategory.triphthongs])}
          </Box>
          {renderBlock('consonants', consonantColumns)}
        </Flex>
      </Box>

      <QuizNavigation
        currentQuestion={1}
        totalQuestions={1}
        onPrevious={() => {}}
        onNext={() => {}}
        onFinish={handleFinish}
        isNextDisabled={!isQuizValid || isLoading}
        isCompleted={isCompleted}
      />
    </VStack>
  )
}

// Keep the old component for backward compatibility
export const LexicalChart: React.FC = () => {
  return (
    <LexicalChartExercise lessonId={1} quizIndex={0} onComplete={() => {}} />
  )
}
