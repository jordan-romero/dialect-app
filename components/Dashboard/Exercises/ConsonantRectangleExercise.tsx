import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useShuffledBank } from './shuffle'
import {
  Box,
  Button,
  Flex,
  Text,
  VStack,
  Tooltip,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  Image,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalCloseButton,
  ModalBody,
  useDisclosure,
} from '@chakra-ui/react'
import { MdLightbulbOutline, MdVolumeUp } from 'react-icons/md'
import QuizNavigation from './QuizNavigation'
import QuizSkeleton from './QuizSkeleton'
import InstructionsBox from './InstructionsBox'
import { BankHeading } from './bank'
import InfoTerm from './InfoTerm'
import { useExerciseDraft } from './useExerciseDraft'

interface Slot {
  id: string
  manner: string
  place: string
  voicing: 'voiceless' | 'voiced'
  symbol: string
}
interface SpecialSlot {
  id: string
  label: string
  symbol: string
  /** Shown on hover, like the row and column headers. */
  definition?: string
}
interface ConsonantRectData {
  id: number
  lessonId: number
  quizType: string
  questions: Array<{ id: number; text: string }>
  places: string[]
  manners: string[]
  slots: Slot[]
  specialSlots: SpecialSlot[]
  symbolBank: string[]
  mannerDefinitions: Record<string, string>
  placeDefinitions: Record<string, string>
}

interface Props {
  lessonId: number
  quizIndex: number
  onComplete: () => void
  onAllCorrectChange?: (allCorrect: boolean) => void
  /** The lesson's "GenAm Consonant Placement" chart, shown on request as a
   *  hint. No button when the lesson doesn't have it. */
  hintImageUrl?: string
}

/** The dashed grid rule, applied to every body cell so the lines are continuous. */
const gridCell = {
  borderWidth: '1px',
  borderStyle: 'dashed',
  borderColor: 'purple.200',
} as const

const Cell: React.FC<{
  slots: Slot[]
  placements: Record<string, string>
  selectedSymbol: string | null
  missId: string | null
  onPlace: (slotId: string) => void
}> = ({ slots, placements, selectedSymbol, missId, onPlace }) => {
  // Cells with no possible articulation. Same dashed rule as every other cell
  // so the grid reads as one continuous table rather than only appearing
  // around the shaded regions.
  if (slots.length === 0) return <Td bg="surface.subtle" {...gridCell} />
  return (
    <Td p={1} {...gridCell}>
      <Flex gap={1} justify="center">
        {slots
          .sort((a, b) => (a.voicing === 'voiceless' ? -1 : 1))
          .map((slot) => {
            const placed = placements[slot.id]
            const isCorrect = placed === slot.symbol
            const isWrong =
              (placed && placed !== slot.symbol) || missId === slot.id
            return (
              <Box
                key={slot.id}
                as="button"
                w="38px"
                h="38px"
                borderWidth="2px"
                borderRadius="md"
                fontFamily="ipa"
                fontSize="lg"
                fontWeight="semibold"
                title={slot.voicing}
                borderColor={
                  isCorrect
                    ? 'green.500'
                    : isWrong
                    ? 'red.500'
                    : selectedSymbol
                    ? 'teal.400'
                    : 'gray.300'
                }
                bg={
                  isCorrect
                    ? 'surface.correct'
                    : isWrong
                    ? 'surface.wrong'
                    : 'surface.slot'
                }
                onClick={() => onPlace(slot.id)}
              >
                {placed || ''}
              </Box>
            )
          })}
      </Flex>
    </Td>
  )
}

