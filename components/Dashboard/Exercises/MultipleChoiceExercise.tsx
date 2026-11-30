/* eslint-disable react/no-unescaped-entities */
import React, { useState, useEffect, useMemo } from 'react'
import { renderUnderlined } from './UnderlineMarkup'
import {
  Button,
  Box,
  Text,
  SimpleGrid,
  Icon,
  Flex,
  Link,
  useToast,
} from '@chakra-ui/react'
import { MdAutoAwesome, MdOpenInNew, MdPlayArrow } from 'react-icons/md'
import useQuiz from './utils'
import { AnswerOption } from './QuizTypes'
import QuizNavigation from './QuizNavigation'
import QuizSkeleton from './QuizSkeleton'
import { shuffleArray } from './shuffle'
import { postQuizAnswers, fetchQuizProgress } from './quizApi'
import InstructionsBox from './InstructionsBox'
import { Callout } from './Callout'
import { useExerciseDraft } from './useExerciseDraft'

/** Picks ({questionId: optionId}) and which part is on screen. */
interface MultipleChoiceDraft {
  selected: Record<number, number>
  part: number
}

interface MultipleChoiceQuizProps {
  lessonId: number
  quizIndex: number
  onComplete: () => void
}

const AudioButton: React.FC<{ audioUrl: string }> = ({ audioUrl }) => {
  const [audio] = useState(new Audio(audioUrl))

  const playAudio = () => {
    audio.play()
  }

  return (
    <Button
      onClick={playAudio}
      size="md"
      leftIcon={<MdPlayArrow size={22} />}
      flexShrink={0}
    >
      Play Audio
    </Button>
  )
}

// The dictionary caution is about transcribing words; it doesn't apply to
// matching connected speech to an audio clip (9B Connected Speech Matching).
const QUIZ_IDS_WITHOUT_DICTIONARY_NOTE = new Set([24])

