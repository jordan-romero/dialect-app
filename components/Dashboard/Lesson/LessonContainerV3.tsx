import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  Box,
  Text,
  Button,
  Flex,
  Alert,
  AlertIcon,
  Image,
  Icon,
} from '@chakra-ui/react'
import { MdAutoAwesome } from 'react-icons/md'
import { FiArrowLeft, FiArrowRight, FiCheck } from 'react-icons/fi'
import { keyframes } from '@emotion/react'
import { Lesson } from '../Course/courseTypes'

// Subtle fade+slide as each lesson step comes in (on Next/Previous).
const stepIn = keyframes`
  0% { opacity: 0; transform: translateY(10px); }
  100% { opacity: 1; transform: translateY(0); }
`
import { lessonTypeComponentMap } from './utils'
import DragAndDropExercise from '../Exercises/DragAndDropExercise/DragAndDropExercise'
import MultipleChoiceExercise from '../Exercises/MultipleChoiceExercise'
import ShortAnswerExercise from '../Exercises/ShortAnswerExercise'
import StressPlacementExercise from '../Exercises/StressPlacementExercise'
import LineBuilderExercise from '../Exercises/LineBuilderExercise'
import SymbolExercise from '../Exercises/SymbolExercise'
import LessonDescription from './LessonDescription'
import Paper from '../../theme/Paper'
import LessonOutro from './LessonOutro'
import CourseComplete from './CourseComplete'
import { ConsonantRectangleExercise } from '../Exercises/ConsonantRectangleExercise'
import { RepeatAfterMeExercise } from '../Exercises/RepeatAfterMeExercise'
import { QuizCelebration } from '../Exercises/QuizCelebration'
import IframeWithSkeleton, { googleDocViewerUrl } from './IframeWithSkeleton'
import { resourceIntro, EXTERNAL_LINK_RETURN_NOTE } from './resourceIntros'
import { useIpaAutoOpen, useIpaKeyboard } from '../../Community/IpaKeyboardPip'
import { CorrectionsExercise } from '../Exercises/CorrectionsExercise'
import { LexicalChartExercise } from '../Exercises/LexicalChartExercise'
import { HangmanIPAExercise } from '../Exercises/HangmanIPAExercise'
import LockedLessonPaywall from './LockedLessonPaywall'
import SoundOnNote, { AUDIO_QUIZ_TYPES } from '../Exercises/SoundOnNote'
import { expandLessonSteps, orderedResources } from './lessonOutline'
import BuildDiphthongsExercise from '../Exercises/BuildDiphthongsExercise'
import VowelQuadBuilderExercise from '../Exercises/VowelQuadBuilderExercise'
import MatchingExercise from '../Exercises/MatchingExercise'
import { clearDraft } from '../Exercises/useExerciseDraft'

type LessonContainerProps = {
  lesson: Lesson
  onLessonComplete: () => void
  /** Ignore the saved step and open on the first one (reviewing a completed
   *  lesson from the lesson list). */
  startAtBeginning?: boolean
  /** The learner has finished this lesson before: every item on the lesson
   *  homepage becomes a shortcut to its step. */
  isLessonComplete?: boolean
}

const stepStorageKey = (lessonId: number) => `aa:lesson:${lessonId}:step`

