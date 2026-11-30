import React, { useState, useEffect, useCallback, Fragment } from 'react'
import { useShuffledBank } from './shuffle'
import {
  Box,
  Button,
  Text,
  VStack,
  HStack,
  Flex,
  Badge,
  Tooltip,
  IconButton,
  Collapse,
  useDisclosure,
} from '@chakra-ui/react'
import { Icon } from '@chakra-ui/react'
import { MdKeyboard, MdPlayArrow } from 'react-icons/md'
import QuizNavigation from './QuizNavigation'
import QuizSkeleton from './QuizSkeleton'
import { postQuizAnswers, fetchQuizProgress } from './quizApi'
import { IPAKeyboard } from '../../Community/IPAKeyboard'
import InstructionsBox from './InstructionsBox'
import { BankHeading } from './bank'
import { useExerciseDraft } from './useExerciseDraft'

/** How long a completed word stays on screen before the next one loads. */
const ADVANCE_DELAY_MS = 3000

interface HangmanQuestion {
  id: number
  word: string
  blanks: number
  correctAnswer: string[]
  /** Build-a-Word ships a recording per word ("Record words for playback" in
   *  its design doc); the Hangman dataset has none, so this stays optional and
   *  the button only appears where a clip exists. */
  audioUrl?: string
  /** Stress marks and syllable breaks that are given to the learner rather
   *  than filled in. Keyed by the blank index they render before, so blank
   *  numbering (and therefore correctAnswer and saved progress) is unchanged. */
  markers?: Record<string, string>
  /** Diacritics printed on a blank for the learner, who places only the base
   *  symbol: a syllabic line under it (n̩, ɫ̩) or a non-syllabic breve over it
   *  (ĭ). Keyed by blank index. */
  diacritics?: Record<string, BlankDiacritic>
}

type BlankDiacritic = 'syllabic' | 'nonSyllabic'

/** The mark sits on a no-break space so it renders on its own, outside the
 *  slot, without a dotted-circle placeholder. */
const DIACRITIC_DISPLAY: Record<
  BlankDiacritic,
  { mark: string; label: string; above: boolean }
> = {
  syllabic: { mark: ' ̩', label: 'syllabic', above: false },
  nonSyllabic: { mark: ' ̆', label: 'non-syllabic', above: true },
}

/** Progress saved before the diacritics moved onto the blanks holds the full
 *  symbol; reduce it to the base the learner now places. */
const LEGACY_DIACRITIC_ANSWERS: Record<string, string> = {
  n̩: 'n',
  ɫ̩: 'ɫ',
  ĭ: 'i',
}

/** The next empty blank after `from` (wrapping to the start), or null when
 *  every blank is filled. Pass -1 to find the first empty blank. */
const findNextEmptyBlank = (
  answers: string[],
  blanks: number,
  from: number,
): number | null => {
  for (let step = 1; step <= blanks; step++) {
    const i = (from + step + blanks) % blanks
    if (!answers[i]) return i
  }
  return null
}

interface HangmanQuizData {
  id: number
  lessonId: number
  quizType: string
  questions: Array<{
    id: number
    text: string
    questionType: string
    quizId: number
  }>
  symbolBank: string[]
  symbolBankCategories?: {
    consonants?: string[]
    monophthongs?: string[]
    diphthongs?: string[]
    triphthongs?: string[]
    diacritics?: string[]
  }
  questions_data: HangmanQuestion[]
}

/** Per-word answers, the word on screen, and which words are finished. */
interface HangmanDraft {
  answers: { [questionId: number]: string[] }
  questionIndex: number
  completed: number[]
}

interface HangmanIPAExerciseProps {
  lessonId: number
  quizIndex: number
  onComplete: () => void
  /** Which static dataset to load. Defaults to the Hangman data; the
   *  "Build-a-Word" exercise reuses this component with its own data. */
  dataUrl?: string
}

