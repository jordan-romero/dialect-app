import React, { useState, useEffect, useRef, useCallback } from 'react'
import { shuffleArray } from '../shuffle'
import { DragDropContext, DragStart, DropResult } from '@hello-pangea/dnd'
import { AnswerOption, Categories, Question } from '../QuizTypes'
import useQuiz from '../utils'
import RhymingPairsQuestion from './RhymingPairsQuestion'
import RhymingCategoriesQuestion from './RhymingCategoriesQuestion'
import RhymingSelectQuestion from './RhymingSelectQuestion'
import { isRhymingSelect } from './utils'
import {
  handleDragEndRhymingPairs,
  handleDragEndRhymingCategories,
} from './dragHandlers'
import { Box, Text } from '@chakra-ui/react'
import QuizNavigation from '../QuizNavigation'
import QuizSkeleton from '../QuizSkeleton'
import { useExerciseDraft } from '../useExerciseDraft'

/** One question's board, as captured into boardRef and submitted. */
type Board =
  | { type: 'pairs'; matchedIds: number[] }
  | { type: 'select'; selectedIds: number[] }
  | { type: 'categories'; categories: Categories; wordBank: AnswerOption[] }

/** Every question's board so far, and the question on screen. */
interface DragAndDropDraft {
  questionIndex: number
  boards: Record<number, Board>
}

const isBoardEmpty = (board: Board | undefined) =>
  !board ||
  (board.type === 'pairs' && board.matchedIds.length === 0) ||
  (board.type === 'select' && board.selectedIds.length === 0) ||
  (board.type === 'categories' &&
    Object.values(board.categories ?? {}).every((words) => !words?.length))

const numberIds = (ids: unknown, valid: Set<number>): number[] =>
  Array.isArray(ids)
    ? ids.filter((id): id is number => typeof id === 'number' && valid.has(id))
    : []

/** A stored board rebuilt against the question's current options, or null
 *  when it no longer fits (the question's words changed). */
const parseBoard = (raw: any, question: Question): Board | null => {
  const options = question.answerOptions || []
  const byId = new Map(options.map((o) => [o.id, o]))
  const valid = new Set(byId.keys())
  if (raw?.type === 'pairs')
    return { type: 'pairs', matchedIds: numberIds(raw.matchedIds, valid) }
  if (raw?.type === 'select')
    return { type: 'select', selectedIds: numberIds(raw.selectedIds, valid) }
  if (raw?.type === 'categories' && raw.categories && raw.wordBank) {
    const toOptions = (words: unknown) =>
      numberIds(
        Array.isArray(words) ? words.map((w: any) => w?.id) : [],
        valid,
      ).map((id) => byId.get(id) as AnswerOption)
    const categories: Categories = {}
    for (const [name, words] of Object.entries(raw.categories)) {
      categories[name] = toOptions(words)
    }
    const wordBank = toOptions(raw.wordBank)
    const seen = [...wordBank, ...Object.values(categories).flat()].map(
      (w) => w.id,
    )
    // Every word exactly once, or the board doesn't match the question.
    if (seen.length !== valid.size || new Set(seen).size !== valid.size)
      return null
    return { type: 'categories', categories, wordBank }
  }
  return null
}

interface DragAndDropExerciseProps {
  lessonId: number
  quizIndex: number
  onComplete: () => void
}