const LessonContainerV3: React.FC<LessonContainerProps> = ({
  lesson,
  onLessonComplete,
  startAtBeginning = false,
  isLessonComplete = false,
}) => {
  // Lessons can opt out of the IPA keyboard popping open the moment a field
  // is focused (autoOpenIpaKeyboard = false); it stays available on the
  // exercise's own "IPA Keyboard" button. Defaults to on.
  useIpaAutoOpen(lesson.autoOpenIpaKeyboard !== false)

  // Resume where the learner left off: read the saved step for this lesson.
  // (CourseContainer keys this component by lesson id, so this initializer
  // re-runs whenever a different lesson is opened.) A completed lesson
  // reopened from the lesson list starts over instead.
  const [currentStepIndex, setCurrentStepIndex] = useState(() => {
    if (startAtBeginning || typeof window === 'undefined') return 0
    const saved = Number(window.localStorage.getItem(stepStorageKey(lesson.id)))
    return Number.isInteger(saved) && saved > 0 ? saved : 0
  })
  const [isMarkingComplete, setIsMarkingComplete] = useState(false)
  const [completedQuizzes, setCompletedQuizzes] = useState<number[]>([])
  const [quizCompletionStatus, setQuizCompletionStatus] = useState<{
    [quizId: number]: boolean
  }>({})
  /** File-based quizzes (e.g. vowel quad) report when all answers are correct so we can unlock Next */
  const [fileBasedQuizAllCorrect, setFileBasedQuizAllCorrect] = useState<
    Set<number>
  >(new Set())
  /**
   * Quizzes the learner has cleared at least once — either earlier (loaded from
   * the server) or during this visit. "Try again" resets the exercise itself but
   * deliberately does NOT clear this, so redoing a quiz you've already passed
   * never re-locks forward navigation.
   */
  const [everCompletedQuizIds, setEverCompletedQuizIds] = useState<Set<number>>(
    new Set(),
  )
  // Bumped per quiz to force a fresh remount on "Try again".
  const [retryNonce, setRetryNonce] = useState<{ [quizId: number]: number }>({})
  // Quiz id currently showing the completion celebration (Siri-style pulse).
  const [celebratingQuizId, setCelebratingQuizId] = useState<number | null>(
    null,
  )

  const quizIdsKey = useMemo(
    () => (lesson.quiz?.length ? lesson.quiz.map((q) => q.id).join(',') : ''),
    [lesson.quiz],
  )

  const lessonRef = useRef(lesson)
  lessonRef.current = lesson

  // Load quiz completion status from database
  useEffect(() => {
    const loadQuizCompletionStatus = async () => {
      const quizzes = lessonRef.current.quiz
      if (!quizzes || quizzes.length === 0) return

      try {
        const completionPromises = quizzes.map(async (quiz) => {
          const response = await fetch(
            `/api/userQuizProgress?quizId=${quiz.id}&lessonId=${lessonRef.current.id}`,
          )
          if (response.ok) {
            const data = await response.json()
            return { quizId: quiz.id, isCompleted: data.isCompleted }
          }
          return { quizId: quiz.id, isCompleted: false }
        })

        const results = await Promise.all(completionPromises)
        const completionMap = results.reduce((acc, { quizId, isCompleted }) => {
          acc[quizId] = isCompleted
          return acc
        }, {} as { [quizId: number]: boolean })

        setQuizCompletionStatus(completionMap)
        setEverCompletedQuizIds((prev) => {
          const next = new Set(prev)
          Object.entries(completionMap).forEach(([quizId, done]) => {
            if (done) next.add(Number(quizId))
          })
          return next
        })

        // Also update completedQuizzes for backward compatibility
        const completedOrders = quizzes
          .filter((quiz) => completionMap[quiz.id])
          .map((quiz) => quiz.order)
        setCompletedQuizzes(completedOrders)
      } catch (error) {
        console.error('Error loading quiz completion status:', error)
      }
    }

    loadQuizCompletionStatus()
  }, [lesson.id, quizIdsKey])

  // Expand the stored outline into the concrete sequence the learner walks
  // through — one resource per resource step, in authored order — so Next moves
  // through each resource, video, and quiz one at a time. Pure call; safe to run
  // before the guard below (returns [] when the lesson has no steps).
  const steps = expandLessonSteps(lesson)

  // If a saved step is now out of range (e.g. the lesson's steps changed),
  // clamp it back into bounds. (Kept above the early return so hook order is
  // stable on every render — react-hooks/rules-of-hooks.)
  useEffect(() => {
    if (currentStepIndex > steps.length - 1) {
      setCurrentStepIndex(Math.max(0, steps.length - 1))
    }
  }, [steps.length, currentStepIndex])

  // Remember where the learner is so they resume here next time.
  useEffect(() => {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(
      stepStorageKey(lesson.id),
      String(currentStepIndex),
    )
  }, [lesson.id, currentStepIndex])

  // Put the floating IPA keyboard away when the learner moves to a step with
  // nothing to type into (only Short Answer quizzes take IPA). hide() doesn't
  // count as the learner dismissing it, so it still pops back up on the next
  // typing exercise.
  const { hide: hideIpaKeyboard } = useIpaKeyboard()
  const stepAtIndex = steps[currentStepIndex] ?? steps[0]
  const quizOrderAtStep =
    steps.slice(0, currentStepIndex + 1).filter((step) => step.type === 'quiz')
      .length - 1
  const isTypingStep =
    stepAtIndex?.type === 'quiz' &&
    lesson.quiz?.find((q) => q.order === quizOrderAtStep)?.quizType ===
      'shortAnswer'
  useEffect(() => {
    if (!isTypingStep) hideIpaKeyboard()
  }, [currentStepIndex, isTypingStep, hideIpaKeyboard])

  if (!lesson || !lesson.steps || lesson.steps.length === 0) {
    return (
      <Flex justifyContent="center" alignItems="center" height="100vh">
        <Alert status="error">
          <AlertIcon />
          No lesson data available
        </Alert>
      </Flex>
    )
  }

  const resources = orderedResources(lesson)
  const currentStep = steps[currentStepIndex] ?? steps[0]

  const getCurrentQuiz = () => {
    if (currentStep.type !== 'quiz' || !lesson.quiz) return null

    // Count how many quiz steps we've seen up to current step
    const quizStepsCount = steps
      .slice(0, currentStepIndex + 1)
      .filter((step) => step.type === 'quiz').length

    const currentOrder = quizStepsCount - 1 // This will be 0 for the first quiz
    const quiz = lesson.quiz.find((quiz) => quiz.order === currentOrder)

    return quiz
  }

  const markLessonComplete = async () => {
    setIsMarkingComplete(true)
    try {
      const response = await fetch('/api/updateProgress', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ lessonId: lesson.id }),
      })

      if (!response.ok) {
        throw new Error('Failed to mark lesson as complete')
      }

      await response.json()
      onLessonComplete()
    } catch (error) {
      console.error('Error marking lesson as complete:', error)
    } finally {
      setIsMarkingComplete(false)
    }
  }

  const handleQuizCompletion = (quizOrder: number) => {
    setCompletedQuizzes((prev) => [...prev, quizOrder])

    // Also update the quiz completion status
    const quiz = lesson.quiz?.find((q) => q.order === quizOrder)
    if (quiz) {
      setQuizCompletionStatus((prev) => ({
        ...prev,
        [quiz.id]: true,
      }))
      setEverCompletedQuizIds((prev) => new Set(prev).add(quiz.id))
      // Same celebration for every quiz type across the platform.
      setCelebratingQuizId(quiz.id)
    }
    // Re-check badges (a completed exercise may have earned one).
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('badges:check'))
    }
  }

  // "Try again": clear the saved answers for this quiz, reset local completion,
  // and force the quiz component to remount fresh.
  const handleRetryQuiz = async (quiz: { id: number; order: number }) => {
    // Drop any locally saved in-progress answers so the fresh attempt
    // doesn't resume them.
    clearDraft(lesson.id, quiz.id)
    try {
      await fetch('/api/resetQuizProgress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quizId: quiz.id }),
      })
    } catch (error) {
      console.error('Error resetting quiz:', error)
    }
    setQuizCompletionStatus((prev) => ({ ...prev, [quiz.id]: false }))
    setCompletedQuizzes((prev) => prev.filter((o) => o !== quiz.order))
    setFileBasedQuizAllCorrect((prev) => {
      const next = new Set(prev)
      next.delete(quiz.order)
      return next
    })
    setRetryNonce((prev) => ({ ...prev, [quiz.id]: (prev[quiz.id] || 0) + 1 }))
    setCelebratingQuizId((cur) => (cur === quiz.id ? null : cur))
  }

  const renderStepContent = () => {
    switch (currentStep.type) {
      case 'video':
        return lesson.videoUrl ? lessonTypeComponentMap['video'](lesson) : null
      case 'resource': {
        // Show ONLY the single resource that belongs to this step.
        const r = resources[currentStep.resourceIndex ?? 0]
        if (!r) return null
        const isAudio = r.type === 'mp3' || /\.(mp3|wav)(\?|$)/i.test(r.url)
        const isLink = r.type === 'link'
        // Images were falling through to the Google Docs viewer, which renders
        // documents, not pictures — the GenAm Consonant Placement PNG came up
        // as "Could not preview the file". Show them directly instead.
        const isImage =
          r.type === 'image' || /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(r.url)
        const intro = resourceIntro(r.name)
        return (
          <Box height="100%" overflowY="auto">
            <Box mb={8}>
              <Text fontWeight="bold" mb={2}>
                {r.name}
              </Text>
              {intro && (
                // Same purple note callout the exercises use.
                <Flex
                  mb={4}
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
                  <Text fontSize="sm" color="text.accent">
                    {intro}
                  </Text>
                </Flex>
              )}
              {isAudio ? (
                <audio controls style={{ width: '100%' }} src={r.url} />
              ) : isLink ? (
                <Flex
                  direction={{ base: 'column', md: 'row' }}
                  align={{ base: 'stretch', md: 'center' }}
                  gap={{ base: 5, md: 8 }}
                  border="1px solid"
                  borderColor="border.subtle"
                  borderRadius="2xl"
                  bg="accent.subtle"
                  w="100%"
                  maxW="1000px"
                  mx="auto"
                  p={{ base: 5, md: 8 }}
                >
                  <Box
                    as="a"
                    href={r.url}
                    target="_blank"
                    rel="noreferrer"
                    display="block"
                    overflow="hidden"
                    flex={{ md: '1 1 55%' }}
                    border="1px solid"
                    borderColor="border.subtle"
                    borderRadius="xl"
                    boxShadow="md"
                    transition="transform 0.15s ease, box-shadow 0.15s ease"
                    _hover={{ transform: 'translateY(-2px)', boxShadow: 'lg' }}
                  >
                    <Image
                      src="/interactiveIpaChartPreview.png"
                      alt="Preview of the interactive IPA chart"
                      w="100%"
                    />
                  </Box>
                  <Box flex={{ md: '1 1 45%' }}>
                    <Text
                      color="text.accent"
                      fontSize={{ base: 'lg', md: 'xl' }}
                      fontWeight="semibold"
                      mb={3}
                    >
                      Explore the interactive IPA chart
                    </Text>
                    <Text
                      color="text.primary"
                      fontSize="md"
                      lineHeight="tall"
                      mb={4}
                    >
                      This link will take you to the official International
                      Phonetic Association’s interactive IPA chart. You can use
                      this site to investigate unfamiliar symbols. Selecting a
                      symbol will give you a description of the phoneme, as well
                      as four different examples of the sound voiced by renowned
                      linguists.
                    </Text>
                    <Text
                      color="text.primary"
                      fontSize="md"
                      fontWeight="semibold"
                      lineHeight="tall"
                      mb={5}
                    >
                      {EXTERNAL_LINK_RETURN_NOTE}
                    </Text>
                    <Button
                      as="a"
                      href={r.url}
                      target="_blank"
                      rel="noreferrer"
                      variant="brandBold"
                    >
                      Open the IPA chart ↗
                    </Button>
                  </Box>
                </Flex>
              ) : isImage ? (
                <Image
                  src={r.url}
                  alt={r.name}
                  maxW="100%"
                  borderRadius="md"
                  borderWidth={1}
                  borderColor="gray.200"
                />
              ) : (
                <IframeWithSkeleton
                  src={googleDocViewerUrl(r.url)}
                  openUrl={r.url}
                  title={r.name}
                  height="750px"
                />
              )}
            </Box>
          </Box>
        )
      }
      case 'description':
        return (
          <LessonDescription
            lesson={lesson}
            isLessonComplete={isLessonComplete}
            onOpenStep={(stepIndex) => setCurrentStepIndex(stepIndex)}
          />
        )
      case 'outro':
        // The course's final lesson ends on the course-complete finale
        // rather than the per-lesson "Lesson complete" slide.
        return lesson.title.trim() === 'Outro' ? (
          <CourseComplete />
        ) : (
          <LessonOutro resources={lesson.resources} />
        )
      case 'quiz':
        const currentQuiz = getCurrentQuiz()
        return currentQuiz ? (
          <Paper
            key={`${currentQuiz.id}-${retryNonce[currentQuiz.id] || 0}`}
            position="relative"
          >
            {celebratingQuizId === currentQuiz.id && (
              <QuizCelebration
                onDone={() => setCelebratingQuizId(null)}
                subtitle={`${currentQuiz.title?.trim() || 'Quiz'} complete`}
              />
            )}
            <Flex justify="space-between" align="center" mb={2} gap={3}>
              <Flex align="center" gap={2}>
                <Text fontSize="lg" fontWeight="bold" color="text.primary">
                  {currentQuiz.title?.trim() || ''}
                </Text>
                {(currentQuiz.hasAudio ||
                  AUDIO_QUIZ_TYPES.has(currentQuiz.quizType)) && (
                  <SoundOnNote />
                )}
              </Flex>
              {/* Try again only appears once the quiz has been completed. */}
              {(quizCompletionStatus[currentQuiz.id] ||
                completedQuizzes.includes(currentQuiz.order) ||
                fileBasedQuizAllCorrect.has(currentQuiz.order)) && (
                <Button
                  size="sm"
                  variant="ghost"
                  flexShrink={0}
                  onClick={() =>
                    handleRetryQuiz({
                      id: currentQuiz.id,
                      order: currentQuiz.order,
                    })
                  }
                >
                  ↻ Try again
                </Button>
              )}
            </Flex>
            {(() => {
              switch (currentQuiz.quizType) {
                case 'dragAndDrop':
                  return (
                    <DragAndDropExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'shortAnswer':
                  return (
                    <ShortAnswerExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'multipleChoice':
                  return (
                    <MultipleChoiceExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'lineBuilder':
                  return (
                    <LineBuilderExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'stressPlacement':
                  return (
                    <StressPlacementExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'matching':
                  return (
                    <MatchingExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'buildDiphthongs':
                  return (
                    <BuildDiphthongsExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'symbolPicker':
                  return (
                    <SymbolExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'vowelQuad':
                  // Reworked like Module 7's builder: the learner builds the
                  // quadrilateral one vowel at a time.
                  return (
                    <VowelQuadBuilderExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'corrections':
                  return (
                    <CorrectionsExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                      onAllCorrectChange={(allCorrect) => {
                        setFileBasedQuizAllCorrect((prev) => {
                          const next = new Set(prev)
                          if (allCorrect) next.add(currentQuiz.order)
                          else next.delete(currentQuiz.order)
                          return next
                        })
                      }}
                    />
                  )
                case 'repeatAfterMe':
                  return (
                    <RepeatAfterMeExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'consonantRect':
                  return (
                    <ConsonantRectangleExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      hintImageUrl={
                        lesson.resources?.find(
                          (r) => r.name?.trim() === 'GenAm Consonant Placement',
                        )?.url
                      }
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                      onAllCorrectChange={(allCorrect) => {
                        setFileBasedQuizAllCorrect((prev) => {
                          const next = new Set(prev)
                          if (allCorrect) next.add(currentQuiz.order)
                          else next.delete(currentQuiz.order)
                          return next
                        })
                      }}
                    />
                  )
                case 'lexicalChart':
                  return (
                    <LexicalChartExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'hangman':
                  return (
                    <HangmanIPAExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                    />
                  )
                case 'buildAWord':
                  // Build-a-Word is mechanically identical to Hangman ("hangman
                  // minus the hanged man") — reuse the component with its own data.
                  return (
                    <HangmanIPAExercise
                      lessonId={lesson.id}
                      quizIndex={currentQuiz.order}
                      onComplete={() => handleQuizCompletion(currentQuiz.order)}
                      dataUrl="/api/buildAWord"
                    />
                  )
                default:
                  return null
              }
            })()}
          </Paper>
        ) : null
      default:
        return null
    }
  }

  const isLastStep = currentStepIndex === steps.length - 1
  const currentQuiz = currentStep.type === 'quiz' ? getCurrentQuiz() : null
  const isCurrentQuizCompleted = currentQuiz
    ? everCompletedQuizIds.has(currentQuiz.id) ||
      quizCompletionStatus[currentQuiz.id] ||
      completedQuizzes.includes(currentQuiz.order) ||
      fileBasedQuizAllCorrect.has(currentQuiz.order)
    : true
  const isFinishButtonDisabled =
    isLastStep && currentStep.type === 'quiz' ? !isCurrentQuizCompleted : false

  const nextLocked = isLastStep
    ? isFinishButtonDisabled
    : currentStep.type === 'quiz' && !isCurrentQuizCompleted

  const changeStep = (stepIndex: number) => {
    setCurrentStepIndex(stepIndex)
  }

  // Paid-content gate: gated lessons come back from the API with `locked: true`
  // and their content stripped. Show a paywall instead of the lesson.
  if ((lesson as any).locked) {
    return (
      <Box w="100%" h="100%" overflowY="auto">
        <LockedLessonPaywall lockReason={(lesson as any).lockReason} />
      </Box>
    )
  }

  return (
    <Box
      w="100%"
      h="100%"
      p={{ base: 4, md: 8 }}
      pl={{ base: 4, md: 0 }}
      overflowY="auto"
    >
      {/* Full-bleed title bar: extends from the course nav to the right edge at
          any screen size (rounded right end). */}
      <Box
        backgroundImage="linear-gradient(to left, #5F53CF, #7EACE2)"
        w="100%"
        h={{ base: '56px', md: '72px' }}
        borderTopEndRadius="full"
        borderBottomEndRadius="full"
        display="flex"
        justifyContent="center"
        alignItems="center"
        px={4}
      >
        <Text
          fontSize={{ base: 'lg', md: 'xl', lg: '2xl' }}
          fontWeight="bold"
          color="util.white"
          noOfLines={1}
          textAlign="center"
        >
          {lesson.title}
        </Text>
      </Box>
      <Box
        w="96%"
        maxW="1100px"
        mr="auto"
        ml="auto"
        mt="8"
        minHeight="calc(100vh - 300px)"
        display="flex"
        flexDirection="column"
        justifyContent="space-between"
      >
        <Box
          flex="1"
          key={currentStepIndex}
          animation={`${stepIn} 0.35s ease-out`}
        >
          {renderStepContent()}
        </Box>
        {/* Lesson navigation: pinned to the bottom of the lesson panel so
            Previous/Next are always in reach, however long the step is. */}
        <Flex
          data-lesson-nav
          position="sticky"
          // The panel's bottom padding would leave a gap under the bar (sticky
          // offsets count from inside the padding), so pull it down flush.
          bottom={{ base: -4, md: -8 }}
          mb={{ base: -4, md: -8 }}
          zIndex="docked"
          mt={6}
          mx={{ base: -4, md: 0 }}
          px={{ base: 4, md: 5 }}
          py={3}
          gap={3}
          align="center"
          justify="space-between"
          bg="surface.card"
          borderWidth="1px"
          borderBottomWidth={0}
          borderColor="border.subtle"
          borderTopRadius={{ base: 0, md: 'xl' }}
          boxShadow="0 -4px 16px rgba(17, 24, 39, 0.08)"
        >
          <Box minW={{ base: '44px', md: '130px' }}>
            {currentStepIndex > 0 && (
              <Button
                onClick={() => changeStep(currentStepIndex - 1)}
                variant="brandGhost"
                size="lg"
                leftIcon={<FiArrowLeft />}
                aria-label="Previous step"
                px={{ base: 3, md: 6 }}
                iconSpacing={{ base: 0, md: 2 }}
              >
                <Box as="span" display={{ base: 'none', md: 'inline' }}>
                  Previous
                </Box>
              </Button>
            )}
          </Box>
          <Box textAlign="center" minW={0}>
            <Text fontSize="sm" fontWeight="bold" color="text.muted">
              Step {currentStepIndex + 1} of {steps.length}
            </Text>
            {nextLocked && (
              <Text fontSize="xs" color="text.muted" noOfLines={1}>
                Finish the exercise to continue
              </Text>
            )}
          </Box>
          <Box minW={{ base: '44px', md: '130px' }} textAlign="right">
            {!isLastStep ? (
              <Button
                onClick={() => changeStep(currentStepIndex + 1)}
                isDisabled={nextLocked}
                variant="brandBold"
                size="lg"
                rightIcon={<FiArrowRight />}
                px={{ base: 5, md: 8 }}
              >
                Next
              </Button>
            ) : (
              <Button
                onClick={markLessonComplete}
                isLoading={isMarkingComplete}
                isDisabled={isMarkingComplete || isFinishButtonDisabled}
                variant="brandBold"
                size="lg"
                rightIcon={<FiCheck />}
                px={{ base: 5, md: 8 }}
              >
                Finish
              </Button>
            )}
          </Box>
        </Flex>
      </Box>
    </Box>
  )
}

export default LessonContainerV3