const MultipleChoiceQuiz: React.FC<MultipleChoiceQuizProps> = ({
  lessonId,
  quizIndex,
  onComplete,
}) => {
  const { quizzes } = useQuiz(lessonId)
  const [selectedAnswers, setSelectedAnswers] = useState<
    Record<number, number>
  >({})
  const [currentPart, setCurrentPart] = useState(1)
  const [shuffledPart1Questions, setShuffledPart1Questions] = useState<any[]>(
    [],
  )
  const [shuffledPart2Questions, setShuffledPart2Questions] = useState<any[]>(
    [],
  )
  const [isCompleted, setIsCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [progressLoaded, setProgressLoaded] = useState(false)
  const toast = useToast()

  const quizData = useMemo(() => {
    return quizzes?.find((quiz) => quiz.order === quizIndex)
  }, [quizzes, quizIndex])

  // Answer options are authored with the correct choice in a predictable slot,
  // so shuffle them per question. Memoised on the option ids so the order holds
  // steady while a learner works through a question and only re-rolls when a
  // different quiz actually loads.
  const optionsSignature = (quizData?.questions ?? [])
    .map(
      (question: any) =>
        `${question.id}:${(question.answerOptions ?? [])
          .map((option: AnswerOption) => option.id)
          .join(',')}`,
    )
    .join('|')

  const shuffledOptionsByQuestion = useMemo(() => {
    const byQuestion: Record<number, AnswerOption[]> = {}
    ;(quizData?.questions ?? []).forEach((question: any) => {
      byQuestion[question.id] = shuffleArray(question.answerOptions ?? [])
    })
    return byQuestion
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsSignature])

  useEffect(() => {
    if (quizData?.questions) {
      const part1 = quizData.questions.filter(
        (question) => question.categories?.[0] !== undefined,
      )
      const part2 = quizData.questions.filter(
        (question) => question.categories?.[0] === undefined,
      )

      setShuffledPart1Questions(part1)
      setShuffledPart2Questions(part2)
    }
  }, [quizData?.questions])

  // Use the order-matched quiz for progress/submission. A lesson can have
  // more than one multipleChoice quiz (e.g. "Multiple Choice Transcription"
  // and "Regional Options"); keying off quizType alone would always resolve
  // to the first one and conflate their progress/answers.
  const multipleChoiceQuiz = quizData

  // Load saved progress when component mounts
  useEffect(() => {
    const loadProgress = async () => {
      if (!multipleChoiceQuiz) return

      try {
        const data = await fetchQuizProgress(multipleChoiceQuiz.id, lessonId)
        if (data) {
          // Restore saved answers
          const savedAnswers: Record<number, number> = {}
          data.answers.forEach((answer) => {
            savedAnswers[answer.questionId] = parseInt(answer.textAnswer)
          })
          if (data.answers.length > 0) setSelectedAnswers(savedAnswers)

          // Older attempts could be finished with a wrong pick recorded. Don't
          // treat those as completed: that would lock the wrong answer in place
          // and leave the learner no way to correct it.
          const allSavedCorrect = multipleChoiceQuiz.questions.every(
            (question) => {
              const correct = question.answerOptions.find(
                (option) => option.isCorrect,
              )
              return !correct || savedAnswers[question.id] === correct.id
            },
          )
          setIsCompleted(data.isCompleted && allSavedCorrect)
        }
      } catch (error) {
        console.error('Error loading quiz progress:', error)
      } finally {
        setProgressLoaded(true)
      }
    }

    loadProgress()
  }, [multipleChoiceQuiz, lessonId])

  // Keep unfinished picks on this device until Finish. Keyed by question and
  // option id, so the shuffled option order doesn't matter.
  useExerciseDraft<MultipleChoiceDraft>({
    lessonId,
    quizId: multipleChoiceQuiz?.id,
    ready: progressLoaded,
    isCompleted,
    value: { selected: selectedAnswers, part: currentPart },
    isEmpty: (d) => d.part === 1 && Object.keys(d.selected).length === 0,
    parse: (raw) => {
      const d = raw as Partial<MultipleChoiceDraft> | null
      if (!multipleChoiceQuiz || !d || typeof d.selected !== 'object')
        return null
      const selected: Record<number, number> = {}
      for (const question of multipleChoiceQuiz.questions) {
        const optionId = (d.selected as Record<string, unknown>)?.[question.id]
        if (question.answerOptions.some((o) => o.id === optionId))
          selected[question.id] = optionId as number
      }
      return { selected, part: d.part === 2 ? 2 : 1 }
    },
    onRestore: (d) => {
      setSelectedAnswers((prev) => ({ ...prev, ...d.selected }))
      setCurrentPart(d.part)
    },
  })

  const handleAnswerSelect = (questionId: number, answerId: number) => {
    // Once completed, answers are locked in place until "Try again".
    if (isCompleted) return
    setSelectedAnswers((prevAnswers) => ({
      ...prevAnswers,
      [questionId]: answerId,
    }))
  }

  const isQuestionCorrect = (questionId: number) => {
    const selectedAnswer = selectedAnswers[questionId]
    const question = multipleChoiceQuiz?.questions.find(
      (q) => q.id === questionId,
    )
    const correctOption = question?.answerOptions.find(
      (option) => option.isCorrect,
    )
    return selectedAnswer === correctOption?.id
  }

  const underlineText = (text: string, category: string) => {
    if (category === 'Last Two') {
      return (
        <Text as="span">
          {text.slice(0, -2)}
          <Text as="u">{text.slice(-2)}</Text>
        </Text>
      )
    } else if (category === 'Last Three') {
      return (
        <Text as="span">
          {text.slice(0, -3)}
          <Text as="u">{text.slice(-3)}</Text>
        </Text>
      )
    } else if (category === 'First') {
      return (
        <Text as="span">
          <Text as="u">{text.slice(0, 1)}</Text>
          {text.slice(1)}
        </Text>
      )
    } else if (category === 'First Two') {
      return (
        <Text as="span">
          <Text as="u">{text.slice(0, 2)}</Text>
          {text.slice(2)}
        </Text>
      )
    }
    return text
  }

  const handlePreviousPart = () => {
    if (currentPart === 2) {
      setCurrentPart(1)
    }
  }

  const handleNextPart = () => {
    if (currentPart === 1) {
      setCurrentPart(2)
    }
  }

  const handleFinish = async () => {
    await submitQuiz()
    onComplete()
  }

  const submitQuiz = async () => {
    if (!multipleChoiceQuiz) return

    setIsLoading(true)
    try {
      // Prepare answers in the format expected by the API
      const answersToSubmit = Object.entries(selectedAnswers).map(
        ([questionId, answerId]) => ({
          questionId: parseInt(questionId),
          textAnswer: answerId.toString(),
        }),
      )

      const ok = await postQuizAnswers({
        quizId: multipleChoiceQuiz.id,
        lessonId,
        answers: answersToSubmit,
      })

      if (ok) {
        setIsCompleted(true)
      } else {
        console.error('Failed to submit quiz')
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
      toast({
        title: 'Error',
        description: 'Failed to save your answers. Please try again.',
        status: 'error',
        duration: 3000,
        isClosable: true,
      })
    } finally {
      setIsLoading(false)
    }
  }

  const isPartComplete = (part: number) => {
    const questions =
      part === 1 ? shuffledPart1Questions : shuffledPart2Questions
    // Every question in the part must have the *correct* option picked, not
    // just any option, before the learner can move on or finish.
    return questions.every((question) => isQuestionCorrect(question.id))
  }

  const renderQuestion = (question: any) => (
    <Box
      key={question.id}
      width="100%"
      bg="surface.card"
      border="1px solid"
      borderColor="border.subtle"
      borderRadius="lg"
      p={{ base: 4, md: 5 }}
    >
      <Flex alignItems="center" mb={4}>
        {/* Symbol prompts carry combining diacritics (e.g. the breve in
            [aɪ̆ə̆]); the body font mispositions them, so render the
            prompt in the IPA stack like the answer buttons already do. */}
        <Text fontFamily="ipa" fontWeight="bold" mr={4} fontSize="2xl">
          {question.text?.includes('{')
            ? renderUnderlined(question.text)
            : question.categories && question.categories.length > 0
            ? underlineText(question.text, question.categories[0])
            : question.text}
        </Text>
        {question.audioUrl && <AudioButton audioUrl={question.audioUrl} />}
      </Flex>
      {/* Options size to their content instead of stretching across a grid:
          most are a single IPA symbol, but some are whole words. Wrapping
          keeps them tight on desktop and reflows them on tablet/phone. */}
      <Flex wrap="wrap" gap={{ base: 2, md: 3 }} width="100%">
        {(shuffledOptionsByQuestion[question.id] ?? question.answerOptions).map(
          (option: AnswerOption) => (
            <Button
              key={option.id}
              onClick={() => handleAnswerSelect(question.id, option.id)}
              fontFamily="ipa"
              fontSize={{ base: 'md', md: 'lg' }}
              minW={{ base: '60px', md: '68px' }}
              maxW="100%"
              h="auto"
              px={{ base: 3, md: 4 }}
              py={{ base: 2, md: 2.5 }}
              whiteSpace="normal"
              variant={
                selectedAnswers[question.id] === option.id ? 'solid' : 'outline'
              }
              colorScheme={
                selectedAnswers[question.id] === option.id
                  ? isQuestionCorrect(question.id)
                    ? 'green'
                    : 'red'
                  : 'gray'
              }
            >
              {renderUnderlined(option.optionText)}
            </Button>
          ),
        )}
      </Flex>
      {(() => {
        const selectedId = selectedAnswers[question.id]
        if (!selectedId) return null
        const isCorrect = isQuestionCorrect(question.id)
        const selected = question.answerOptions.find(
          (o: AnswerOption) => o.id === selectedId,
        )
        if (!selected) return null
        // Feedback used to be hidden whenever the answer was right, but several
        // notes are written to explain the *correct* transcription (the
        // devoiced [ɹ̥] in "crib", the unvoiced [ʍ] in "question") and are
        // meant to appear once it's been found.
        if (isCorrect && !selected.feedback) return null
        return (
          <Box mt={3}>
            {/* A note on the right answer teaches something new, so it gets
                the green answer callout; a note on a wrong pick stays a
                short orange aside. */}
            {selected.feedback &&
              (isCorrect ? (
                <Callout tone="answer" label="Good to know" mt={0}>
                  {selected.feedback}
                </Callout>
              ) : (
                <Text
                  fontSize="sm"
                  fontStyle="italic"
                  color="orange.600"
                  mb={2}
                >
                  {selected.feedback}
                </Text>
              ))}
            {/* Hearing the wrong choice read aloud is how the learner works out
                why it's wrong, so it only appears once they've picked it. */}
            {selected.audioUrl && (
              <Flex align="center" gap={2}>
                <Text fontSize="sm" color="text.muted">
                  {isCorrect
                    ? 'Hear your answer:'
                    : 'Hear this selection spoken to understand why it’s incorrect.'}
                </Text>
                <AudioButton audioUrl={selected.audioUrl} />
              </Flex>
            )}
          </Box>
        )
      })()}
    </Box>
  )

  // A quiz is "two-part" only when some questions carry a category (the
  // Consonants/Vowels symbol⇄word exercise). Otherwise it's a single-page
  // quiz (e.g. word→transcription multiple choice) and we skip the empty
  // first part and its symbol-matching instructions.
  const hasParts = shuffledPart1Questions.length > 0

  if (!multipleChoiceQuiz) return <QuizSkeleton />

  return (
    <Box>
      <Box
        position="sticky"
        top="0"
        bg="surface.card"
        zIndex="1"
        py={4}
        borderColor="border.subtle"
      >
        {/* A quiz can carry its own wording. The fallbacks below infer it
            from the quiz shape, which is right for the symbol⇄word
            exercises but wrong for anything one-off. */}
        <InstructionsBox
          mb={4}
          text={
            multipleChoiceQuiz.instructions ||
            (!hasParts
              ? 'Choose the correct transcription for the presented word in a General American Dialect.'
              : currentPart === 1
              ? 'Choose the correct symbol that matches the sound in the underlined part of the word. Click the "Play Audio" button to hear the word.'
              : 'Choose the correct word that contains the sound of the presented symbol. Click the "Play Audio" button to hear the symbol.')
          }
        />
        {(!hasParts || currentPart === 1) &&
          !QUIZ_IDS_WITHOUT_DICTIONARY_NOTE.has(multipleChoiceQuiz.id) && (
            <Flex
              mb={8}
              gap={3}
              align="flex-start"
              bg="accent.subtle"
              borderLeft="4px solid"
              borderColor="brand.iris"
              borderRadius="md"
              p={4}
            >
              <Icon
                as={MdAutoAwesome}
                color="brand.iris"
                boxSize={5}
                mt="2px"
                flexShrink={0}
                aria-hidden
              />
              <Text fontFamily="body" fontSize="sm" color="text.accent">
                Note: when doing these exercises you may be tempted to check a
                dictionary to help you with these answers – we caution you that
                the dictionary&apos;s transcription may be more broad than what
                we are teaching you, therefore not as helpful. When in doubt,
                check the{' '}
                {/* Opens the Module 2 handout (resource 9) in a new tab via a
                    freshly signed link, so the exercise keeps its place. */}
                <Link
                  href="/api/resource/9"
                  isExternal
                  fontWeight="semibold"
                  color="brand.iris"
                  textDecoration="underline"
                  textUnderlineOffset="2px"
                >
                  &ldquo;Expanded Lexical Sets&rdquo; worksheet
                  <Icon as={MdOpenInNew} boxSize={3.5} ml={1} mb="-2px" />
                </Link>{' '}
                from module 2.
              </Text>
            </Flex>
          )}
      </Box>
      {/* Question cards pair up on wide screens so the options don't trail
          off into empty space, and fall back to one column on iPad/mobile. */}
      {hasParts && currentPart === 1 && (
        <SimpleGrid
          columns={{ base: 1, lg: 2 }}
          spacing={{ base: 4, md: 5 }}
          alignItems="start"
        >
          {shuffledPart1Questions.map(renderQuestion)}
        </SimpleGrid>
      )}
      {(!hasParts || currentPart === 2) && (
        <SimpleGrid
          columns={{ base: 1, lg: 2 }}
          spacing={{ base: 4, md: 5 }}
          alignItems="start"
        >
          {shuffledPart2Questions.map(renderQuestion)}
        </SimpleGrid>
      )}
      <QuizNavigation
        currentQuestion={hasParts ? currentPart : 1}
        totalQuestions={hasParts ? 2 : 1}
        onPrevious={handlePreviousPart}
        onNext={handleNextPart}
        onFinish={handleFinish}
        isNextDisabled={
          !isPartComplete(hasParts ? currentPart : 2) || isLoading
        }
        isCompleted={isCompleted}
        disabledReason="Choose the correct answer for every question to continue."
      />
    </Box>
  )
}

export default MultipleChoiceQuiz
