// Wire in the December 2026 beta batch: the recordings and handouts Scott
// uploaded to Drive after #95 (BETA TESTING doc, Combined Notes tab).
//
//   2B Rhyming Words  Paired, Nuclear, Liar, Drier (the last four missing clips)
//   4B "My Baby"      Scott's re-record of the sentence reveal (4B.2)
//   17A Hamlet in RP  one clip per line, 17.1–17.14, on quiz 45's 14 questions
//   PDFs              2A, 12C/12D, 15A, 15C, 16A, 18A–18D as they are in Drive
//                     now, including Scott's re-lettering of 12C↔12D and
//                     18A↔18C (the order on the site follows the new letters)
//   Lesson 8 video    Grayson's "[UPDATE]" cut, only once it's on S3 (it is
//                     ~700 MB, too big for drive-to-s3.mjs; upload it by hand
//                     to VIDEO_KEY below)
//
// Order of operations:
//   1. node --env-file=.env scripts/drive-to-s3.mjs scripts/manifests/2026-12-beta-batch.json
//   2. node --env-file=.env scripts/apply-2026-12-beta-batch.mjs --dry-run
//   3. node --env-file=.env scripts/apply-2026-12-beta-batch.mjs
//
// Every new key is HEAD-checked on S3 first; nothing is written if one is
// missing (except the video, which is skipped with a note). Each DB row is
// compared with the value this script expects to replace, and all writes run
// in one transaction, so a row someone changed by hand is reported, not
// clobbered. prisma/seed-data.json is updated to match. Re-running is a no-op.

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { S3Client, HeadObjectCommand } from '@aws-sdk/client-s3'
import { PrismaClient } from '@prisma/client'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SEED = join(__dirname, '..', 'prisma', 'seed-data.json')
const DRY = process.argv.includes('--dry-run')

const Bucket = process.env.AWS_S3_BUCKET_NAME || 'acting-accents'
const s3 = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' })
const toUrl = (key) =>
  `https://${Bucket}.s3.amazonaws.com/${key
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`

const RW = '2. Why the IPA?/2B - Rhyming Words/'
const PDF = (folder, name) => `${folder}/2026-12/${name}`
const VIDEO_KEY =
  '8. Transcription Concepts/8 Transcription Concepts.2026-12.mp4'

// { table, id, field, key | value, optional }. `key` values become S3 URLs and
// are HEAD-checked; `value` is written as-is.
const CHANGES = [
  // 2B Rhyming Words
  {
    table: 'AnswerOption',
    id: 1276,
    field: 'audioUrl',
    key: RW + 'Nuclear.mp3',
  },
  { table: 'AnswerOption', id: 1277, field: 'audioUrl', key: RW + 'Liar.mp3' },
  { table: 'AnswerOption', id: 1278, field: 'audioUrl', key: RW + 'Drier.mp3' },
  {
    table: 'AnswerOption',
    id: 1280,
    field: 'audioUrl',
    key: RW + 'Paired.mp3',
  },
  // 4B "My baby, my baby, where's my baby?" reveal
  {
    table: 'AnswerOption',
    id: 178,
    field: 'audioUrl',
    key: '4. Rethinking Speech/4B.Audio/4B.2.v2.mp3',
  },
  // 17A Transcribing Hamlet's Advice into RP (quiz 45): questions 470–483
  ...Array.from({ length: 14 }, (_, i) => ({
    table: 'Question',
    id: 470 + i,
    field: 'audioUrl',
    key: `17. Transcription Transformation/17A.Audio/17.${i + 1}.mp3`,
  })),
  // PDFs
  {
    table: 'Resource',
    id: 9,
    field: 'url',
    key: PDF('2. Why the IPA?', '2A - Expanded Lexical Sets.pdf'),
  },
  // 12C ↔ 12D (Scott re-lettered them in Drive; Resource Quality Examples first)
  {
    table: 'Resource',
    id: 25,
    field: 'url',
    key: PDF('12. Gathering Resources', '12C - Resource Quality Examples.pdf'),
  },
  { table: 'Resource', id: 25, field: 'order', value: 2 },
  {
    table: 'Resource',
    id: 24,
    field: 'url',
    key: PDF(
      '12. Gathering Resources',
      '12D - Dialect Audio & Video Collections.pdf',
    ),
  },
  {
    table: 'Resource',
    id: 24,
    field: 'name',
    value: 'Dialect Audio & Video Collections',
  },
  { table: 'Resource', id: 24, field: 'order', value: 3 },
  {
    table: 'Resource',
    id: 30,
    field: 'url',
    key: PDF(
      '15. Prosody of the Dialect',
      '15A - British RP Resource Links.pdf',
    ),
  },
  {
    table: 'Resource',
    id: 33,
    field: 'url',
    key: PDF('15. Prosody of the Dialect', '15C - Marking the Prosody.pdf'),
  },
  {
    table: 'Resource',
    id: 35,
    field: 'url',
    key: PDF(
      '16. Dialect Transcription in Action',
      '16A - British RP Lexical Chart.pdf',
    ),
  },
  // 18A ↔ 18C (Steps to Learn first, Self-Tape third)
  {
    table: 'Resource',
    id: 40,
    field: 'url',
    key: PDF(
      '18. Performance Implementation',
      '18A - Steps to Learn a New Dialect or Accent.pdf',
    ),
  },
  { table: 'Resource', id: 40, field: 'order', value: 0 },
  {
    table: 'Resource',
    id: 39,
    field: 'url',
    key: PDF(
      '18. Performance Implementation',
      '18B - Deciding Your Next Dialect.pdf',
    ),
  },
  {
    table: 'Resource',
    id: 38,
    field: 'url',
    key: PDF('18. Performance Implementation', '18C - Self-Tape.pdf'),
  },
  { table: 'Resource', id: 38, field: 'order', value: 2 },
  {
    table: 'Resource',
    id: 41,
    field: 'url',
    key: PDF(
      '18. Performance Implementation',
      '18D - Dialects and Accents Resource List.pdf',
    ),
  },
  // Lesson 8 video (lesson id 13)
  {
    table: 'Lesson',
    id: 13,
    field: 'videoUrl',
    key: VIDEO_KEY,
    optional: true,
  },
]

