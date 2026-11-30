import React from 'react'
import { Flex, Icon, Tooltip } from '@chakra-ui/react'
import { MdVolumeUp } from 'react-icons/md'

// Learners often work with their sound off and can't tell an exercise plays
// audio. A browser can't tell whether the device is muted, so every exercise
// with audio shows this icon by its title instead (beta notes, Nov 2026).
export const SOUND_ON_TEXT =
  'This exercise includes audio. Make sure your sound is on.'

// Exercises whose audio comes from a data file or their own API, not from
// question rows.
export const AUDIO_QUIZ_TYPES = new Set([
  'consonantRect',
  'vowelQuad',
  'repeatAfterMe',
  'buildDiphthongs',
  'buildAWord',
])

/** Purple speaker icon shown next to an exercise title; hover for the note. */
const SoundOnNote = () => (
  <Tooltip label={SOUND_ON_TEXT} hasArrow openDelay={150}>
    <Flex
      as="span"
      tabIndex={0}
      role="img"
      aria-label={SOUND_ON_TEXT}
      align="center"
      justify="center"
      boxSize={7}
      borderRadius="full"
      bg="accent.subtle"
      color="brand.iris"
      cursor="help"
      flexShrink={0}
      _focusVisible={{
        outline: '2px solid',
        outlineColor: 'brand.iris',
        outlineOffset: '2px',
      }}
    >
      <Icon as={MdVolumeUp} boxSize={4} aria-hidden />
    </Flex>
  </Tooltip>
)

export default SoundOnNote
