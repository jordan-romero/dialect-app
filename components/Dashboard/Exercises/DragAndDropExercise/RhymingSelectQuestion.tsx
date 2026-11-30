import React, { useEffect, useState } from 'react'
import { Box, Button, SimpleGrid, Text } from '@chakra-ui/react'
import { Question } from '../QuizTypes'
import { renderUnderlined } from '../UnderlineMarkup'
import Callout from '../Callout'
import InstructionsBox from '../InstructionsBox'

// "Select the words that don't rhyme" as a plain multiple-select: every word is
// a button, the correct ones (isCorrect) turn green when picked, a wrong pick
// turns red and can be clicked again to take it back. Replaced a drag-into-a-
// box version that testers found overcomplicated (beta notes, Nov 2026).

interface RhymingSelectQuestionProps {
  question: Question
  playAudio: (audioUrl: string) => void
  /** Restore previously selected option ids (e.g. a completed quiz). */
  initialSelectedIds?: number[]
  /** When true, the board is read-only (answers locked until "Try again"). */
  locked?: boolean
  onSelectedChange?: (selectedIds: number[]) => void
  onQuestionStatusChange: (isComplete: boolean) => void
}

const RhymingSelectQuestion: React.FC<RhymingSelectQuestionProps> = ({
  question,
  playAudio,
  initialSelectedIds,
  locked = false,
  onSelectedChange,
  onQuestionStatusChange,
}) => {
  const options = question.answerOptions || []
  const correctIds = options.filter((o) => o.isCorrect).map((o) => o.id)
  const [selected, setSelected] = useState<number[]>(initialSelectedIds ?? [])

  // Reset when the question (or its restored answer) changes.
  useEffect(() => {
    setSelected(initialSelectedIds ?? [])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id, initialSelectedIds?.join(',')])

  const found = selected.filter((id) => correctIds.includes(id)).length
  const wrong = selected.filter((id) => !correctIds.includes(id)).length
  const isComplete =
    correctIds.length > 0 && found === correctIds.length && wrong === 0

  useEffect(() => {
    onQuestionStatusChange(isComplete)
    onSelectedChange?.(selected)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isComplete, selected.join(',')])

  const toggle = (id: number) => {
    if (locked) return
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  return (
    <Box>
      <Callout tone="prompt" label="Keep in mind" mt={0}>
        English spelling is incredibly inconsistent, as you will discover in
        this exercise.
      </Callout>
      <Box mt={4} mb={4}>
        <InstructionsBox>
          <b>{renderUnderlined(question.text)}</b>
        </InstructionsBox>
      </Box>

      <SimpleGrid columns={{ base: 2, sm: 3, md: 4 }} spacing={3}>
        {options.map((o) => {
          const isSelected = selected.includes(o.id)
          const isRight = isSelected && correctIds.includes(o.id)
          const isWrong = isSelected && !correctIds.includes(o.id)
          return (
            <Button
              key={o.id}
              size="lg"
              variant={isSelected ? 'solid' : 'outline'}
              colorScheme={isRight ? 'green' : isWrong ? 'red' : 'purple'}
              aria-pressed={isSelected}
              onClick={() => {
                if (o.audioUrl) playAudio(o.audioUrl)
                toggle(o.id)
              }}
              cursor={locked ? 'default' : 'pointer'}
            >
              {o.optionText}
            </Button>
          )
        })}
      </SimpleGrid>

      <Text mt={4} fontSize="sm" color="text.muted" aria-live="polite">
        {isComplete
          ? `All ${correctIds.length} found.`
          : wrong > 0
          ? 'A word in red isn’t one of them. Click it again to take it back.'
          : `${found} of ${correctIds.length} found.`}
      </Text>
    </Box>
  )
}

export default RhymingSelectQuestion
