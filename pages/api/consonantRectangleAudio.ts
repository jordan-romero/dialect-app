// Presigned clips for the Interactive Consonant Rectangle's symbol bank: one
// recording per consonant from `5. Consonants/5B.Audio` (Scott's voice, per
// the Nov 2026 beta meeting: Scott voices the consonant chart, Krista the
// vowel chart). Returns { [symbol]: signedUrl }. Auth-gated like the other
// quiz APIs, keyed to the Consonants lesson.
import type { NextApiRequest, NextApiResponse } from 'next'
import { getSession } from '@auth0/nextjs-auth0'
import { PrismaClient } from '@prisma/client'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { signDeep } from '../../lib/s3'
import { getLessonAccess } from '../../lib/access'

const prisma = new PrismaClient()

// Lesson 6 is "Consonants" (module 5), where the rectangle lives.
const LESSON_ID = 6
const BUCKET_URL = `https://${
  process.env.AWS_S3_BUCKET_NAME || 'acting-accents'
}.s3.amazonaws.com`
const FOLDER = '5. Consonants/5B.Audio'

// Filenames that don't match the on-screen symbol byte for byte. "ç" was
// saved decomposed (c + combining cedilla). See docs/ipa-symbol-notation.md.
const FILE_VARIANTS: Record<string, string> = {
  ç: 'ç',
}

const clipUrl = (symbol: string) =>
  `${BUCKET_URL}/${FOLDER.split('/')
    .map(encodeURIComponent)
    .join('/')}/${encodeURIComponent(`${FILE_VARIANTS[symbol] ?? symbol}.wav`)}`

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const session = await getSession(req, res)
  if (!session?.user) return res.status(401).json({ error: 'Unauthorized' })

  try {
    const access = await getLessonAccess(prisma, session.user, LESSON_ID)
    if (!access.ok) {
      return res.status(access.status).json({ error: access.message })
    }

    const data = JSON.parse(
      readFileSync(
        join(process.cwd(), 'public', 'consonantRectangleData.json'),
        'utf-8',
      ),
    )
    const clips: Record<string, string> = {}
    for (const symbol of data.symbolBank as string[]) {
      clips[symbol] = clipUrl(symbol)
    }
    return res.status(200).json(signDeep(clips))
  } catch (error) {
    console.error('Error loading consonant rectangle audio:', error)
    return res.status(500).json({ error: 'Internal server error' })
  } finally {
    await prisma.$disconnect()
  }
}
