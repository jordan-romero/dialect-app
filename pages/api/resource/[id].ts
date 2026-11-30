// Opens one course resource (a handout PDF, image or audio) by id: checks the
// learner may see its lesson, then redirects to a freshly presigned S3 link.
// Lets copy elsewhere in the course link to a handout, e.g. the exercises'
// note pointing at the "Expanded Lexical Sets" worksheet, without carrying a
// signed URL that would expire.
import type { NextApiRequest, NextApiResponse } from 'next'
import { getSession } from '@auth0/nextjs-auth0'
import { PrismaClient } from '@prisma/client'
import { signDeep } from '../../../lib/s3'
import { getLessonAccess } from '../../../lib/access'

const prisma = new PrismaClient()

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET'])
    return res.status(405).end()
  }
  const session = await getSession(req, res)
  if (!session?.user) return res.status(401).json({ error: 'Unauthorized' })

  const id = Number(req.query.id)
  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Bad resource id' })
  }

  try {
    const resource = await prisma.resource.findUnique({
      where: { id },
      select: { url: true, lessonId: true },
    })
    if (!resource?.url) return res.status(404).json({ error: 'Not found' })

    if (resource.lessonId != null) {
      const access = await getLessonAccess(
        prisma,
        session.user,
        resource.lessonId,
      )
      if (!access.ok) {
        return res.status(access.status).json({ error: access.message })
      }
    }

    // signDeep presigns our own S3 links and leaves any other URL as is.
    res.setHeader('Cache-Control', 'private, no-store')
    return res.redirect(302, signDeep(resource.url))
  } catch (error) {
    console.error('Error opening resource:', error)
    return res.status(500).json({ error: 'Internal server error' })
  } finally {
    await prisma.$disconnect()
  }
}
