import React, { useEffect, useMemo, useState } from 'react'
import {
  Box,
  Button,
  Flex,
  Text,
  Wrap,
  WrapItem,
  useToast,
} from '@chakra-ui/react'
import useQuiz from './utils'
import { AnswerOption } from './QuizTypes'
import QuizNavigation from './QuizNavigation'
import QuizSkeleton from './QuizSkeleton'
import { shuffleArray } from './shuffle'
import { postQuizAnswers, fetchQuizProgress } from './quizApi'
import Callout from './Callout'
import InstructionsBox from './InstructionsBox'
import { BankHeading, WORD_BANK_BUTTON } from './bank'
import { useExerciseDraft } from './useExerciseDraft'

// Tap-to-place: the learner taps transcriptions from a bank into blanks, in
// order. Two shapes share it:
//
// - 10B Syllabic Stress: Noun vs. Verb. The blanks sit inside the sentence,
//   authored as "Address — “We will ___ the crowd at this ___.”".
// - CP2 Hamlet's Advice pt. 1. The text is a line of the monologue with no
//   blanks; the learner builds its transcription in a row of slots beneath,
//   one per word, from a bank that also holds decoys.
//
// Correct options (isCorrect) are the answer in order (the API returns options
// sorted by id); the rest are decoys.

const BLANK = '___'
const WORD_MARKER = ' — '

type Placement = (number | null)[]

/** Placed option ids per blank, which questions were checked, and position. */
interface StressPlacementDraft {
  placements: Record<number, Placement>
  checked: Record<number, boolean>
  questionIndex: number
}

interface StressPlacementProps {
  lessonId: number
  quizIndex: number
  onComplete: () => void
}

