import React, { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import CourseSideBar from './CourseSideBar'
import { Course, Lesson } from './courseTypes'
import {
  Alert,
  AlertIcon,
  AlertTitle,
  AlertDescription,
  Flex,
  Box,
  Button,
  Icon,
  IconButton,
  Text,
  Tooltip,
  Drawer,
  DrawerOverlay,
  DrawerContent,
  DrawerBody,
  DrawerCloseButton,
  useDisclosure,
} from '@chakra-ui/react'
import { FiList, FiChevronsLeft, FiChevronsRight } from 'react-icons/fi'
import LessonContainerV3 from '../Lesson/LessonContainerV3'
import { SidebarSkeleton, LessonSkeleton } from './CourseSkeleton'

// How long the pointer rests on the folded sidebar before it slides out, so
// passing over it on the way somewhere else doesn't flash it open.
const SIDEBAR_HOVER_DELAY_MS = 150

const CourseContainer = () => {
  const router = useRouter()
  // Desktop lesson sidebar: open on every visit. Folded, it's a slim rail
  // that slides the list out over the lesson while the pointer is on it.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [sidebarPeek, setSidebarPeek] = useState(false)
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clearPeekTimer = () => {
    if (peekTimer.current) clearTimeout(peekTimer.current)
    peekTimer.current = null
  }
  useEffect(() => clearPeekTimer, [])
  const onSidebarEnter = () => {
    if (!sidebarCollapsed) return
    clearPeekTimer()
    peekTimer.current = setTimeout(
      () => setSidebarPeek(true),
      SIDEBAR_HOVER_DELAY_MS,
    )
  }
  const onSidebarLeave = () => {
    clearPeekTimer()
    setSidebarPeek(false)
  }
  const toggleSidebar = () => {
    clearPeekTimer()
    setSidebarPeek(false)
    setSidebarCollapsed((c) => !c)
  }
  const sidebarShown = !sidebarCollapsed || sidebarPeek
  const [courses, setCourses] = useState<Course[] | null>(null)
  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(null)
  const [lessonProgress, setLessonProgress] = useState<{
    [key: number]: number
  }>({})
  // A completed lesson reopened from the lesson list starts at its first step
  // (a review), not at the saved step — which, for a finished lesson, is the
  // "Lesson complete" slide. Holds that lesson's id.
  const [reviewFromStartId, setReviewFromStartId] = useState<number | null>(
    null,
  )
  // Bumped per review so reopening the lesson already on screen remounts it.
  const [reviewCount, setReviewCount] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  // Mobile/tablet: the lesson list opens as a drawer instead of a fixed sidebar.
  const lessons = useDisclosure()

  useEffect(() => {
    if (!router.isReady) return

    setIsLoading(true)
    setLoadError(null)

    const fetchCourses = fetch('/api/courses').then(async (response) => {
      const data: unknown = await response.json()
      if (!response.ok || !Array.isArray(data)) {
        const msg =
          typeof data === 'object' && data !== null && 'message' in data
            ? String((data as { message: unknown }).message)
            : `HTTP ${response.status}`
        throw new Error(`Courses API: ${msg}`)
      }
      return data as Course[]
    })

    const fetchProgress = fetch('/api/lessonProgress')
      .then(async (response) => {
        const data: unknown = await response.json()
        if (!response.ok) return {}
        return typeof data === 'object' && data !== null && !Array.isArray(data)
          ? (data as { [key: number]: number })
          : {}
      })
      .catch(() => ({} as { [key: number]: number }))

    Promise.all([fetchCourses, fetchProgress])
      .then(([coursesData, progress]) => {
        setCourses(coursesData)
        setLessonProgress(progress)
        selectNextLesson(coursesData, progress)
        setIsLoading(false)
      })
      .catch((error: Error) => {
        console.error('Error fetching course data:', error)
        setLoadError(error.message)
        setIsLoading(false)
      })
    // Fetch once the router is ready and pick the resume lesson; the helpers
    // it calls are stable for this run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady])

  // All lessons across courses in true course order: by course, then by
  // displayOrder. Checkpoints have a null displayOrder, so place them last
  // within their course (not first, which `?? 0` used to do).
  const orderedLessons = (coursesArg: Course[]) =>
    (Array.isArray(coursesArg) ? coursesArg : [])
      .flatMap((course) =>
        (course.lessons ?? []).map((lesson) => ({
          ...lesson,
          courseId: course.id,
        })),
      )
      .sort((a, b) =>
        a.courseId !== b.courseId
          ? a.courseId - b.courseId
          : (a.displayOrder ?? Number.POSITIVE_INFINITY) -
            (b.displayOrder ?? Number.POSITIVE_INFINITY),
      )

  // On initial load: resume at the first incomplete lesson (fall back to the
  // first lesson if everything is already complete).
  const selectNextLesson = (
    coursesArg: Course[],
    progress: { [key: number]: number },
  ) => {
    const all = orderedLessons(coursesArg)
    const requestedLessonId = Number(router.query.lesson)
    const requestedLesson = Number.isInteger(requestedLessonId)
      ? all.find((lesson) => lesson.id === requestedLessonId)
      : undefined

    if (requestedLesson) {
      setSelectedLesson(requestedLesson)
      return
    }

    const lessonToSelect =
      all.find((lesson) => progress[lesson.id] !== 100) ?? all[0]
    if (lessonToSelect) {
      setSelectedLesson(lessonToSelect)
    }
  }

  // Keep the current lesson in the history entry. Going to Library pushes a new
  // route, so Back returns here with this lesson instead of falling back to the
  // next incomplete lesson. The step within a lesson is owned entirely by
  // LessonContainerV3 (persisted to localStorage), so it isn't mirrored here —
  // one source of truth avoids the URL and the displayed step drifting apart.
  useEffect(() => {
    if (!router.isReady || !selectedLesson) return

    const lesson = String(selectedLesson.id)
    if (router.query.lesson === lesson) return

    void router.replace(
      {
        pathname: router.pathname,
        query: { ...router.query, lesson },
      },
      undefined,
      { shallow: true },
    )
  }, [router, selectedLesson])

  // After finishing a lesson: advance to the very next lesson in order.
  const goToNextLesson = (currentLessonId: number) => {
    const all = orderedLessons(courses ?? [])
    const idx = all.findIndex((lesson) => lesson.id === currentLessonId)
    const next = idx >= 0 && idx + 1 < all.length ? all[idx + 1] : null
    if (next) {
      setSelectedLesson(next)
    }
  }

  const handleSelectLesson = (lesson: Lesson) => {
    const reviewing = (lessonProgress[lesson.id] || 0) >= 100
    setReviewFromStartId(reviewing ? lesson.id : null)
    if (reviewing) setReviewCount((n) => n + 1)
    setSelectedLesson(lesson)
    // Set the lesson as in progress when selected, if not already completed
    setLessonProgress((prev) => ({
      ...prev,
      [lesson.id]: prev[lesson.id] === 100 ? 100 : 50,
    }))
  }

  const handleLessonComplete = async () => {
    if (!selectedLesson) return
    const completedId = selectedLesson.id
    setLessonProgress((prev) => ({ ...prev, [completedId]: 100 }))

    // A finished lesson/phase may have earned a badge.
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('badges:check'))
    }

    // Re-fetch courses so a phase that just got fully completed unlocks the next
    // phase immediately, then advance to the next lesson using the fresh data.
    try {
      const res = await fetch('/api/courses')
      if (res.ok) {
        const fresh = await res.json()
        if (Array.isArray(fresh)) {
          setCourses(fresh)
          const all = orderedLessons(fresh)
          const idx = all.findIndex((l) => l.id === completedId)
          const next = idx >= 0 && idx + 1 < all.length ? all[idx + 1] : null
          if (next) {
            setSelectedLesson(next)
          }
          return
        }
      }
    } catch {
      /* fall through to local advance */
    }
    goToNextLesson(completedId)
  }

  if (loadError) {
    return (
      <Flex justifyContent="center" alignItems="center" height="100%" p={8}>
        <Alert status="error" borderRadius="md" maxW="600px">
          <AlertIcon />
          <Box>
            <AlertTitle>Failed to load courses</AlertTitle>
            <AlertDescription>{loadError}</AlertDescription>
          </Box>
        </Alert>
      </Flex>
    )
  }

  // The lesson list — selecting a lesson also closes the mobile drawer (a no-op
  // on desktop, where the drawer is never open).
  const sidebar = isLoading ? (
    <SidebarSkeleton />
  ) : (
    <CourseSideBar
      courses={Array.isArray(courses) ? courses : null}
      onSelectLesson={(lesson) => {
        handleSelectLesson(lesson)
        lessons.onClose()
      }}
      hasAccessToPaidCourses={false}
      currentLessonId={selectedLesson?.id || null}
      lessonProgress={lessonProgress}
    />
  )

  return (
    <>
      <Flex w="100%" h="100%">
        {/* Desktop: lesson sidebar that folds down to a slim rail to give
            the lesson the full width; hovering the rail slides it back out
            over the lesson. Hidden on mobile/tablet (drawer). */}
        <Box
          display={{ base: 'none', lg: 'block' }}
          position="relative"
          w={sidebarCollapsed ? '48px' : '300px'}
          transition="width 0.2s ease"
          h="100%"
          flexShrink={0}
          zIndex={sidebarPeek ? 20 : undefined}
          onMouseEnter={onSidebarEnter}
          onMouseLeave={onSidebarLeave}
        >
          <Flex
            direction="column"
            position="absolute"
            top={0}
            left={0}
            bottom={0}
            w={sidebarShown ? '300px' : '48px'}
            transition="width 0.2s ease, box-shadow 0.2s ease"
            overflow="hidden"
            bg="surface.card"
            borderRight="1px solid"
            borderColor="border.subtle"
            boxShadow={
              sidebarPeek ? '8px 0 24px rgba(15, 23, 42, 0.12)' : 'none'
            }
          >
            <Flex
              align="center"
              justify={sidebarShown ? 'space-between' : 'center'}
              pl={sidebarShown ? 6 : 0}
              pr={sidebarShown ? 2 : 0}
              pt={2}
              flexShrink={0}
            >
              {sidebarShown && (
                <Text
                  fontSize="xs"
                  fontWeight="bold"
                  letterSpacing="0.08em"
                  textTransform="uppercase"
                  color="text.muted"
                  whiteSpace="nowrap"
                >
                  Course outline
                </Text>
              )}
              <Tooltip
                label={sidebarCollapsed ? 'Keep lessons open' : 'Hide lessons'}
                placement="right"
                openDelay={300}
              >
                <IconButton
                  aria-label={
                    sidebarCollapsed ? 'Keep lessons open' : 'Hide lessons'
                  }
                  aria-expanded={sidebarShown}
                  icon={
                    <Icon
                      as={sidebarCollapsed ? FiChevronsRight : FiChevronsLeft}
                    />
                  }
                  size="sm"
                  variant="ghost"
                  onClick={toggleSidebar}
                />
              </Tooltip>
            </Flex>
            {/* Kept mounted while folded so the open phases stay open. Its
                own right border is dropped; the panel above draws it. */}
            <Box
              flex="1"
              minH={0}
              display={sidebarShown ? 'block' : 'none'}
              sx={{ '& > div': { borderRight: 'none' } }}
            >
              {sidebar}
            </Box>
          </Flex>
        </Box>

        <Flex direction="column" flex="1" minW={0} h="100%">
          {/* Mobile/tablet: a "Lessons" button (padded past the floating menu
              button) opens the lesson list as a drawer. */}
          <Flex
            display={{ base: 'flex', lg: 'none' }}
            align="center"
            pl="60px"
            pr={3}
            py={2}
            flexShrink={0}
            borderBottom="1px solid"
            borderColor="border.subtle"
          >
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Icon as={FiList} />}
              onClick={lessons.onOpen}
            >
              Lessons
            </Button>
          </Flex>

          <Box flex="1" minH={0}>
            {isLoading ? (
              <LessonSkeleton />
            ) : selectedLesson ? (
              <Box height="100%">
                <LessonContainerV3
                  key={`${selectedLesson.id}:${reviewCount}`}
                  lesson={selectedLesson}
                  startAtBeginning={reviewFromStartId === selectedLesson.id}
                  isLessonComplete={
                    (lessonProgress[selectedLesson.id] || 0) >= 100
                  }
                  onLessonComplete={handleLessonComplete}
                />
              </Box>
            ) : (
              <Flex justifyContent="center" alignItems="center" height="100%">
                <Box>No lesson selected</Box>
              </Flex>
            )}
          </Box>
        </Flex>
      </Flex>

      <Drawer
        isOpen={lessons.isOpen}
        placement="left"
        onClose={lessons.onClose}
        size="xs"
      >
        <DrawerOverlay />
        <DrawerContent>
          <DrawerCloseButton zIndex={1} />
          <DrawerBody p={0}>{sidebar}</DrawerBody>
        </DrawerContent>
      </Drawer>
    </>
  )
}

export default CourseContainer
