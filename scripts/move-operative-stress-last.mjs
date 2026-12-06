// Module 10 (Stress, lesson 15): show the Operative Word Stress PDF after the
// two exercises instead of before them.
//
// From the BETA TESTING doc: the PDF is so different from the rest of the
// exercises that it reads as a detour mid-lesson. Scott: "Let's just move it
// to the end of lesson, that way if they do it or not it's no big deal."
//
// Only rewrites lesson 15's `steps`, and only if they're still the order this
// script expects (so a hand edit is reported, not clobbered). Updates
// prisma/seed-data.json to match. Re-running is a no-op.
//
// Run: node --env-file=.env scripts/move-operative-stress-last.mjs [--dry-run]

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PrismaClient } from '@prisma/client'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SEED = join(__dirname, '..', 'prisma', 'seed-data.json')
const DRY = process.argv.includes('--dry-run')
const LESSON_ID = 15

const step = (type) => ({ type })
const BEFORE = ['description', 'video', 'resource', 'quiz', 'quiz', 'outro']
const AFTER = ['description', 'video', 'quiz', 'quiz', 'resource', 'outro']
const sameTypes = (steps, types) =>
  Array.isArray(steps) &&
  steps.length === types.length &&
  steps.every((s, i) => s?.type === types[i] && Object.keys(s).length === 1)

const data = JSON.parse(readFileSync(SEED, 'utf-8'))
const seedLesson = data.Lesson.find((l) => l.id === LESSON_ID)
const prisma = new PrismaClient()
const lesson = await prisma.lesson.findUnique({ where: { id: LESSON_ID } })

if (sameTypes(lesson.steps, AFTER) && sameTypes(seedLesson.steps, AFTER)) {
  console.log(`lesson ${LESSON_ID} already ends with the PDF — nothing to do`)
} else if (
  !sameTypes(lesson.steps, BEFORE) &&
  !sameTypes(lesson.steps, AFTER)
) {
  console.error(
    `REFUSING TO WRITE — lesson ${LESSON_ID} steps are ${JSON.stringify(
      lesson.steps,
    )}, expected ${BEFORE.join(' → ')}`,
  )
  process.exitCode = 1
} else {
  console.log(`lesson ${LESSON_ID} steps: ${AFTER.join(' → ')}`)
  if (DRY) console.log('--dry-run: nothing written')
  else {
    const steps = AFTER.map(step)
    if (!sameTypes(lesson.steps, AFTER))
      await prisma.lesson.update({ where: { id: LESSON_ID }, data: { steps } })
    seedLesson.steps = steps
    writeFileSync(SEED, JSON.stringify(data, null, 2) + '\n')
    console.log('database and prisma/seed-data.json updated')
  }
}
await prisma.$disconnect()