export const ConsonantRectangleExercise: React.FC<Props> = ({
  lessonId,
  onComplete,
  onAllCorrectChange,
  hintImageUrl,
}) => {
  const hint = useDisclosure()
  const [data, setData] = useState<ConsonantRectData | null>(null)
  // The bank is authored in grid order, which telegraphs the answers.
  const shuffledBank = useShuffledBank(data?.symbolBank)
  const [placements, setPlacements] = useState<Record<string, string>>({})
  // "Skip for now" sends a symbol to the back of the queue.
  const [skips, setSkips] = useState<string[]>([])
  // The cell just clicked with the wrong symbol, flashed red briefly.
  const [missId, setMissId] = useState<string | null>(null)
  const [isCompleted, setIsCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [progressLoaded, setProgressLoaded] = useState(false)
  // Guards the automatic submit below against firing twice.
  const submittedRef = useRef(false)

  useEffect(() => {
    fetch('/consonantRectangleData.json')
      .then((r) => r.json())
      .then((d: ConsonantRectData) => setData(d))
      .catch((e) => console.error('Error loading consonant rectangle:', e))
  }, [])

  // Each bank symbol says its sound when picked (Scott's recordings).
  const [clips, setClips] = useState<Record<string, string>>({})
  useEffect(() => {
    fetch('/api/consonantRectangleAudio')
      .then((r) => (r.ok ? r.json() : {}))
      .then((c: Record<string, string>) => setClips(c))
      .catch((e) => console.error('Error loading consonant audio:', e))
  }, [])
  const playSymbol = (sym: string) => {
    const url = clips[sym]
    if (url) new Audio(url).play().catch(() => {})
  }

  useEffect(() => {
    if (!data) return
    fetch(`/api/userQuizProgress?quizId=${data.id}&lessonId=${lessonId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return
        setIsCompleted(d.isCompleted)
        const saved = d.answers?.find(
          (a: any) => a.questionId === data.questions[0]?.id,
        )
        if (saved?.textAnswer && saved.textAnswer !== 'pending') {
          try {
            setPlacements(JSON.parse(saved.textAnswer))
          } catch {
            /* keep empty */
          }
        }
      })
      .catch((e) => console.error('Error loading progress:', e))
      .finally(() => setProgressLoaded(true))
  }, [data, lessonId])

  // Keep unfinished placements ({slotId: symbol}) on this device.
  useExerciseDraft<Record<string, string>>({
    lessonId,
    quizId: data?.id,
    ready: progressLoaded,
    isCompleted,
    value: placements,
    isEmpty: (p) => Object.keys(p).length === 0,
    parse: (raw) => {
      if (!data || !raw || typeof raw !== 'object') return null
      const slotIds = new Set(
        [...data.slots, ...data.specialSlots].map((s) => s.id),
      )
      const out: Record<string, string> = {}
      for (const [slotId, symbol] of Object.entries(raw)) {
        if (slotIds.has(slotId) && typeof symbol === 'string' && symbol)
          out[slotId] = symbol
      }
      return out
    },
    onRestore: (p) => setPlacements(p),
  })

  // One symbol at a time, like the Blank Lexical Chart (beta notes): a symbol
  // stays up until it's in its right cell, then the next one comes up.
  const queue = useMemo(() => {
    if (!data) return []
    const every = [...data.slots, ...data.specialSlots]
    const done = new Set(
      every.filter((s) => placements[s.id] === s.symbol).map((s) => s.symbol),
    )
    const left = shuffledBank.filter((sym) => !done.has(sym))
    const skipped = skips.filter((sym) => left.includes(sym))
    return [...left.filter((sym) => !skipped.includes(sym)), ...skipped]
  }, [data, shuffledBank, placements, skips])
  const currentSymbol = queue[0] ?? null
  const totalSymbols = data?.symbolBank.length ?? 0

  // Say each symbol's sound as it comes up (Scott's recordings). Browsers may
  // block the very first one before any click; the speaker button replays it.
  const lastSpoken = useRef<string | null>(null)
  useEffect(() => {
    if (!currentSymbol || isCompleted || !clips[currentSymbol]) return
    if (lastSpoken.current === currentSymbol) return
    lastSpoken.current = currentSymbol
    playSymbol(currentSymbol)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSymbol, clips, isCompleted])

  // index slots by manner+place for grid rendering
  const cellMap = useMemo(() => {
    const m: Record<string, Slot[]> = {}
    data?.slots.forEach((s) => {
      const key = `${s.manner}|${s.place}`
      ;(m[key] = m[key] || []).push(s)
    })
    return m
  }, [data])

  const allCorrect = useMemo(() => {
    if (!data) return false
    const every = [...data.slots, ...data.specialSlots]
    return every.every((s) => placements[s.id] === s.symbol)
  }, [data, placements])

  useEffect(() => {
    onAllCorrectChange?.(allCorrect)
  }, [allCorrect, onAllCorrectChange])

  // The current symbol goes in whichever cell is clicked. A wrong cell shows
  // it in red and the same symbol stays up (clicking another cell moves it);
  // the right cell turns green and brings up the next symbol.
  const placeSymbol = (slotId: string) => {
    // Once completed, placements are locked until "Try again".
    if (isCompleted || !data || !currentSymbol) return
    const slot = [...data.slots, ...data.specialSlots].find(
      (s) => s.id === slotId,
    )
    if (!slot || placements[slotId] === slot.symbol) return
    const symbol = currentSymbol
    setPlacements((p) => {
      const next = { ...p }
      // Take it out of any wrong cell it was in before.
      for (const [id, sym] of Object.entries(next)) {
        if (sym === symbol) delete next[id]
      }
      next[slotId] = symbol
      return next
    })
    if (slot.symbol === symbol) {
      setSkips((prev) => prev.filter((sym) => sym !== symbol))
    } else {
      setMissId(slotId)
      setTimeout(() => setMissId((id) => (id === slotId ? null : id)), 700)
    }
  }

  const skipCurrent = () => {
    if (!currentSymbol || queue.length < 2) return
    const sym = currentSymbol
    setPlacements((p) => {
      const next = { ...p }
      for (const [id, placed] of Object.entries(next)) {
        if (placed === sym) delete next[id]
      }
      return next
    })
    setSkips((prev) => [...prev.filter((s) => s !== sym), sym])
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
            textAnswer: JSON.stringify(placements),
          })),
        }),
      })
      if (res.ok) setIsCompleted(true)
    } catch (e) {
      console.error('Error submitting consonant rectangle:', e)
    } finally {
      setIsLoading(false)
    }
    onComplete()
  }

  // Completes on its own once every cell holds the right symbol; a separate
  // checkmark click after filling it all in was redundant.
  useEffect(() => {
    if (!allCorrect || isCompleted || submittedRef.current) return
    submittedRef.current = true
    handleFinish()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allCorrect, isCompleted])

  if (!data) return <QuizSkeleton />

  return (
    <VStack spacing={5} align="stretch">
      <InstructionsBox>
        Symbols come up one at a time. Click the correct cell of the rectangle
        to place each one (when cognate pairs occur, the voiceless phoneme goes
        on the left and the voiced phoneme belongs on the right). A wrong cell
        turns red; click another cell to move the symbol there. Hover the row
        and column headers for definitions.
      </InstructionsBox>

      <Box>
        <BankHeading kind="symbol">
          {hintImageUrl && (
            <Button
              size="sm"
              variant="brandGhost"
              leftIcon={<MdLightbulbOutline />}
              onClick={hint.onOpen}
            >
              Hint
            </Button>
          )}
        </BankHeading>
        {hintImageUrl && (
          // Only on request: popping it up after a wrong answer was judged
          // too intrusive in the beta meeting.
          <Modal isOpen={hint.isOpen} onClose={hint.onClose} size="4xl">
            <ModalOverlay />
            <ModalContent>
              <ModalHeader>Hint: GenAm Consonant Placement</ModalHeader>
              <ModalCloseButton />
              <ModalBody pb={6}>
                <Image
                  src={hintImageUrl}
                  alt="Where each General American consonant is made"
                  w="100%"
                  borderRadius="md"
                />
              </ModalBody>
            </ModalContent>
          </Modal>
        )}
        <Flex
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
                as="button"
                type="button"
                title="Hear this sound"
                onClick={() => playSymbol(currentSymbol)}
                align="center"
                justify="center"
                gap={2}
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
                {clips[currentSymbol] && (
                  <Box as={MdVolumeUp} boxSize={5} color="brand.iris" />
                )}
              </Flex>
              <Text fontSize="sm" color="text.muted">
                {totalSymbols - queue.length + 1} of {totalSymbols}
              </Text>
            </Flex>
          ) : (
            <Text fontWeight="semibold">Every symbol is placed.</Text>
          )}
          {currentSymbol && queue.length > 1 && !isCompleted && (
            <Button size="sm" variant="brandGhost" onClick={skipCurrent}>
              Skip for now
            </Button>
          )}
        </Flex>
      </Box>

      {/* Grid */}
      <Box overflowX="auto">
        <Table size="sm" variant="simple">
          <Thead>
            <Tr>
              <Th />
              {data.places.map((p) => (
                <Th key={p} textAlign="center">
                  <InfoTerm definition={data.placeDefinitions[p]}>{p}</InfoTerm>
                </Th>
              ))}
            </Tr>
          </Thead>
          <Tbody>
            {data.manners.map((manner) => (
              <Tr key={manner}>
                <Th whiteSpace="nowrap" {...gridCell}>
                  <InfoTerm definition={data.mannerDefinitions[manner]}>
                    {manner}
                  </InfoTerm>
                </Th>
                {data.places.map((place) => (
                  <Cell
                    key={`${manner}|${place}`}
                    slots={cellMap[`${manner}|${place}`] || []}
                    placements={placements}
                    selectedSymbol={isCompleted ? null : currentSymbol}
                    missId={missId}
                    onPlace={placeSymbol}
                  />
                ))}
              </Tr>
            ))}
          </Tbody>
        </Table>
      </Box>

      {/* Special articulations */}
      <Box>
        <Text fontWeight="bold" mb={2}>
          Special Articulations
        </Text>
        {/* Laid out on the same dashed grid as the rectangle above, capped in
            width so the box sits beside its label rather than at the page edge.
            The -1px pulls each row onto the previous row's border so the
            horizontal rules don't double up. */}
        <VStack align="stretch" spacing={0} maxW="440px">
          {data.specialSlots.map((slot, i) => {
            const placed = placements[slot.id]
            const isCorrect = placed === slot.symbol
            const isWrong =
              (placed && placed !== slot.symbol) || missId === slot.id
            return (
              <Flex
                key={slot.id}
                align="center"
                {...gridCell}
                mt={i === 0 ? 0 : '-1px'}
              >
                <Text flex="1" px={3} py={2}>
                  <InfoTerm definition={slot.definition}>{slot.label}</InfoTerm>
                  :
                </Text>
                <Flex
                  align="center"
                  justify="center"
                  px={2}
                  py={1}
                  alignSelf="stretch"
                  borderLeftWidth="1px"
                  borderLeftStyle="dashed"
                  borderLeftColor="purple.200"
                >
                  <Box
                    as="button"
                    w="38px"
                    h="38px"
                    borderWidth="2px"
                    borderRadius="md"
                    fontFamily="ipa"
                    fontSize="lg"
                    fontWeight="semibold"
                    borderColor={
                      isCorrect
                        ? 'green.500'
                        : isWrong
                        ? 'red.500'
                        : currentSymbol && !isCompleted
                        ? 'teal.400'
                        : 'gray.300'
                    }
                    bg={
                      isCorrect
                        ? 'surface.correct'
                        : isWrong
                        ? 'surface.wrong'
                        : 'surface.slot'
                    }
                    onClick={() => placeSymbol(slot.id)}
                  >
                    {placed || ''}
                  </Box>
                </Flex>
              </Flex>
            )
          })}
        </VStack>
      </Box>

      <QuizNavigation
        currentQuestion={1}
        totalQuestions={1}
        onPrevious={() => {}}
        onNext={() => {}}
        onFinish={handleFinish}
        isNextDisabled={!allCorrect || isLoading || isCompleted}
        isCompleted={isCompleted}
        disabledReason="Fill every cell correctly to complete"
      />
    </VStack>
  )
}

export default ConsonantRectangleExercise