const MODEL = {
  AnswerOption: 'answerOption',
  Question: 'question',
  Resource: 'resource',
  Lesson: 'lesson',
}

const headOk = async (Key) => {
  try {
    const h = await s3.send(new HeadObjectCommand({ Bucket, Key }))
    return (h.ContentLength ?? 0) > 0
  } catch (err) {
    const status = err?.$metadata?.httpStatusCode
    if (err?.name === 'NotFound' || status === 404) return false
    throw err
  }
}

// 1. Resolve values and check S3.
const missing = []
const skipped = []
const planned = []
for (const c of CHANGES) {
  if (c.key) {
    if (!(await headOk(c.key))) {
      if (c.optional) skipped.push(`${c.table} ${c.id}.${c.field}: ${c.key}`)
      else missing.push(c.key)
      continue
    }
    planned.push({ ...c, value: toUrl(c.key) })
  } else planned.push(c)
}
if (skipped.length) {
  console.log('Skipped (not on S3 yet):')
  skipped.forEach((s) => console.log(`  ${s}`))
}
if (missing.length) {
  console.error('REFUSING TO WRITE — not on S3 (run drive-to-s3.mjs first):')
  missing.forEach((k) => console.error(`  ${k}`))
  process.exit(1)
}

// 2. Compare with the database and seed-data.json.
const data = JSON.parse(readFileSync(SEED, 'utf-8'))
const prisma = new PrismaClient()
const writes = []
const conflicts = []
for (const c of planned) {
  const row = await prisma[MODEL[c.table]].findUnique({ where: { id: c.id } })
  if (!row) {
    conflicts.push(`${c.table} ${c.id}: not in the database`)
    continue
  }
  const seedRow = data[c.table].find((r) => r.id === c.id)
  if (!seedRow) {
    conflicts.push(`${c.table} ${c.id}: not in seed-data.json`)
    continue
  }
  if (row[c.field] === c.value) {
    seedRow[c.field] = c.value
    continue
  }
  // Only replace what the snapshot says is there, so hand edits aren't lost.
  if (row[c.field] !== seedRow[c.field]) {
    conflicts.push(
      `${c.table} ${c.id}.${c.field}: DB has ${JSON.stringify(
        row[c.field],
      )}, seed-data.json has ${JSON.stringify(seedRow[c.field])}`,
    )
    continue
  }
  writes.push(c)
  seedRow[c.field] = c.value
}
if (conflicts.length) {
  console.error('REFUSING TO WRITE — the database differs from the snapshot:')
  conflicts.forEach((x) => console.error(`  ${x}`))
  await prisma.$disconnect()
  process.exit(1)
}

writes.forEach((w) =>
  console.log(`  ${w.table} ${w.id}.${w.field} = ${JSON.stringify(w.value)}`),
)
console.log(
  `\n${writes.length} writes, ${
    planned.length - writes.length
  } already applied`,
)

if (DRY) {
  console.log('--dry-run: nothing written')
} else {
  if (writes.length) {
    await prisma.$transaction(
      writes.map((w) =>
        prisma[MODEL[w.table]].update({
          where: { id: w.id },
          data: { [w.field]: w.value },
        }),
      ),
    )
  }
  writeFileSync(SEED, JSON.stringify(data, null, 2) + '\n')
  console.log('database and prisma/seed-data.json updated')
}
await prisma.$disconnect()
