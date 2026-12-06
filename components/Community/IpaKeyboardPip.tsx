import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Box, Button, Flex, Text, IconButton, Icon } from '@chakra-ui/react'
import { InfoOutlineIcon } from '@chakra-ui/icons'
import { keyframes } from '@emotion/react'
import {
  MdClose,
  MdDragIndicator,
  MdKeyboard,
  MdOpenInFull,
} from 'react-icons/md'
import { IPAKeyboard } from './IPAKeyboard'

/**
 * Floating, draggable + resizable "picture-in-picture" IPA keyboard.
 *
 * Any text field marked with `data-ipa-field` registers itself as the active
 * target when focused. Clicking a key in the PIP inserts that symbol at the
 * caret of the active field (NOT into the PIP itself) and fires a native input
 * event so React state updates exactly as if the user had typed it.
 *
 * Focus is preserved by preventing the default mousedown inside the keyboard
 * body, so the external field never blurs while you click symbols.
 */

type IpaKeyboardContextValue = {
  isOpen: boolean
  open: () => void
  close: () => void
  // Closes without counting as the learner dismissing it, so the next IPA
  // field they focus still opens it (used when leaving a typing exercise).
  hide: () => void
  toggle: () => void
  // Lets a screen turn the focus-triggered auto-open off (see useIpaAutoOpen).
  setAutoOpen: (enabled: boolean) => void
}

const IpaKeyboardContext = createContext<IpaKeyboardContextValue>({
  isOpen: false,
  open: () => {},
  close: () => {},
  hide: () => {},
  toggle: () => {},
  setAutoOpen: () => {},
})

export const useIpaKeyboard = () => useContext(IpaKeyboardContext)

/**
 * Opt a screen out of the keyboard popping open on its own. Pass `false` and
 * the PIP only opens when the user asks for it; it re-enables on unmount so
 * the setting can't leak into the next lesson.
 */
export const useIpaAutoOpen = (enabled: boolean) => {
  const { setAutoOpen } = useIpaKeyboard()
  useEffect(() => {
    setAutoOpen(enabled)
    return () => setAutoOpen(true)
  }, [enabled, setAutoOpen])
}

const popIn = keyframes`
  0% { opacity: 0; transform: translateY(12px) scale(0.97); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
`

// Compact, keyboard-shaped default. The user can drag the corner to resize;
// the keys scale with the window (see KEYBOARD_LAYOUT_W) instead of scrolling.
const DEFAULT_W = 700
const DEFAULT_H = 450
const MIN_W = 480
const MIN_H = 220
// Width the keyboard is laid out at before scaling. It's drawn at this width
// and then zoomed to fit the window, so shrinking the window shrinks the keys.
const KEYBOARD_LAYOUT_W = 860
const MIN_ZOOM = 0.6
// Gap kept above the lesson's Previous/Next bar (marked data-lesson-nav), so
// the keyboard doesn't open on top of it.
const NAV_GAP = 12
// Where the keyboard was last placed and how big it was, per browser.
const PLACEMENT_KEY = 'aa:ipaKeyboard:placement'

type Placement = { x: number; y: number; w: number; h: number }

const readPlacement = (): Placement | null => {
  try {
    const raw = window.localStorage.getItem(PLACEMENT_KEY)
    if (!raw) return null
    const p = JSON.parse(raw)
    return [p?.x, p?.y, p?.w, p?.h].every(Number.isFinite) ? p : null
  } catch {
    return null
  }
}

const savePlacement = (p: Placement) => {
  try {
    window.localStorage.setItem(PLACEMENT_KEY, JSON.stringify(p))
  } catch {
    /* storage unavailable: the keyboard just won't remember */
  }
}

type EditableEl = HTMLInputElement | HTMLTextAreaElement