export const HangmanIPAExercise: React.FC<HangmanIPAExerciseProps> = ({
  lessonId,
  quizIndex,
  onComplete,
  dataUrl = '/hangmanIPAData.json',
}) => {
  const [quizData, setQuizData] = useState<HangmanQuizData | null>(null)
  // Authored in chart order, which gives the answers away.
  const shuffledHangmanBank = useShuffledBank(quizData?.symbolBank)
  const [userAnswers, setUserAnswers] = useState<{
    [questionId: number]: string[]
  }>({})
  const [isCompleted, setIsCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0)
  /** True while a finished word is being held on screen before advancing. */
  const [isHolding, setIsHolding] = useState(false)
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null)
  const [completedQuestions, setCompletedQuestions] = useState<number[]>([])
  const { isOpen: isKeyboardOpen, onToggle: onToggleKeyboard } = useDisclosure()
  const [activeBlankIndex, setActiveBlankIndex] = useState<number | null>(null)
  const [pendingSymbol, setPendingSymbol] = useState<string | null>(null)
  /** True when the learner paged (Previous/Next) onto a word they've already
   *  finished: it stays on screen for review instead of auto-advancing. */
  const [isReviewing, setIsReviewing] = useState(false)
  const [progressLoaded, setProgressLoaded] = useState(false)

  // Load hangman quiz data
  useEffect(() => {
    const loadQuizData = async () => {
      try {
        const response = await fetch(dataUrl)
        const data: HangmanQuizData = await response.json()
        setQuizData(data)

        // Initialize empty answers
        const initialAnswers: { [questionId: number]: string[] } = {}
        data.questions_data.forEach((question) => {
          initialAnswers[question.id] = new Array(question.blanks).fill('')
        })
        setUserAnswers(initialAnswers)
      } catch (error) {
        console.error('Error loading hangman quiz data:', error)
      }
    }

    loadQuizData()
  }, [lessonId, quizIndex, dataUrl])

  // Load saved progress
  useEffect(() => {
    const loadProgress = async () => {
      if (!quizData) return

      try {
        const data = await fetchQuizProgress(quizData.id, lessonId)
        if (data) {
          setIsCompleted(data.isCompleted)
          if (data.answers.length > 0) {
            const savedAnswer = data.answers.find(
              (answer) => answer.questionId === quizData.questions[0]?.id,
            )
            if (
              savedAnswer &&
              savedAnswer.textAnswer &&
              savedAnswer.textAnswer !== 'pending'
            ) {
              try {
                const savedAnswers: { [questionId: number]: string[] } =
                  JSON.parse(savedAnswer.textAnswer)
                for (const q of quizData.questions_data) {
                  const saved = savedAnswers[q.id]
                  if (!saved || !q.diacritics) continue
                  savedAnswers[q.id] = saved.map((a, i) =>
                    q.diacritics?.[String(i)]
                      ? LEGACY_DIACRITIC_ANSWERS[a] ?? a
                      : a,
                  )
                }
                setUserAnswers(savedAnswers)
              } catch (error) {
                console.error('Error parsing saved hangman answers:', error)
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
  }, [quizData, lessonId])

  // Keep unfinished words on this device until Finish.
  useExerciseDraft<HangmanDraft>({
    lessonId,
    quizId: quizData?.id,
    ready: progressLoaded,
    isCompleted,
    value: {
      answers: userAnswers,
      questionIndex: currentQuestionIndex,
      completed: completedQuestions,
    },
    isEmpty: (d) =>
      d.questionIndex === 0 &&
      Object.values(d.answers).every((blanks) => blanks.every((a) => !a)),
    parse: (raw) => {
      const d = raw as Partial<HangmanDraft> | null
      if (!quizData || !d || typeof d.answers !== 'object' || !d.answers)
        return null
      const answers: HangmanDraft['answers'] = {}
      for (const q of quizData.questions_data) {
        const saved = (d.answers as Record<string, unknown>)[q.id]
        answers[q.id] =
          Array.isArray(saved) && saved.length === q.blanks
            ? saved.map((a) => (typeof a === 'string' ? a : ''))
            : new Array(q.blanks).fill('')
      }
      const ids = new Set(quizData.questions_data.map((q) => q.id))
      const index = Number(d.questionIndex)
      return {
        answers,
        questionIndex:
          Number.isInteger(index) && index >= 0
            ? Math.min(index, quizData.questions_data.length - 1)
            : 0,
        completed: Array.isArray(d.completed)
          ? d.completed.filter((id): id is number => ids.has(id))
          : [],
      }
    },
    onRestore: (d) => {
      if (!quizData) return
      setUserAnswers(d.answers)
      setCompletedQuestions(d.completed)
      // A finished word restored on screen stays put for review rather than
      // auto-advancing under the learner.
      const current = quizData.questions_data[d.questionIndex]
      const answers = current ? d.answers[current.id] ?? [] : []
      setIsReviewing(
        !!current &&
          answers.length === current.blanks &&
          answers.every((a, i) => a === current.correctAnswer[i]),
      )
      setCurrentQuestionIndex(d.questionIndex)
    },
  })

  const checkQuestionCompletion = useCallback(
    (question: HangmanQuestion) => {
      const userAnswer = userAnswers[question.id] || []
      return (
        userAnswer.every((answer) => answer !== '') &&
        userAnswer.length === question.blanks &&
        userAnswer.every(
          (answer, index) => answer === question.correctAnswer[index],
        )
      )
    },
    [userAnswers],
  )

  // Hold on a finished word before moving on, so the learner sees their
  // completed transcription confirmed instead of it vanishing the instant the
  // last symbol lands.
  useEffect(() => {
    if (!quizData) return

    const currentQuestion = quizData.questions_data[currentQuestionIndex]
    if (!currentQuestion || !checkQuestionCompletion(currentQuestion)) {
      setIsHolding(false)
      // A reviewed word that's been edited is back in play, so finishing it
      // again advances as usual.
      setIsReviewing(false)
      return
    }

    // Paged back onto a finished word: leave it on screen.
    if (isReviewing) {
      setIsHolding(false)
      return
    }

    // Mark question as completed
    if (!completedQuestions.includes(currentQuestion.id)) {
      setCompletedQuestions((prev) => [...prev, currentQuestion.id])
    }

    // Move to next incomplete question
    const nextQuestionIndex = quizData.questions_data.findIndex(
      (question, index) =>
        index > currentQuestionIndex &&
        !completedQuestions.includes(question.id),
    )

    // Nothing left to advance to — the quiz-complete state takes over.
    if (nextQuestionIndex === -1) {
      setIsHolding(false)
      return
    }

    setIsHolding(true)
    const timer = setTimeout(() => {
      setIsHolding(false)
      setCurrentQuestionIndex(nextQuestionIndex)
    }, ADVANCE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [
    userAnswers,
    currentQuestionIndex,
    quizData,
    completedQuestions,
    checkQuestionCompletion,
    isReviewing,
  ])

  // Pre-select the first empty blank of each word, so a symbol chosen from
  // the bank lands straight in it without clicking the blank first.
  useEffect(() => {
    if (!quizData || isCompleted) return
    const question = quizData.questions_data[currentQuestionIndex]
    if (!question) return
    setActiveBlankIndex(
      findNextEmptyBlank(userAnswers[question.id] || [], question.blanks, -1),
    )
    // Only when the word changes; reading userAnswers here must not re-run it
    // (that would yank the selection away from a blank the learner clicked).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentQuestionIndex, quizData, isCompleted])

  /** Put a symbol in a blank of the current word, then move the selection to
   *  the next empty blank. */
  const placeSymbol = (
    questionId: number,
    blankIndex: number,
    symbol: string,
  ) => {
    const question = quizData?.questions_data.find((q) => q.id === questionId)
    if (!question) return
    const questionAnswers = [...(userAnswers[questionId] || [])]
    questionAnswers[blankIndex] = symbol
    setUserAnswers((prev) => {
      const next = [...(prev[questionId] || [])]
      next[blankIndex] = symbol
      return { ...prev, [questionId]: next }
    })
    setActiveBlankIndex(
      findNextEmptyBlank(questionAnswers, question.blanks, blankIndex),
    )
  }

  const handleSymbolSelect = (symbol: string) => {
    const currentQuestion = quizData?.questions_data[currentQuestionIndex]
    // A blank is selected: fill it directly.
    if (!isCompleted && currentQuestion && activeBlankIndex !== null) {
      placeSymbol(currentQuestion.id, activeBlankIndex, symbol)
      setSelectedSymbol(null)
      return
    }
    setSelectedSymbol(symbol)
  }

  const handleBlankClick = (questionId: number, blankIndex: number) => {
    // Once completed, answers are locked until "Try again".
    if (isCompleted) return
    if (selectedSymbol) {
      // If a symbol is selected from the bank, place it
      placeSymbol(questionId, blankIndex, selectedSymbol)
      setSelectedSymbol(null)
    } else {
      // If no symbol is selected, set this as the active blank for keyboard input
      setActiveBlankIndex(blankIndex)
    }
  }

  // Handle symbol input from IPA keyboard (for button clicks)
  const handleKeyboardSymbolClick = (symbol: string) => {
    if (isCompleted) return
    if (!quizData || activeBlankIndex === null) return

    const currentQuestion = quizData.questions_data[currentQuestionIndex]
    if (!currentQuestion) return

    // Places the symbol and moves on to the next empty blank.
    placeSymbol(currentQuestion.id, activeBlankIndex, symbol)
    setPendingSymbol(null)
  }

  // Handle symbol preview from keyboard shortcuts (for T9 cycling)
  const handleKeyboardSymbolPreview = (symbol: string) => {
    setPendingSymbol(symbol)
  }

  const handleClearBlank = (questionId: number, blankIndex: number) => {
    if (isCompleted) return
    setUserAnswers((prev) => {
      const newAnswers = { ...prev }
      if (!newAnswers[questionId]) {
        newAnswers[questionId] = []
      }
      const questionAnswers = [...newAnswers[questionId]]
      questionAnswers[blankIndex] = ''
      newAnswers[questionId] = questionAnswers
      return newAnswers
    })
  }

  const checkOverallCompletion = () => {
    if (!quizData) return false
    return quizData.questions_data.every((question) =>
      checkQuestionCompletion(question),
    )
  }

  const submitQuiz = async () => {
    if (!quizData) return
    setIsLoading(true)
    try {
      const answersToSubmit = quizData.questions.map((question) => ({
        questionId: question.id,
        textAnswer: JSON.stringify(userAnswers), // Save all answers as JSON
      }))

      const ok = await postQuizAnswers({
        quizId: quizData.id,
        lessonId,
        answers: answersToSubmit,
      })

      if (ok) {
        setIsCompleted(true)
        onComplete()
      }
    } catch (error) {
      console.error('Error submitting quiz:', error)
    } finally {
      setIsLoading(false)
    }
  }

  const handleFinish = () => {
    submitQuiz()
  }

  // Previous/Next page through the words themselves (answers are kept in
  // state), rather than leaving the exercise.
  const goToQuestion = (index: number) => {
    if (!quizData) return
    const target = quizData.questions_data[index]
    if (!target) return
    setIsHolding(false)
    setSelectedSymbol(null)
    setPendingSymbol(null)
    setIsReviewing(checkQuestionCompletion(target))
    setCurrentQuestionIndex(index)
  }

  const isQuizValid = checkOverallCompletion()

  if (!quizData) {
    return <QuizSkeleton />
  }

  const currentQuestion = quizData.questions_data[currentQuestionIndex]
  const remainingQuestions = quizData.questions_data.filter(
    (q) => !completedQuestions.includes(q.id),
  )
  const isCurrentQuestionComplete = currentQuestion
    ? checkQuestionCompletion(currentQuestion)
    : false
  const isLastQuestion =
    currentQuestionIndex === quizData.questions_data.length - 1
  const showAsCorrect = isHolding || (isReviewing && isCurrentQuestionComplete)

  return (
    <VStack spacing={4} align="stretch" maxW="1000px" mx="auto" p={4}>
      {/* Progress indicator */}
      <Box textAlign="center">
        <Text fontSize="sm" color="text.muted">
          Question {currentQuestionIndex + 1} of{' '}
          {quizData.questions_data.length}({completedQuestions.length}{' '}
          completed)
        </Text>
      </Box>

      <InstructionsBox>
        Point and click the correct IPA symbol into the blank spaces to
        transcribe the presented word. Syllabic consonant indicators, stress
        indicators, and syllable breaks have been provided for you.
        {quizData.questions_data.some((q) => q.audioUrl)
          ? ' Click the "Play Audio" button to hear the word.'
          : ''}
      </InstructionsBox>

      {/* Symbol Bank */}
      <Box>
        <BankHeading kind="symbol" mb={3}>
          <Tooltip
            label={isKeyboardOpen ? 'Hide IPA Keyboard' : 'Show IPA Keyboard'}
          >
            <IconButton
              aria-label="Toggle IPA Keyboard"
              icon={<MdKeyboard size={24} />}
              onClick={onToggleKeyboard}
              variant="brandBold"
              size="sm"
            />
          </Tooltip>
        </BankHeading>
        <IPAKeyboard
          symbolBankCategories={quizData.symbolBankCategories}
          customSymbols={shuffledHangmanBank}
          onSymbolClick={handleSymbolSelect}
          selectedSymbol={selectedSymbol}
          showTextArea={false}
          compact={true}
          hideInstructions={true}
          persistClickedSymbols={false}
          showCategoriesInCompact={!!quizData.symbolBankCategories}
          symbolSize="bank"
          maxW="100%"
        />
        {selectedSymbol && (
          <Text mt={3} fontSize="sm" fontWeight="medium" textAlign="center">
            Selected:{' '}
            <Text
              as="span"
              fontFamily="ipa"
              fontWeight="semibold"
              fontSize="lg"
            >
              {selectedSymbol}
            </Text>{' '}
            - Click on a blank space to place it
          </Text>
        )}
      </Box>

      {/* IPA Keyboard (Collapsible) */}
      <Collapse in={isKeyboardOpen} animateOpacity>
        <Box mb={4}>
          <IPAKeyboard
            onSymbolClick={handleKeyboardSymbolClick}
            onSymbolPreview={handleKeyboardSymbolPreview}
            // Focus sits on the page, not the keyboard, so let its Option/Alt
            // shortcuts fill the selected blank while it's open.
            captureShortcuts={
              isKeyboardOpen && activeBlankIndex !== null && !isCompleted
            }
            showTextArea={false}
            compact={false}
            hideInstructions={true}
            persistClickedSymbols={false}
            title="Full IPA Keyboard"
          />
          {activeBlankIndex !== null && (
            <Box
              mt={2}
              p={2}
              bg="blue.50"
              borderRadius="md"
              border="1px solid"
              borderColor="blue.200"
            >
              <Text fontSize="sm" color="blue.800">
                <Text as="span" fontWeight="bold">
                  Active Blank:
                </Text>{' '}
                Position {activeBlankIndex + 1} - Click a symbol above or use
                Option (Mac) / Alt (Windows) + letter shortcuts. The symbol will
                cycle in the blank space and be committed after 1 second.
              </Text>
            </Box>
          )}
        </Box>
      </Collapse>

      {/* Current Question. Stays on screen through the hold so the finished
          transcription is visible before the next word replaces it. */}
      {currentQuestion &&
        (!isCurrentQuestionComplete || isHolding || isReviewing) && (
          <Box
            border="2px solid"
            borderColor={showAsCorrect ? 'green.500' : 'brand.iris'}
            borderRadius="lg"
            p={6}
            bg={showAsCorrect ? 'surface.correct' : 'surface.card'}
            transition="background-color 0.2s ease, border-color 0.2s ease"
          >
            {showAsCorrect && (
              <Text fontSize="sm" fontWeight="bold" color="green.700" mb={2}>
                Correct
              </Text>
            )}
            <Flex align="center" gap={3} mb={2}>
              <Text fontSize="xl" fontWeight="bold">
                &ldquo;{currentQuestion.word}&rdquo;
              </Text>
              {currentQuestion.audioUrl && (
                <Button
                  size="sm"
                  leftIcon={<MdPlayArrow />}
                  onClick={() =>
                    new Audio(currentQuestion.audioUrl).play().catch(() => {})
                  }
                >
                  Play Audio
                </Button>
              )}
            </Flex>

            {/* Blank spaces */}
            {/* Vertical padding leaves room for marks printed above or below
              a blank. */}
            <Flex gap={2} align="center" py={4} mb={3}>
              {Array.from(
                { length: currentQuestion.blanks },
                (_, blankIndex) => {
                  const userAnswer = userAnswers[currentQuestion.id] || []
                  const isCorrect =
                    userAnswer[blankIndex] ===
                    currentQuestion.correctAnswer[blankIndex]
                  const hasAnswer = userAnswer[blankIndex] !== ''

                  const isActiveBlank = activeBlankIndex === blankIndex
                  const displaySymbol =
                    isActiveBlank && pendingSymbol
                      ? pendingSymbol
                      : userAnswer[blankIndex]

                  // Stress marks and syllable breaks are given to the learner
                  // rather than filled in, so they render as plain text between
                  // the blanks and are not clickable.
                  const marker = currentQuestion.markers?.[String(blankIndex)]
                  const diacriticKind =
                    currentQuestion.diacritics?.[String(blankIndex)]
                  const diacritic = diacriticKind
                    ? DIACRITIC_DISPLAY[diacriticKind]
                    : undefined

                  return (
                    <Fragment key={blankIndex}>
                      {marker && (
                        <Text
                          fontFamily="ipa"
                          className="ipa-text"
                          fontSize="lg"
                          fontWeight="semibold"
                          color="text.muted"
                          aria-label={
                            marker === '.'
                              ? 'syllable break'
                              : marker === 'ˈ'
                              ? 'primary stress'
                              : marker === 'ˌ'
                              ? 'secondary stress'
                              : marker
                          }
                        >
                          {marker}
                        </Text>
                      )}
                      <Box
                        minW="50px"
                        h="50px"
                        border="2px solid"
                        borderColor={
                          hasAnswer
                            ? isCorrect
                              ? 'green.500'
                              : 'red.500'
                            : isActiveBlank
                            ? 'blue.500'
                            : selectedSymbol
                            ? 'brand.iris'
                            : 'gray.300'
                        }
                        borderRadius="md"
                        display="flex"
                        alignItems="center"
                        justifyContent="center"
                        cursor="pointer"
                        bg={
                          isActiveBlank
                            ? 'blue.50'
                            : hasAnswer
                            ? 'gray.50'
                            : 'white'
                        }
                        onClick={() =>
                          handleBlankClick(currentQuestion.id, blankIndex)
                        }
                        onDoubleClick={() =>
                          handleClearBlank(currentQuestion.id, blankIndex)
                        }
                        _hover={{
                          bg: 'gray.100',
                          borderColor: 'brand.iris',
                        }}
                        transition="all 0.2s"
                        position="relative"
                        aria-label={
                          diacritic
                            ? `blank ${blankIndex + 1}, ${diacritic.label}`
                            : undefined
                        }
                      >
                        {diacritic && (
                          <Text
                            aria-hidden
                            position="absolute"
                            left="50%"
                            transform="translateX(-50%)"
                            {...(diacritic.above
                              ? { bottom: '100%', mb: '-6px' }
                              : { top: '100%', mt: '-14px' })}
                            fontFamily="ipa"
                            className="ipa-text"
                            fontSize="2xl"
                            fontWeight="bold"
                            lineHeight="1"
                            color="text.primary"
                            pointerEvents="none"
                          >
                            {diacritic.mark}
                          </Text>
                        )}
                        {displaySymbol ? (
                          <Text
                            fontSize="lg"
                            fontWeight="semibold"
                            fontFamily="ipa"
                            color={
                              isActiveBlank && pendingSymbol
                                ? 'blue.600'
                                : 'black'
                            }
                          >
                            {displaySymbol}
                          </Text>
                        ) : (
                          <Text color="gray.400" fontSize="sm">
                            _
                          </Text>
                        )}
                      </Box>
                    </Fragment>
                  )
                },
              )}
            </Flex>
          </Box>
        )}

      {/* Brief per-question feedback while mid-quiz (the lesson-level
          celebration handles the final completion across all quiz types). */}
      {isCurrentQuestionComplete &&
        !isReviewing &&
        remainingQuestions.length > 0 && (
          <Box
            border="1px solid"
            borderColor="green.300"
            borderRadius="lg"
            p={3}
            bg="green.50"
            textAlign="center"
          >
            <Text fontSize="sm" fontWeight="bold" color="green.800">
              ✓ Correct! Moving to next question…
            </Text>
          </Box>
        )}

      <QuizNavigation
        currentQuestion={currentQuestionIndex + 1}
        totalQuestions={quizData.questions_data.length}
        onPrevious={() => goToQuestion(currentQuestionIndex - 1)}
        onNext={() => goToQuestion(currentQuestionIndex + 1)}
        onFinish={handleFinish}
        isNextDisabled={
          isLastQuestion
            ? !isQuizValid || isLoading
            : !isCurrentQuestionComplete
        }
        isCompleted={isCompleted}
        disabledReason={
          isLastQuestion
            ? 'Complete every word to finish'
            : 'Complete this word to continue'
        }
      />
    </VStack>
  )
}

export default HangmanIPAExercise
