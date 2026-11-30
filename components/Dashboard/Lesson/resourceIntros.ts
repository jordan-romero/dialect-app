// Short explanation shown above a resource on its lesson step. The Resource
// table has no description column (adding one needs a migration), so the
// text lives here, keyed by resource name (trimmed: some seeded names carry
// a stray leading space). Move it into the data if Resource ever gets a
// description field.
const RESOURCE_INTROS: Record<string, string> = {
  'International Phonetic Alphabet - 2020':
    'This is the official IPA chart. Don’t panic! It will make more sense as you progress through the program and will become a useful tool in the process of learning and analyzing dialects and accents.',
}

export const resourceIntro = (name: string | null | undefined) =>
  RESOURCE_INTROS[(name ?? '').trim()]

// Shown with every outside link, which opens in a new tab.
export const EXTERNAL_LINK_RETURN_NOTE =
  'Once you’ve explored this outside source, return to this tab on your browser to continue the module.'
