import React, { useEffect, useRef, useState } from 'react'
import { Box, Flex, Link, Skeleton, Text } from '@chakra-ui/react'
import { FiExternalLink, FiRefreshCw } from 'react-icons/fi'

interface Props {
  src: string
  title: string
  height?: string
  width?: string
  /** The file itself (e.g. the presigned PDF). When given, an "Open in a new
   *  tab" link is shown under the viewer as a fallback. */
  openUrl?: string
}

// Handouts are shown through Google's document viewer, pointed at a presigned
// S3 URL. That viewer intermittently answers with an empty response instead
// of the document (worse for URLs it has never fetched, which a fresh
// presigned URL always is): the iframe then never fires `load`, or loads a
// blank same-origin about:blank, and the skeleton/blank box sits there until
// the page is refreshed. So: retry automatically when it hasn't loaded in
// time or came back blank, and always offer a manual reload and a direct link.
const LOAD_TIMEOUT_MS = 8000
const MAX_AUTO_RETRIES = 2

export const googleDocViewerUrl = (fileUrl: string) =>
  `https://docs.google.com/viewer?url=${encodeURIComponent(
    fileUrl,
  )}&embedded=true`

// Cache-buster on the VIEWER url only — the presigned file url is signed over
// its query string, so it must not be touched.
const withAttempt = (src: string, attempt: number) =>
  attempt === 0
    ? src
    : `${src}${src.includes('?') ? '&' : '?'}aa_retry=${attempt}`

// An iframe (video / PDF viewer) with a skeleton placeholder shown until it
// finishes loading, so there's no blank gap while the content streams in.
const IframeWithSkeleton: React.FC<Props> = ({
  src,
  title,
  height = '500px',
  width = '95%',
  openUrl,
}) => {
  const [loaded, setLoaded] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const iframeRef = useRef<HTMLIFrameElement>(null)

  // A new document starts over.
  useEffect(() => {
    setAttempt(0)
    setLoaded(false)
  }, [src])

  const retry = () => {
    setLoaded(false)
    setAttempt((n) => n + 1)
  }

  // Not loaded in time: reload the viewer (a couple of times at most).
  useEffect(() => {
    if (loaded || attempt >= MAX_AUTO_RETRIES) return
    const t = window.setTimeout(() => setAttempt((n) => n + 1), LOAD_TIMEOUT_MS)
    return () => window.clearTimeout(t)
  }, [loaded, attempt, src])

  const handleLoad = () => {
    // A real viewer page is cross-origin, so its document is unreadable
    // (null). A readable, empty document means the viewer sent nothing back.
    let blank = false
    try {
      const doc = iframeRef.current?.contentDocument
      blank = !!doc && !doc.body?.childNodes.length
    } catch {
      blank = false
    }
    if (blank && attempt < MAX_AUTO_RETRIES) {
      retry()
      return
    }
    setLoaded(true)
  }

  return (
    <Box w={width} mx="auto">
      <Box position="relative" h={height}>
        {!loaded && (
          <Skeleton position="absolute" inset={0} borderRadius="md" />
        )}
        <iframe
          key={attempt}
          ref={iframeRef}
          src={withAttempt(src, attempt)}
          title={title}
          onLoad={handleLoad}
          allowFullScreen
          style={{
            width: '100%',
            height: '100%',
            border: 'none',
            borderRadius: 8,
          }}
        />
      </Box>
      {openUrl && (
        <Flex
          mt={2}
          gap={4}
          align="center"
          justify="flex-end"
          wrap="wrap"
          fontSize="sm"
        >
          <Text color="text.muted">Not showing?</Text>
          <Link
            as="button"
            onClick={retry}
            color="brand.iris"
            display="inline-flex"
            alignItems="center"
            gap={1}
          >
            <FiRefreshCw /> Reload
          </Link>
          <Link
            href={openUrl}
            isExternal
            color="brand.iris"
            display="inline-flex"
            alignItems="center"
            gap={1}
          >
            Open PDF in a new tab <FiExternalLink />
          </Link>
        </Flex>
      )}
    </Box>
  )
}

export default IframeWithSkeleton
