import React, { useEffect, useState } from 'react'
import {
  Box,
  Flex,
  Heading,
  Text,
  Image,
  Icon,
  VStack,
  Spacer,
  Skeleton,
  Tooltip,
} from '@chakra-ui/react'
import {
  FiPlayCircle,
  FiFileText,
  FiEdit3,
  FiLock,
  FiChevronRight,
} from 'react-icons/fi'
import { IconType } from 'react-icons'
import { Lesson } from '../Course/courseTypes'
import { buildLessonOutline, OutlineItem } from './lessonOutline'
import { lessonIllustration } from './lessonIllustration'

type LessonDescriptionProps = {
  lesson: Lesson
  /** Finished before: every item opens its step. Otherwise only the video
   *  does (it's always the next step), and the rest show a lock. */
  isLessonComplete?: boolean
  onOpenStep?: (stepIndex: number) => void
}

/** Length of the lesson video, read from its metadata, e.g. "12 min". */
const useVideoLength = (url?: string | null): string | null => {
  const [length, setLength] = useState<string | null>(null)
  useEffect(() => {
    setLength(null)
    if (!url || typeof document === 'undefined') return
    const video = document.createElement('video')
    video.preload = 'metadata'
    const onLoaded = () => {
      const secs = video.duration
      if (!Number.isFinite(secs) || secs <= 0) return
      setLength(secs < 60 ? '1 min' : `${Math.round(secs / 60)} min`)
    }
    video.addEventListener('loadedmetadata', onLoaded)
    video.src = url
    return () => {
      video.removeEventListener('loadedmetadata', onLoaded)
      video.removeAttribute('src')
      video.load()
    }
  }, [url])
  return length
}

const STEP_META: Record<
  OutlineItem['type'],
  { icon: IconType; bg: string; fg: string; label: string }
> = {
  video: {
    icon: FiPlayCircle,
    bg: 'purple.50',
    fg: 'brand.iris',
    label: 'Video',
  },
  resource: {
    icon: FiFileText,
    bg: 'blue.50',
    fg: 'blue.500',
    label: 'Resource',
  },
  quiz: { icon: FiEdit3, bg: 'green.50', fg: 'green.500', label: 'Exercise' },
}

const LessonDescription = ({
  lesson,
  isLessonComplete = false,
  onOpenStep,
}: LessonDescriptionProps) => {
  const outline = buildLessonOutline(lesson)
  const videoLength = useVideoLength(lesson.videoUrl)

  return (
    <Flex
      align="center"
      h="100%"
      px={{ base: 6, md: 12 }}
      gap={{ base: 8, lg: 12 }}
      direction={{ base: 'column', lg: 'row' }}
    >
      <Box flex="1" maxW="600px" w="100%">
        <Heading size="lg" letterSpacing="-0.02em" mb={3}>
          Lesson Description
        </Heading>

        <Text
          color="text.muted"
          fontSize="md"
          lineHeight="1.7"
          mb={7}
          whiteSpace="pre-line"
        >
          {lesson.description?.trim()}
        </Text>

        {outline.length > 0 && (
          <Box>
            <Text
              fontSize="xs"
              fontWeight="bold"
              letterSpacing="0.12em"
              textTransform="uppercase"
              color="gray.400"
              mb={3}
            >
              In this lesson
            </Text>
            <VStack align="stretch" spacing={2}>
              {outline.map((item, index) => {
                const meta = STEP_META[item.type]
                // The video is always the next step, so it's always open.
                // Everything else unlocks once the lesson is finished.
                const open =
                  !!onOpenStep && (item.type === 'video' || isLessonComplete)
                const kind =
                  item.type === 'video' && videoLength
                    ? `${meta.label} · ${videoLength}`
                    : meta.label
                const row = (
                  <Flex
                    as={open ? 'button' : 'div'}
                    {...(open ? { type: 'button' } : {})}
                    onClick={
                      open ? () => onOpenStep?.(item.stepIndex) : undefined
                    }
                    aria-label={open ? `Open ${item.label}` : undefined}
                    w="100%"
                    textAlign="left"
                    align="center"
                    gap={3}
                    p={3}
                    borderRadius="xl"
                    bg="surface.subtle"
                    border="1px solid"
                    borderColor="border.subtle"
                    cursor={open ? 'pointer' : 'default'}
                    opacity={open ? 1 : 0.7}
                    transition="transform 0.12s ease, box-shadow 0.12s ease, border-color 0.12s ease"
                    _hover={
                      open
                        ? {
                            transform: 'translateX(2px)',
                            boxShadow: 'sm',
                            borderColor: 'purple.300',
                          }
                        : undefined
                    }
                    _focusVisible={{
                      outline: '2px solid',
                      outlineColor: 'brand.purple',
                      outlineOffset: '2px',
                    }}
                  >
                    <Flex
                      align="center"
                      justify="center"
                      boxSize={9}
                      borderRadius="lg"
                      bg={meta.bg}
                      color={meta.fg}
                      flexShrink={0}
                    >
                      <Icon as={meta.icon} boxSize={5} />
                    </Flex>
                    <Text
                      fontWeight="medium"
                      color="text.primary"
                      noOfLines={1}
                    >
                      {item.label}
                    </Text>
                    <Spacer />
                    <Text
                      fontSize="xs"
                      color="gray.400"
                      flexShrink={0}
                      display={{ base: 'none', sm: 'block' }}
                    >
                      {kind}
                    </Text>
                    <Icon
                      as={open ? FiChevronRight : FiLock}
                      boxSize={4}
                      color={open ? 'brand.iris' : 'gray.400'}
                      flexShrink={0}
                      aria-label={open ? undefined : 'Locked'}
                    />
                  </Flex>
                )
                return open ? (
                  <Box key={`${index}-${item.label}`}>{row}</Box>
                ) : (
                  <Tooltip
                    key={`${index}-${item.label}`}
                    label="Unlocks as you work through the lesson"
                    hasArrow
                    openDelay={300}
                  >
                    {row}
                  </Tooltip>
                )
              })}
            </VStack>
          </Box>
        )}
      </Box>

      <Box
        flex="1"
        display="flex"
        justifyContent="center"
        w="100%"
        maxW="480px"
      >
        {/* Key by lesson so switching lessons remounts cleanly. Use a neutral
            Skeleton while loading — NOT the old generic illustration as a
            fallbackSrc, which made the art visibly flash old → new. */}
        <Image
          key={lesson.id}
          src={lessonIllustration(lesson.id)}
          alt={`${lesson.title} illustration`}
          w="100%"
          fallback={<Skeleton w="100%" h="260px" borderRadius="md" />}
        />
      </Box>
    </Flex>
  )
}

export default LessonDescription