const insertAtCaret = (el: EditableEl, symbol: string) => {
  const start = el.selectionStart ?? el.value.length
  const end = el.selectionEnd ?? el.value.length
  const next = el.value.slice(0, start) + symbol + el.value.slice(end)

  // Use the native value setter so React's controlled-input tracker notices
  // the change when we dispatch the input event.
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (setter) setter.call(el, next)
  else el.value = next

  el.dispatchEvent(new Event('input', { bubbles: true }))

  const caret = start + symbol.length
  // Keep focus + caret on the external field for continuous typing.
  el.focus()
  try {
    el.setSelectionRange(caret, caret)
  } catch {
    /* some input types don't support selection range */
  }
}

export const IpaKeyboardProvider = ({
  children,
}: {
  children: React.ReactNode
}) => {
  const [mounted, setMounted] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [size, setSize] = useState({ w: DEFAULT_W, h: DEFAULT_H })
  // Zoom applied to the keyboard so all of it fits the window.
  const [zoom, setZoom] = useState(1)
  const [showInstructions, setShowInstructions] = useState(false)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const layoutRef = useRef<HTMLDivElement | null>(null)
  // Once the user explicitly closes it, don't auto-reopen on the next focus.
  const dismissedRef = useRef(false)
  // Per-lesson opt-out: when false, focusing an IPA field won't open the PIP.
  const autoOpenRef = useRef(true)

  const activeFieldRef = useRef<EditableEl | null>(null)
  const dragRef = useRef<{ dx: number; dy: number } | null>(null)
  const resizeRef = useRef<{
    startX: number
    startY: number
    startW: number
    startH: number
  } | null>(null)

  // Live mirrors so the global pointer listeners read current values.
  const posRef = useRef(pos)
  posRef.current = pos
  const sizeRef = useRef(size)
  sizeRef.current = size

  useEffect(() => setMounted(true), [])

  const clampPos = useCallback((x: number, y: number) => {
    if (typeof window === 'undefined') return { x, y }
    const { w } = sizeRef.current
    const maxX = window.innerWidth - w - 12
    const maxY = window.innerHeight - 60
    return {
      x: Math.max(12, Math.min(x, maxX)),
      y: Math.max(12, Math.min(y, maxY)),
    }
  }, [])

  const ensurePosition = useCallback(() => {
    if (posRef.current || typeof window === 'undefined') return
    const vw = window.innerWidth
    const vh = window.innerHeight
    // Reopen where the learner left it, kept inside the current screen.
    const saved = readPlacement()
    // Open above the lesson's Previous/Next bar when there is one.
    const nav = document.querySelector('[data-lesson-nav]')
    const bottom = nav ? nav.getBoundingClientRect().top - NAV_GAP : vh - 24
    const w = Math.min(Math.max(saved?.w ?? DEFAULT_W, MIN_W), vw - 24)
    const h = Math.min(
      Math.max(saved?.h ?? DEFAULT_H, MIN_H),
      Math.max(MIN_H, bottom - 12),
    )
    const x = saved ? saved.x : vw - w - 24
    // First time: just under the field being typed into when it fits there,
    // otherwise right above the Previous/Next bar.
    const fieldBottom = activeFieldRef.current?.getBoundingClientRect().bottom
    const underField =
      fieldBottom !== undefined && fieldBottom + NAV_GAP + h <= bottom
        ? fieldBottom + NAV_GAP
        : null
    const y = saved ? saved.y : underField ?? bottom - h
    setSize({ w, h })
    sizeRef.current = { w, h }
    setPos({
      x: Math.max(12, Math.min(x, vw - w - 12)),
      y: Math.max(12, Math.min(y, vh - 60)),
    })
  }, [])

  const open = useCallback(() => {
    dismissedRef.current = false
    ensurePosition()
    setIsOpen(true)
  }, [ensurePosition])

  const close = useCallback(() => {
    dismissedRef.current = true
    setIsOpen(false)
  }, [])

  const hide = useCallback(() => setIsOpen(false), [])

  const toggle = useCallback(() => {
    if (isOpen) close()
    else open()
  }, [isOpen, open, close])

  // Track the last-focused IPA field; auto-open the PIP the first time one is
  // focused (unless the user has dismissed it).
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null
      if (!t) return
      if (
        (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) &&
        t.matches('[data-ipa-field]')
      ) {
        activeFieldRef.current = t
        if (autoOpenRef.current && !dismissedRef.current && !isOpen) {
          ensurePosition()
          setIsOpen(true)
        }
      }
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [isOpen, ensurePosition])

  // Drag (header) + resize (corner) handling.
  useEffect(() => {
    if (!isOpen) return
    const onMove = (e: PointerEvent) => {
      if (dragRef.current) {
        setPos(
          clampPos(
            e.clientX - dragRef.current.dx,
            e.clientY - dragRef.current.dy,
          ),
        )
      } else if (resizeRef.current) {
        const r = resizeRef.current
        const p = posRef.current
        const maxW =
          typeof window !== 'undefined'
            ? window.innerWidth - (p?.x ?? 12) - 12
            : Infinity
        const maxH =
          typeof window !== 'undefined'
            ? window.innerHeight - (p?.y ?? 12) - 12
            : Infinity
        const w = Math.max(
          MIN_W,
          Math.min(r.startW + (e.clientX - r.startX), maxW),
        )
        const h = Math.max(
          MIN_H,
          Math.min(r.startH + (e.clientY - r.startY), maxH),
        )
        setSize({ w, h })
      }
    }
    const onUp = () => {
      if ((dragRef.current || resizeRef.current) && posRef.current) {
        savePlacement({ ...posRef.current, ...sizeRef.current })
      }
      dragRef.current = null
      resizeRef.current = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [isOpen, clampPos])

  const onHeaderPointerDown = (e: React.PointerEvent) => {
    if (!pos) return
    dragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y }
  }

  const onResizePointerDown = (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    resizeRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startW: size.w,
      startH: size.h,
    }
  }

  // Scale the keyboard to the window instead of making the learner scroll.
  useEffect(() => {
    if (!isOpen) return
    const body = bodyRef.current
    const layout = layoutRef.current
    if (!body || !layout) return
    const fit = () => {
      const style = window.getComputedStyle(body)
      const availW =
        body.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight)
      const availH =
        body.clientHeight -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom)
      // offsetHeight is the unzoomed layout height of the keyboard.
      const naturalH = layout.offsetHeight
      if (availW <= 0 || availH <= 0 || naturalH <= 0) return
      // Fit the width; anything taller (the accordions under the symbol
      // grid) scrolls rather than shrinking every key to fit.
      const next = Math.max(MIN_ZOOM, Math.min(1, availW / KEYBOARD_LAYOUT_W))
      setZoom((z) => (Math.abs(z - next) > 0.005 ? next : z))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(body)
    ro.observe(layout)
    return () => ro.disconnect()
  }, [isOpen])

  const handleSymbol = useCallback((symbol: string) => {
    const el = activeFieldRef.current
    if (!el) return
    insertAtCaret(el, symbol)
  }, [])

  const setAutoOpen = useCallback((enabled: boolean) => {
    autoOpenRef.current = enabled
  }, [])

  const ctx: IpaKeyboardContextValue = {
    isOpen,
    open,
    close,
    hide,
    toggle,
    setAutoOpen,
  }

  return (
    <IpaKeyboardContext.Provider value={ctx}>
      {children}
      {mounted &&
        isOpen &&
        pos &&
        createPortal(
          <Box
            position="fixed"
            top={`${pos.y}px`}
            left={`${pos.x}px`}
            zIndex={1300}
            w={`${size.w}px`}
            h={`${size.h}px`}
            maxW="calc(100vw - 24px)"
            maxH="calc(100vh - 24px)"
            display="flex"
            flexDirection="column"
            bg="surface.card"
            color="text.primary"
            borderRadius="2xl"
            boxShadow="0 24px 60px rgba(15, 23, 42, 0.28)"
            border="1px solid"
            borderColor="border.subtle"
            overflow="hidden"
            animation={`${popIn} 0.2s cubic-bezier(0.22,1,0.36,1)`}
          >
            {/* Drag handle / header */}
            <Flex
              align="center"
              gap={2}
              px={3}
              py={2}
              flexShrink={0}
              bgGradient="linear(to-r, brand.iris, #7C5CFF)"
              color="white"
              cursor="grab"
              onPointerDown={onHeaderPointerDown}
              sx={{ touchAction: 'none' }}
              _active={{ cursor: 'grabbing' }}
            >
              <Icon as={MdDragIndicator} boxSize={5} opacity={0.85} />
              <Icon as={MdKeyboard} boxSize={5} />
              <Text fontWeight="bold" fontSize="sm" flex="1">
                IPA Keyboard
              </Text>
              {/* Lives up here rather than above the keys to save a row. */}
              <Button
                size="sm"
                variant="ghost"
                color="white"
                leftIcon={<InfoOutlineIcon />}
                _hover={{ bg: 'whiteAlpha.300' }}
                _active={{ bg: 'whiteAlpha.400' }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setShowInstructions(true)}
              >
                Instructions
              </Button>
              <IconButton
                aria-label="Close keyboard"
                icon={<MdClose />}
                size="sm"
                variant="ghost"
                color="white"
                _hover={{ bg: 'whiteAlpha.300' }}
                onClick={close}
              />
            </Flex>

            {/* Keyboard body. Prevent mousedown default so clicking keys never
                steals focus from the external IPA field being typed into. */}
            <Box
              ref={bodyRef}
              flex="1"
              minH={0}
              overflowX="auto"
              // Always show the scrollbar so it's clear there's more below
              // (macOS otherwise hides it until you scroll).
              overflowY="scroll"
              p={2}
              // Styling ::-webkit-scrollbar is what makes Chrome and Safari
              // draw a real, always-on scrollbar instead of the macOS overlay
              // one; Chrome ignores it if scrollbar-color is also set, so that
              // is kept for Firefox only.
              sx={{
                '@supports not selector(::-webkit-scrollbar)': {
                  scrollbarWidth: 'thin',
                  scrollbarColor: 'var(--chakra-colors-gray-400) transparent',
                },
                '&::-webkit-scrollbar': { width: '10px', height: '10px' },
                '&::-webkit-scrollbar-track': { background: 'transparent' },
                '&::-webkit-scrollbar-thumb': {
                  background: 'var(--chakra-colors-gray-400)',
                  borderRadius: '999px',
                  border: '2px solid transparent',
                  backgroundClip: 'padding-box',
                },
              }}
              onMouseDownCapture={(e) => e.preventDefault()}
            >
              {/* Laid out at a fixed width, then zoomed to fit the window, so
                  resizing shrinks the keys rather than hiding them. */}
              <Box
                ref={layoutRef}
                w={`${KEYBOARD_LAYOUT_W}px`}
                mx="auto"
                style={{ zoom }}
              >
                <IPAKeyboard
                  onSymbolClick={handleSymbol}
                  showTextArea={false}
                  hideInstructions
                  instructionsOpen={showInstructions}
                  onInstructionsClose={() => setShowInstructions(false)}
                  persistClickedSymbols={false}
                  title=""
                />
              </Box>
            </Box>

            {/* Resize handle (bottom-right corner) */}
            <Box
              position="absolute"
              bottom="2px"
              right="2px"
              p={1}
              color="gray.400"
              cursor="nwse-resize"
              onPointerDown={onResizePointerDown}
              sx={{ touchAction: 'none' }}
              _hover={{ color: 'brand.iris' }}
              title="Drag to resize"
            >
              <Icon as={MdOpenInFull} boxSize={3.5} transform="rotate(90deg)" />
            </Box>
          </Box>,
          document.body,
        )}
    </IpaKeyboardContext.Provider>
  )
}

export default IpaKeyboardProvider