const StressPlacementExercise: React.FC<StressPlacementProps> = ({
  lessonId,
  quizIndex,
  onComplete,
}) => {
  const { quizzes } = useQuiz(lessonId)
  const quiz = useMemo(
    () => quizzes?.find((q) => q.order === quizIndex),
    [quizzes, quizIndex],
  )
  const [questionIndex, setQuestionIndex] = useState(0)
  const [placements, setPlacements] = useState<Record<number, Placement>>({})
  const [checked, setChecked] = useState<Record<number, boolean>>({})
  const [isCompleted, setIsCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [progressLoaded, setProgressLoaded] = useState(false)
  const toast = useToast()

  const question = quiz?.questions[questionIndex]

  // Options come back in answer order, which would give the answer away.
  const optionsSignature = (quiz?.questions ?? [])
    .map((q) => q.answerOptions.map((o) => o.id).join(','))
    .join('|')
  const shuffledByQuestion = useMemo(() => {
    const out: Record<number, AnswerOption[]> = {}
    ;(quiz?.questions ?? []).forEach((q) => {
      out[q.id] = shuffleArray(q.answerOptions)
    })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsSignature])

  useEffect(() => {
    if (!quiz) return
    fetchQuizProgress(quiz.id, lessonId)
      .then((data) => {
        if (!data) return
        setIsCompleted(data.isCompleted)
        const restored: Record<number, Placement> = {}
        const restoredChecked: Record<number, boolean> = {}
        data.answers.forEach((a) => {
          try {
            const parsed = JSON.parse(a.textAnswer)
            if (Array.isArray(parsed)) {
              restored[a.questionId] = parsed
              restoredChecked[a.questionId] = true
            }
          } catch {
            // Answers saved before this became a placement exercise aren't
            // arrays; leave those questions empty.
          }
        })
        // Saved answers fill in around this session's, never over them: a
        // refetch mid-quiz used to wipe placements, and the submit then
        // missed questions and was rejected.
        setPlacements((prev) => ({ ...restored, ...prev }))
        setChecked((prev) => ({ ...restoredChecked, ...prev }))
      })
      .catch((error) => console.error('Error loading quiz progress:', error))
      .finally(() => setProgressLoaded(true))
    // Keyed on the id: the quiz object is rebuilt on every quizzes refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz?.id, lessonId])

  // Keep unfinished placements on this device until Finish. Placements hold
  // option ids per blank, so the shuffled bank doesn't matter.
  useExerciseDraft<StressPlacementDraft>({
    lessonId,
    quizId: quiz?.id,
    ready: progressLoaded,
    isCompleted,
    value: { placements, checked, questionIndex },
    isEmpty: (d) =>
      d.questionIndex === 0 &&
      Object.values(d.placements).every((p) => p.every((id) => id === null)),
    parse: (raw) => {
      const d = raw as Partial<StressPlacementDraft> | null
      if (!quiz || !d || typeof d.placements !== 'object' || !d.placements)
        return null
      const placementsOut: Record<number, Placement> = {}
      const checkedOut: Record<number, boolean> = {}
      for (const q of quiz.questions) {
        const optionIds = new Set(q.answerOptions.map((o) => o.id))
        const p = (d.placements as Record<string, unknown>)[q.id]
        if (!Array.isArray(p)) continue
        placementsOut[q.id] = p.map((id) =>
          typeof id === 'number' && optionIds.has(id) ? id : null,
        )
        if ((d.checked as Record<string, unknown> | undefined)?.[q.id] === true)
          checkedOut[q.id] = true
      }
      const index = Number(d.questionIndex)
      return {
        placements: placementsOut,
        checked: checkedOut,
        questionIndex:
          Number.isInteger(index) && index >= 0
            ? Math.min(index, quiz.questions.length - 1)
            : 0,
      }
    },
    onRestore: (d) => {
      setPlacements((prev) => ({ ...prev, ...d.placements }))
      setChecked((prev) => ({ ...prev, ...d.checked }))
      setQuestionIndex(d.questionIndex)
    },
  })

  if (!quiz || !question) return <QuizSkeleton />

  const [word, sentence] = question.text.includes(WORD_MARKER)
    ? question.text.split(WORD_MARKER)
    : [undefined, question.text]
  const parts = sentence.split(BLANK)
  const isInline = parts.length > 1
  const correctOrder = question.answerOptions.filter((o) => o.isCorrect)
  const blankCount = isInline ? parts.length - 1 : correctOrder.length
  const placement: Placement =
    placements[question.id] ?? Array(blankCount).fill(null)
  const isChecked = !!checked[question.id] || isCompleted
  const isLocked = isChecked
  const allFilled =
    placement.length === blankCount && placement.every((id) => id !== null)
  const optionById = (id: number | null) =>
    question.answerOptions.find((o) => o.id === id)
  // By text, so two identical words in a line are interchangeable.
  const isBlankCorrect = (i: number) =>
    optionById(placement[i])?.optionText === correctOrder[i]?.optionText
  const isQuestionCorrect =
    allFilled && placement.every((_, i) => isBlankCorrect(i))
  const bank = (shuffledByQuestion[question.id] ?? []).filter(
    (o) => !placement.includes(o.id),
  )

  const setPlacement = (next: Placement) =>
    setPlacements((prev) => ({ ...prev, [question.id]: next }))

  const placeOption = (optionId: number) => {
    if (isLocked) return
    const slot = placement.indexOf(null)
    if (slot === -1) return
    const next = [...placement]
    next[slot] = optionId
    setPlacement(next)
  }

  const clearBlank = (i: number) => {
    if (isLocked || placement[i] === null) return
    const next = [...placement]
    next[i] = null
    setPlacement(next)
  }

  const retry = () => {
    setPlacement(Array(blankCount).fill(null))
    setChecked((prev) => ({ ...prev, [question.id]: false }))
  }

  const submitQuiz = async () => {
    setIsLoading(true)
    try {
      const ok = await postQuizAnswers({
        quizId: quiz.id,
        lessonId,
        answers: Object.entries(placements).map(([questionId, p]) => ({
          questionId: parseInt(questionId),
          textAnswer: JSON.stringify(p),
        })),
      })
      if (ok) {
        setIsCompleted(true)
        onComplete()
      } else {
        toast({
          title: 'Error',
          description: 'Failed to save your answers. Please try again.',
          status: 'error',
          duration: 3000,
          isClosable: true,
        })
      }
    } catch (error) {
      console.error('Error submitting quiz:', error)
    } finally {
      setIsLoading(false)
    }
  }

  const handleNext = async () => {
    if (questionIndex === quiz.questions.length - 1) {
      if (!isCompleted) await submitQuiz()
    } else {
      setQuestionIndex((i) => i + 1)
    }
  }

  const renderBlank = (i: number) => (
    <Button
      key={i}
      as="span"
      role="button"
      mx={1}
      minW={isInline ? '7rem' : '4rem'}
      size="md"
      className="ipa-text"
      fontSize="lg"
      variant="outline"
      borderStyle={placement[i] === null ? 'dashed' : 'solid'}
      colorScheme={isChecked ? (isBlankCorrect(i) ? 'green' : 'red') : 'purple'}
      cursor={isLocked || placement[i] === null ? 'default' : 'pointer'}
      onClick={() => clearBlank(i)}
      aria-label={
        placement[i] === null
          ? `Blank ${i + 1}, empty`
          : `Blank ${i + 1}: ${
              optionById(placement[i])?.optionText
            }. Tap to remove`
      }
    >
      {optionById(placement[i])?.optionText ?? ' '}
    </Button>
  )

  return (
    <Box>
      <InstructionsBox text={quiz.instructions} mb={4} />
      {word && (
        <Text
          fontSize="sm"
          fontWeight="bold"
          textTransform="uppercase"
          letterSpacing="wide"
          color="brand.iris"
          mb={2}
        >
          {word}
        </Text>
      )}
      {isInline ? (
        <Text fontSize="xl" fontWeight="bold" lineHeight="tall">
          {parts.map((part, i) => (
            <React.Fragment key={i}>
              {part}
              {i < blankCount && renderBlank(i)}
            </React.Fragment>
          ))}
        </Text>
      ) : (
        <>
          <Text fontSize="xl" fontWeight="bold">
            “{sentence}”
          </Text>
          <Wrap spacing={2} mt={4}>
            {placement.map((_, i) => (
              <WrapItem key={i}>{renderBlank(i)}</WrapItem>
            ))}
          </Wrap>
        </>
      )}

      {!isLocked && (
        <Box mt={6}>
          <BankHeading kind="word" />
          <Wrap spacing={3}>
            {bank.map((option) => (
              <WrapItem key={option.id}>
                <Button
                  className="ipa-text"
                  {...WORD_BANK_BUTTON}
                  variant="brandWhite"
                  onClick={() => placeOption(option.id)}
                >
                  {option.optionText}
                </Button>
              </WrapItem>
            ))}
          </Wrap>
        </Box>
      )}

      {!isLocked && (
        <Button
          mt={6}
          variant="brandBold"
          isDisabled={!allFilled}
          onClick={() =>
            setChecked((prev) => ({ ...prev, [question.id]: true }))
          }
        >
          Check Answer
        </Button>
      )}

      {isChecked && allFilled && (
        <Flex mt={6} direction="column" gap={1}>
          <Text
            fontWeight="bold"
            color={isQuestionCorrect ? 'green.600' : 'red.600'}
          >
            {isQuestionCorrect ? 'Correct!' : 'Not quite.'}
          </Text>
          {/* A wrong answer stays on screen until the learner chooses to
              retry; the answer itself only shows once the quiz is done. */}
          {!isQuestionCorrect && !isCompleted && (
            <Button
              alignSelf="flex-start"
              mt={2}
              variant="brandBold"
              onClick={retry}
            >
              Retry
            </Button>
          )}
          {!isQuestionCorrect && isCompleted && (
            <Callout tone="answer" label="Correct order" ipa mt={1}>
              {correctOrder
                .map((o) => o.optionText)
                .join(isInline ? ' … ' : ' ')}
            </Callout>
          )}
        </Flex>
      )}

      <QuizNavigation
        currentQuestion={questionIndex + 1}
        totalQuestions={quiz.questions.length}
        onPrevious={() => setQuestionIndex((i) => Math.max(0, i - 1))}
        onNext={handleNext}
        onFinish={handleNext}
        isNextDisabled={!(isChecked && isQuestionCorrect) || isLoading}
        isCompleted={isCompleted}
        disabledReason={
          isChecked
            ? isQuestionCorrect
              ? undefined
              : 'Retry to get this one right before continuing'
            : allFilled
            ? 'Check your answer to continue'
            : 'Fill every blank to continue'
        }
      />
    </Box>
  )
}

export default StressPlacementExercise
