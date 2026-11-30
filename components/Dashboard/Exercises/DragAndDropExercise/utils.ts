export const capitalizeFirstLetter = (str: string): string => {
  if (str.length === 0) return str
  return str.charAt(0).toUpperCase() + str.slice(1)
}

/**
 * "Pick the words that don't rhyme" questions render as a plain multiple
 * select (RhymingSelectQuestion). New ones use questionType 'rhymingSelect';
 * Rhyming Words Q2 is still stored as a rhymingCategories question with the
 * single 'thought' column, so that shape counts too.
 */
export const isRhymingSelect = (q: {
  questionType?: string | null
  categories?: string[] | null
}): boolean =>
  q.questionType === 'rhymingSelect' ||
  (q.questionType === 'rhymingCategories' &&
    (q.categories ?? []).length === 1 &&
    (q.categories ?? [])[0].toLowerCase() === 'thought')