const DragAndDropExercise: React.FC<DragAndDropExerciseProps> = ({
  lessonId,
  quizIndex,
  onComplete,
}) => {
  const { quizzes } = useQuiz(lessonId)
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0)
  const [rhymingWords, setRhymingWords] = useState<AnswerOption[]>([])
  const [answeredWords, setAnsweredWords] = useState<AnswerOption[]>([])
  const [categories, setCategories] = useState<Categories>({})
  const [wordBank, setWordBank] = useState<AnswerOption[]>([])
  const [isQuestionComplete, setIsQuestionComplete] = useState(false)
  const [audioPlaying, setAudioPlaying] = useState<string | null>(null)
  const [isQuizComplete, setIsQuizComplete] = useState(false)
  const [isCompleted, setIsCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  // Per-question solved board, restored from the server (set once on load).
  const [restored, setRestored] = useState<Record<number, any>>({})
  // Live capture of the current board per question (ref → no re-render churn).
  const boardRef = useRef<Record<number, any>>({})
  // Click-to-place (rhymingCategories): the word picked up by a click.
  const [selectedWordId, setSelectedWordId] = useState<number | null>(null)
  const [progressLoaded, setProgressLoaded] = useState(false)
  // boardRef doesn't re-render; this ticks when a captured board changes so
  // the draft below sees it.
  const [, setBoardTick] = useState(0)
  const captureBoard = useCallback((questionId: number, board: Board) => {
    const before = JSON.stringify(boardRef.current[questionId] ?? null)
    boardRef.current[questionId] = board
    if (JSON.stringify(board) !== before) setBoardTick((t) => t + 1)
  }, [])

  // LessonContainer passes the quiz's persisted `order`, which is not
  // necessarily its zero-based position in this response array.
  const currentQuiz =
    quizzes.find((quiz) => quiz.order === quizIndex) ?? quizzes[quizIndex]
  const currentQuestion: Question | undefined =
    currentQuiz?.questions[currentQuestionIndex]

  // Load saved progress when component mounts. A completed drag-and-drop quiz
  // stores each question's final board so we can show the answers back in
  // place (locked) until the learner clicks "Try again".
  useEffect(() => {
    const loadProgress = async () => {
      if (!currentQuiz) return

      try {
        const response = await fetch(
          `/api/userQuizProgress?quizId=${currentQuiz.id}&lessonId=${lessonId}`,
        )
        if (response.ok) {
          const data = await response.json()
          setIsCompleted(data.isCompleted)

          const restoredMap: Record<number, any> = {}
          ;(data.answers || []).forEach((a: any) => {
            if (a.textAnswer && a.textAnswer !== 'pending') {
              try {
                const parsed = JSON.parse(a.textAnswer)
                if (parsed) restoredMap[a.questionId] = parsed
              } catch {
                /* ignore non-JSON markers */
              }
            }
          })
          boardRef.current = { ...restoredMap }
          setRestored(restoredMap)
        }
      } catch (error) {
        console.error('Error loading quiz progress:', error)
      } finally {
        setProgressLoaded(true)
      }
    }

    loadProgress()
  }, [currentQuiz, lessonId])

  // Keep unfinished boards on this device until Finish. Boards hold option
  // ids, so the shuffled word bank restores in its saved order.
  useExerciseDraft<DragAndDropDraft>({
    lessonId,
    quizId: currentQuiz?.id,
    ready: progressLoaded,
    isCompleted,
    value: {
      questionIndex: currentQuestionIndex,
      boards: boardRef.current as Record<number, Board>,
    },
    isEmpty: (d) =>
      d.questionIndex === 0 &&
      Object.values(d.boards).every((board) => isBoardEmpty(board)),
    parse: (raw) => {
      const d = raw as Partial<DragAndDropDraft> | null
      if (!currentQuiz || !d || typeof d.boards !== 'object' || !d.boards)
        return null
      const boards: Record<number, Board> = {}
      for (const question of currentQuiz.questions) {
        const saved = (d.boards as Record<string, unknown>)[question.id]
        const board = saved ? parseBoard(saved, question) : null
        if (board) boards[question.id] = board
      }
      const index = Number(d.questionIndex)
      return {
        boards,
        questionIndex:
          Number.isInteger(index) && index >= 0
            ? Math.min(index, currentQuiz.questions.length - 1)
            : 0,
      }
    },
    onRestore: (d) => {
      boardRef.current = { ...boardRef.current, ...d.boards }
      setRestored((prev) => ({ ...prev, ...d.boards }))
      setCurrentQuestionIndex(d.questionIndex)
    },
  })

  // Initialize the board for the current question — restored (if completed) or
  // empty defaults.
  useEffect(() => {
    if (!currentQuestion) {
      return
    }
    const saved = restored[currentQuestion.id]

    if (currentQuestion.questionType === 'rhymingPairs') {
      setAnsweredWords([...(currentQuestion.answerOptions || [])])
      setRhymingWords([])
    } else if (currentQuestion.questionType === 'rhymingCategories') {
      if (saved?.categories) {
        setCategories(saved.categories)
        setWordBank(saved.wordBank ?? [])
      } else {
        // Shuffled on a fresh start only — a restored bank keeps its saved
        // order so the board doesn't rearrange under the learner.
        setWordBank(shuffleArray(currentQuestion.answerOptions || []))
        const initialCategories: Categories = currentQuestion.categories
          ? Object.keys(currentQuestion.categories).reduce((acc, category) => {
              acc[category] = []
              return acc
            }, {} as Categories)
          : {}
        setCategories(initialCategories)
      }
    }
    setIsQuestionComplete(false)
    setSelectedWordId(null)
  }, [currentQuestion, restored])

  // Capture the current rhymingCategories board into boardRef (only while the
  // quiz is still editable — never overwrite a restored, completed board).
  useEffect(() => {
    if (!currentQuestion || isCompleted) return
    if (currentQuestion.questionType === 'rhymingCategories') {
      captureBoard(currentQuestion.id, {
        type: 'categories',
        categories,
        wordBank,
      })
    }
  }, [categories, wordBank, currentQuestion, isCompleted, captureBoard])

  // Capture rhymingPairs matches reported by the child component.
  const handlePairsMatchedChange = (matchedIds: number[]) => {
    if (!currentQuestion || isCompleted) return
    captureBoard(currentQuestion.id, { type: 'pairs', matchedIds })
  }

  const handleDragEnd = (result: DropResult) => {
    // Locked once completed — answers stay in place until "Try again".
    if (isCompleted) return
    if (currentQuestion?.questionType === 'rhymingPairs') {
      handleDragEndRhymingPairs(
        result,
        rhymingWords,
        setRhymingWords,
        answeredWords,
        setAnsweredWords,
      )
    } else if (currentQuestion?.questionType === 'rhymingCategories') {
      handleDragEndRhymingCategories(
        result,
        categories,
        setCategories,
        wordBank,
        setWordBank,
      )
    }
  }

  const handleDragStart = (start: DragStart) => {
    setSelectedWordId(null)
    if (isCompleted || !currentQuestion) return

    const draggedWord = currentQuestion.answerOptions.find(
      (word) => word.id.toString() === start.draggableId,
    )
    if (draggedWord?.audioUrl) {
      playAudio(draggedWord.audioUrl)
    }
  }

  // Click a word to pick it up (click it again to put it down), then click a
  // column or the bank to place it there: the same move a drag makes.
  const handleWordClick = (word: AnswerOption) => {
    if (isCompleted) return
    if (selectedWordId === word.id) {
      setSelectedWordId(null)
      return
    }
    setSelectedWordId(word.id)
    if (word.audioUrl) playAudio(word.audioUrl)
  }

  const handleTargetClick = (targetId: string) => {
    if (isCompleted || selectedWordId === null) return
    const sourceId = wordBank.some((w) => w.id === selectedWordId)
      ? 'wordBank'
      : Object.keys(categories).find((c) =>
          categories[c].some((w) => w.id === selectedWordId),
        )
    if (!sourceId) return
    setSelectedWordId(null)
    if (sourceId === targetId) return
    const sourceList = sourceId === 'wordBank' ? wordBank : categories[sourceId]
    const destinationList =
      targetId === 'wordBank' ? wordBank : categories[targetId] || []
    handleDragEndRhymingCategories(
      {
        draggableId: selectedWordId.toString(),
        type: 'DEFAULT',
        source: {
          droppableId: sourceId,
          index: sourceList.findIndex((w) => w.id === selectedWordId),
        },
        destination: { droppableId: targetId, index: destinationList.length },
        reason: 'DROP',
        mode: 'FLUID',
        combine: null,
      },
      categories,
      setCategories,
      wordBank,
      setWordBank,
    )
  }

  const playAudio = (audioUrl: string) => {
    if (audioUrl) {
      const audio = new Audio(audioUrl)
      audio.play()
      setAudioPlaying(audioUrl)
    }
  }

  const handlePreviousQuestion = () => {
    setCurrentQuestionIndex((prevIndex) => Math.max(0, prevIndex - 1))
  }

  const handleNextQuestion = () => {
    if (currentQuestionIndex === currentQuiz?.questions.length! - 1) {
      setIsQuizComplete(true)
    } else {
      setCurrentQuestionIndex((prevIndex) => prevIndex + 1)
      setIsQuestionComplete(false)
      setRhymingWords([])
      setAnsweredWords([])
      setCategories({})
      setWordBank([])
    }
  }

  const handleFinish = async () => {
    await submitQuiz()
    onComplete()
  }

  const submitQuiz = async () => {
    if (!currentQuiz) return

    setIsLoading(true)
    try {
      // Persist each question's actual final board so it can be shown back in
      // place when the learner returns. Falls back to a "completed" marker if a
      // question's board wasn't captured for some reason.
      const answersToSubmit = currentQuiz.questions.map((question) => ({
        questionId: question.id,
        textAnswer: boardRef.current[question.id]
          ? JSON.stringify(boardRef.current[question.id])
          : 'completed',
      }))

      const response = await fetch('/api/submitQuiz', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          quizId: currentQuiz.id,
          lessonId: lessonId,
          answers: answersToSubmit,
        }),
      })

      if (response.ok) {
        setRestored({ ...boardRef.current })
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

  // Capture rhymingSelect picks reported by the child component.
  const handleSelectChange = (selectedIds: number[]) => {
    if (!currentQuestion || isCompleted) return
    captureBoard(currentQuestion.id, { type: 'select', selectedIds })
  }

  const handleRhymingPairsQuestionComplete = () => {
    setIsQuestionComplete(true)
  }

  const handleRhymingCategoriesQuestionStatusChange = () => {
    const allCategoriesCorrect = Object.entries(categories).every(
      ([category, words]) => {
        if (category.toLowerCase() === 'thought') {
          // For 'thought' category:
          // 1. Check if all placed words don't rhyme with 'thought'
          // 2. Check if the number of placed words equals the total number of non-rhyming words
          const correctWordsPlaced = words.every(
            (word) => word.rhymeCategory !== 'thought',
          )
          const totalNonRhymingWords =
            currentQuestion?.answerOptions.filter(
              (w) => w.rhymeCategory !== 'thought',
            ).length || 0
          const onlyCorrectWordsPlaced = words.length === totalNonRhymingWords

          return correctWordsPlaced && onlyCorrectWordsPlaced
        } else {
          // For other categories, check if all words in the category are correct
          const categoryCorrect = words.every(
            (word) => word.rhymeCategory === category,
          )
          return categoryCorrect
        }
      },
    )

    // Check if all words are placed for non-'thought' categories
    const allWordsPlacedForOtherCategories = Object.entries(categories).every(
      ([category, words]) => {
        if (category.toLowerCase() !== 'thought') {
          return (
            words.length ===
            currentQuestion?.answerOptions.filter(
              (w) => w.rhymeCategory === category,
            ).length
          )
        }
        return true
      },
    )

    // Words may stay in the bank when they belong to no column: the 'thought'
    // rhymes in that question, and decoys with no rhyming partner (Nuclear,
    // Liar, Drier in "hear / bear"). Every word that does belong to a column
    // is already required to be placed above.
    const questionCategories = (currentQuestion?.categories ?? []).filter(
      (c) => c.toLowerCase() !== 'thought',
    )
    const remainingWordsAreThoughtRhymes = wordBank.every(
      (word) =>
        word.rhymeCategory === 'thought' ||
        !questionCategories.includes(word.rhymeCategory as string),
    )

    const finalIsComplete =
      allCategoriesCorrect &&
      allWordsPlacedForOtherCategories &&
      remainingWordsAreThoughtRhymes

    setIsQuestionComplete(finalIsComplete)
  }

  if (!currentQuiz) return <QuizSkeleton />

  return (
    <DragDropContext onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <Box>
        {currentQuestion && (
          <>
            {currentQuestion.questionType === 'rhymingPairs' && (
              <RhymingPairsQuestion
                question={currentQuestion}
                playAudio={playAudio}
                onQuestionComplete={handleRhymingPairsQuestionComplete}
                initialMatchedIds={restored[currentQuestion.id]?.matchedIds}
                locked={isCompleted}
                onMatchedChange={handlePairsMatchedChange}
              />
            )}
            {isRhymingSelect(currentQuestion) && (
              <RhymingSelectQuestion
                question={currentQuestion}
                playAudio={playAudio}
                initialSelectedIds={
                  restored[currentQuestion.id]?.selectedIds ??
                  // Saved by the older drag version: the words in its box.
                  Object.values<any[]>(
                    restored[currentQuestion.id]?.categories ?? {},
                  )
                    .flat()
                    .map((w) => w?.id)
                    .filter((id): id is number => typeof id === 'number')
                }
                locked={isCompleted}
                onSelectedChange={handleSelectChange}
                onQuestionStatusChange={setIsQuestionComplete}
              />
            )}
            {currentQuestion.questionType === 'rhymingCategories' &&
              !isRhymingSelect(currentQuestion) && (
                <RhymingCategoriesQuestion
                  question={currentQuestion}
                  categories={categories}
                  wordBank={wordBank}
                  playAudio={playAudio}
                  onQuestionStatusChange={
                    handleRhymingCategoriesQuestionStatusChange
                  }
                  selectedWordId={selectedWordId}
                  onWordClick={handleWordClick}
                  onTargetClick={handleTargetClick}
                />
              )}
          </>
        )}
      </Box>
      {currentQuiz && currentQuiz.questions && (
        <QuizNavigation
          currentQuestion={currentQuestionIndex + 1}
          totalQuestions={currentQuiz.questions.length}
          onPrevious={handlePreviousQuestion}
          onNext={handleNextQuestion}
          onFinish={handleFinish}
          // While completed, the quiz is locked but the learner can still page
          // through to review each restored board.
          isNextDisabled={!isQuestionComplete || isLoading}
          isCompleted={isCompleted}
        />
      )}
    </DragDropContext>
  )
}

export default DragAndDropExercise
